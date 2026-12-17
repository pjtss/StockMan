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

/** Resolve a bounded public batch in one eligibility query per market. */
export async function resolveEligiblePriceRules(inputs: PriceRuleInput[]) {
  const pool = getPool();
  const resolved = new Map<number, { market: string; code: string; name: string }>();
  for (const market of ["KR", "US"] as const) {
    const selected = inputs.flatMap((input, index) => input.market === market ? [{ index, exchange: input.exchange, code: input.code }] : []);
    if (!selected.length) continue;
    const table = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
    const match = market === "KR"
      ? `u.market = i.exchange AND u.code = i.code AND f.market_cap > 30000000000`
      : `u.market = i.exchange AND (u.code = i.code OR u.realtime_symbol = i.code)`;
    const name = market === "KR" ? `COALESCE(NULLIF(u.name,''), NULLIF(f.name,''))` : `COALESCE(NULLIF(u.name,''), NULLIF(u.english_name,''))`;
    const fundamentals = market === "KR"
      ? `JOIN LATERAL (SELECT market_cap, name FROM instrument_fundamental_snapshots WHERE market = u.market AND code = u.code ORDER BY fetched_at DESC LIMIT 1) f ON true`
      : "";
    const result = await pool.query(
      `SELECT i.ord, u.market, u.code, ${name} AS name FROM jsonb_to_recordset($1::jsonb) AS i(ord int, exchange text, code text)
         JOIN ${table} u ON ${match} ${fundamentals}
        WHERE ${commonStockEligibilitySql(market, "u", { requireDailyActive: false })}`,
      [JSON.stringify(selected.map(item => ({ ...item, ord: item.index })))],
    );
    for (const row of result.rows) resolved.set(Number(row.ord), { market: row.market, code: row.code, name: row.name });
  }
  return resolved;
}

/** Save eligible rules under one advisory lock and one transaction. */
export async function createPriceRulesBatch(inputs: PriceRuleInput[], eligible: Map<number, { market: string; code: string; name: string }>) {
  const client = await getPool().connect();
  const outcomes = new Map<number, PriceRule | "DUPLICATE_RULE" | "RULE_LIMIT_REACHED">();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('price-detection-rules-create'))");
    const count = await client.query("SELECT COUNT(*)::int AS count FROM price_detection_rules");
    let available = Math.max(0, MAX_RULES - Number(count.rows[0]?.count ?? 0));
    const candidates: { index: number; input: PriceRuleInput; instrument: { market: string; code: string; name: string } }[] = [];
    const seen = new Set<string>();
    const eligibleRows = inputs.flatMap((input, index) => {
      const instrument = eligible.get(index);
      return instrument ? [{ index, market: input.market, exchange: instrument.market, code: instrument.code, ruleType: input.ruleType, threshold: input.threshold }] : [];
    });
    const existing = eligibleRows.length ? await client.query(
      `SELECT i.ord FROM jsonb_to_recordset($1::jsonb) AS i(ord int, market text, exchange text, code text, rule_type text, threshold numeric)
         JOIN price_detection_rules r ON r.market=i.market AND r.exchange=i.exchange AND r.code=i.code AND r.rule_type=i.rule_type AND r.threshold=i.threshold`,
      [JSON.stringify(eligibleRows)],
    ) : { rows: [] };
    const existingIndexes = new Set(existing.rows.map(row => Number(row.ord)));
    for (let index = 0; index < inputs.length; index++) {
      const instrument = eligible.get(index);
      if (!instrument) continue;
      if (existingIndexes.has(index)) { outcomes.set(index, "DUPLICATE_RULE"); continue; }
      const input = inputs[index];
      const key = JSON.stringify([input.market, instrument.market, instrument.code, input.ruleType, input.threshold]);
      if (seen.has(key)) { outcomes.set(index, "DUPLICATE_RULE"); continue; }
      seen.add(key);
      if (available <= 0) { outcomes.set(index, "RULE_LIMIT_REACHED"); continue; }
      available--;
      candidates.push({ index, input, instrument });
    }
    if (candidates.length) {
      const values: unknown[] = [];
      const tuples = candidates.map(({ input, instrument }) => {
        const start = values.length;
        values.push(input.market, instrument.market, instrument.code, instrument.name || instrument.code, input.ruleType, input.threshold, input.enabled);
        return `($${start + 1},$${start + 2},$${start + 3},$${start + 4},$${start + 5},$${start + 6},$${start + 7})`;
      });
      const saved = await client.query(
        `INSERT INTO price_detection_rules(market, exchange, code, name, rule_type, threshold, enabled) VALUES ${tuples.join(",")}
         ON CONFLICT (market, exchange, code, rule_type, threshold) DO NOTHING
         RETURNING id, market, exchange, code, name, rule_type, threshold, enabled, created_at, updated_at`, values,
      );
      for (const item of candidates) {
        const key = JSON.stringify([item.input.market, item.instrument.market, item.instrument.code, item.input.ruleType, item.input.threshold]);
        const row = saved.rows.find(value => JSON.stringify([value.market, value.exchange, value.code, value.rule_type, Number(value.threshold)]) === key);
        outcomes.set(item.index, row ? mapRule(row) : "DUPLICATE_RULE");
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
  if ([...outcomes.values()].some(value => value !== "DUPLICATE_RULE" && value !== "RULE_LIMIT_REACHED")) invalidate();
  return outcomes;
}

export async function findEligiblePriceRuleExchangesBatch(inputs: PriceRuleInput[]) {
  if (!inputs.length) return new Map<string, string[]>();
  const result = await getPool().query(
    `SELECT i.code, array_agg(DISTINCT u.market ORDER BY u.market) AS exchanges
       FROM unnest($1::text[]) AS i(code) JOIN us_common_stock_universe u ON (u.code = i.code OR u.realtime_symbol = i.code)
      WHERE ${commonStockEligibilitySql("US", "u", { requireDailyActive: false })} AND u.market IN ('NAS','NYS','AMS')
      GROUP BY i.code`, [inputs.map(input => input.code)]);
  return new Map(result.rows.map(row => [String(row.code), row.exchanges.map(String)]));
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
