import { getPool } from "@/lib/db";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";

export type PriceRuleMarket = "KR" | "US";
export type PriceRuleType = "PRICE_ABOVE" | "PRICE_BELOW" | "CROSS_ABOVE" | "CROSS_BELOW" | "CHANGE_RATE_ABOVE" | "CHANGE_RATE_BELOW";
export type PriceRuleInput = { market: PriceRuleMarket; exchange: string; code: string; ruleType: PriceRuleType; threshold: number; enabled: boolean };
export type PriceRule = PriceRuleInput & { id: string; name: string; createdAt: string; updatedAt: string };

const CACHE_TTL_MS = 30_000;
let cache: { expiresAt: number; rules: PriceRule[] } | null = null;
let inflight: Promise<PriceRule[]> | null = null;
let cacheGeneration = 0;
const MAX_RULES = 500;
const RULE_TYPES = new Set<PriceRuleType>(["PRICE_ABOVE", "PRICE_BELOW", "CROSS_ABOVE", "CROSS_BELOW", "CHANGE_RATE_ABOVE", "CHANGE_RATE_BELOW"]);

function invalidate() {
  cache = null;
  cacheGeneration += 1;
  inflight = null;
}
function mapRule(row: Record<string, any>): PriceRule {
  return { id: String(row.id), market: row.market, exchange: row.exchange, code: row.code, name: row.name, ruleType: row.rule_type, threshold: Number(row.threshold), enabled: row.enabled, createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString() };
}

export function parsePriceRuleInput(value: unknown): PriceRuleInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const market = row.market;
  if (market !== "KR" && market !== "US") return null;
  const exchange = typeof row.exchange === "string" ? row.exchange.trim().toUpperCase() : "";
  if (!(market === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"]).includes(exchange)) return null;
  const rawCode = typeof row.code === "string" ? row.code.trim().toUpperCase() : "";
  const code = market === "KR" && /^\d{1,6}$/.test(rawCode) ? rawCode.padStart(6, "0") : rawCode;
  if (market === "KR" ? !/^\d{6}$/.test(code) : !/^[A-Z][A-Z0-9.-]{0,9}$/.test(code)) return null;
  if (typeof row.ruleType !== "string" || !RULE_TYPES.has(row.ruleType as PriceRuleType)) return null;
  const threshold = typeof row.threshold === "number" ? row.threshold : Number(row.threshold);
  const isPercent = row.ruleType === "CHANGE_RATE_ABOVE" || row.ruleType === "CHANGE_RATE_BELOW";
  if (!Number.isFinite(threshold) || (isPercent ? threshold < -99.99 || threshold > 10_000 : threshold <= 0 || threshold > 1_000_000_000_000)) return null;
  if (row.enabled != null && typeof row.enabled !== "boolean") return null;
  return { market, exchange, code, ruleType: row.ruleType as PriceRuleType, threshold, enabled: row.enabled !== false };
}

async function resolveEligibleInstrument(input: PriceRuleInput) {
  const pool = getPool();
  if (input.market === "KR") {
    const result = await pool.query(
      `SELECT u.market, u.code, COALESCE(NULLIF(u.name,''), NULLIF(f.name,'')) AS name
         FROM kr_common_stock_universe u
         JOIN LATERAL (SELECT market_cap, name, fetched_at FROM instrument_fundamental_snapshots
                        WHERE market = u.market AND code = u.code ORDER BY fetched_at DESC LIMIT 1) f ON true
        WHERE ${commonStockEligibilitySql("KR", "u", { requireDailyActive: false })}
          AND u.market = $1 AND u.code = $2 AND f.market_cap > 30000000000
        LIMIT 1`, [input.exchange, input.code]);
    return result.rows[0] ?? null;
  }
  const result = await pool.query(
    `SELECT u.market, u.code, COALESCE(NULLIF(u.name,''), NULLIF(u.english_name,'')) AS name
       FROM us_common_stock_universe u
      WHERE ${commonStockEligibilitySql("US", "u", { requireDailyActive: false })}
        AND u.market = $1 AND (u.code = $2 OR u.realtime_symbol = $2)
      LIMIT 1`, [input.exchange, input.code]);
  return result.rows[0] ?? null;
}

/** Return only officially eligible US exchanges for an exact ticker. */
export async function findEligiblePriceRuleExchanges(input: PriceRuleInput): Promise<string[]> {
  if (input.market !== "US") return [];
  const result = await getPool().query(
    `SELECT DISTINCT u.market FROM us_common_stock_universe u
      WHERE ${commonStockEligibilitySql("US", "u", { requireDailyActive: false })}
        AND (u.code = $1 OR u.realtime_symbol = $1)
        AND u.market IN ('NAS','NYS','AMS') ORDER BY u.market`, [input.code]);
  return result.rows.map(row => String(row.market));
}

export async function getPriceRules() {
  if (cache && cache.expiresAt > Date.now()) return cache.rules;
  if (inflight) return inflight;
  const generation = cacheGeneration;
  let promise: Promise<PriceRule[]>;
  promise = getPool().query(
    `SELECT id, market, exchange, code, name, rule_type, threshold, enabled, created_at, updated_at
       FROM price_detection_rules ORDER BY updated_at DESC, id DESC`,
  ).then(({ rows }) => {
    const rules = rows.map(mapRule);
    if (cacheGeneration === generation) cache = { rules, expiresAt: Date.now() + CACHE_TTL_MS };
    return rules;
  }).finally(() => { if (inflight === promise) inflight = null; });
  inflight = promise;
  return promise;
}

export async function createPriceRule(input: PriceRuleInput) {
  const eligible = await resolveEligibleInstrument(input);
  if (!eligible) throw new Error("INSTRUMENT_NOT_ELIGIBLE");
  const pool = getPool();
  const client = await pool.connect();
  let saved: { rows: Record<string, any>[] } | null = null;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('price-detection-rules-create'))");
    const count = await client.query("SELECT COUNT(*)::int AS count FROM price_detection_rules");
    if (Number(count.rows[0]?.count ?? 0) >= MAX_RULES) throw new Error("RULE_LIMIT_REACHED");
    saved = await client.query(
      `INSERT INTO price_detection_rules(market, exchange, code, name, rule_type, threshold, enabled)
       VALUES($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, market, exchange, code, name, rule_type, threshold, enabled, created_at, updated_at`,
      [input.market, eligible.market, eligible.code, eligible.name || eligible.code, input.ruleType, input.threshold, input.enabled],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
  invalidate();
  if (!saved?.rows[0]) throw new Error("PRICE_RULE_INSERT_FAILED");
  return mapRule(saved.rows[0]);
}

export async function updatePriceRule(id: string, input: PriceRuleInput) {
  const eligible = await resolveEligibleInstrument(input);
  if (!eligible) throw new Error("INSTRUMENT_NOT_ELIGIBLE");
  const client = await getPool().connect();
  let saved: { rows: Record<string, any>[]; rowCount: number | null };
  try {
    await client.query("BEGIN");
    saved = await client.query(
      `UPDATE price_detection_rules
          SET market=$1, exchange=$2, code=$3, name=$4, rule_type=$5, threshold=$6, enabled=$7, updated_at=NOW()
        WHERE id=$8
        RETURNING id, market, exchange, code, name, rule_type, threshold, enabled, created_at, updated_at`,
      [input.market, eligible.market, eligible.code, eligible.name || eligible.code, input.ruleType, input.threshold, input.enabled, id],
    );
    if (!saved.rowCount) { await client.query("ROLLBACK"); return false; }
    await client.query("DELETE FROM price_detection_rule_states WHERE rule_id=$1", [id]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
  invalidate();
  return mapRule(saved.rows[0]);
}

export async function deletePriceRule(id: string) {
  const result = await getPool().query("DELETE FROM price_detection_rules WHERE id=$1", [id]);
  invalidate();
  return Boolean(result.rowCount);
}
