import { getPool } from "./db";
import { ACCUMULATION_POLICY } from "./accumulation-screener-core";
import { cacheDateCutoff, type AccumulationRegion } from "./accumulation-session";
import type { AccumulationInstrument } from "./accumulation-scan";
import { validDailyCandleSql } from "./candle-sql-quality";
import { commonStockEligibilitySql } from "./instrument-eligibility";
import type { Pool, PoolClient } from "pg";
import { createAccumulationLoadMetrics, type AccumulationLoadMetrics, type AccumulationLoadSnapshot } from "./accumulation-load-metrics";
import { accumulationRevisionKey, createAccumulationRevisionCache, type AccumulationRevisionPartitions } from "./accumulation-revision-cache";
import { markRevisionHistory } from "./accumulation-history-ownership";

const sourceLoadTimings = new WeakMap<AccumulationInstrument[], AccumulationLoadSnapshot>();
const revisionCache = createAccumulationRevisionCache();
export function getAccumulationSourceLoadTimings(instruments: AccumulationInstrument[]) {
  return sourceLoadTimings.get(instruments);
}

const ACQUIRE_TIMEOUT_MS = 5_000;
const QUERY_TIMEOUT_MS = 30_000;
// Leave headroom below the 60-second public proxy timeout.
const SCAN_TIMEOUT_MS = 45_000;
export const ACCUMULATION_PARTITIONS = 16;
const PARTITION_CONCURRENCY = 4;
/** Bound concurrent database work across both markets in this process. */
function concurrencyGate(limit: number) {
  let running = 0;
  const waiting: Array<() => void> = [];
  return async function run<T>(work: () => Promise<T>, deadline: number): Promise<T> {
    if (Date.now() >= deadline) throw new Error("ACCUMULATION_SCAN_TIMEOUT");
    if (running >= limit) {
      await new Promise<void>((resolve, reject) => {
        const resume = () => { clearTimeout(timer); resolve(); };
        const timer = setTimeout(() => {
          const index = waiting.indexOf(resume);
          if (index >= 0) waiting.splice(index, 1);
          reject(new Error("ACCUMULATION_SCAN_TIMEOUT"));
        }, Math.max(1, deadline - Date.now()));
        waiting.push(resume);
      });
    } else running++;
    try {
      if (Date.now() >= deadline) throw new Error("ACCUMULATION_SCAN_TIMEOUT");
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
function remainingMs(deadline: number) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("ACCUMULATION_SCAN_TIMEOUT");
  return remaining;
}
const withPartitionSlot = concurrencyGate(PARTITION_CONCURRENCY);
// Reserve pool capacity for partition clients even when multiple cutoffs are requested.
const withSnapshotSlot = concurrencyGate(2);

/** Release a client that arrives after the caller has stopped waiting. */
export function acquireAccumulationClient(pool: Pick<Pool, "connect">, timeoutMs = ACQUIRE_TIMEOUT_MS): Promise<PoolClient> {
  return new Promise((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => { expired = true; reject(new Error("ACCUMULATION_POOL_TIMEOUT")); }, timeoutMs);
    pool.connect().then(client => {
      clearTimeout(timer);
      if (expired) client.release();
      else resolve(client);
    }, error => { clearTimeout(timer); if (!expired) reject(error); });
  });
}

export type AccumulationDbRow = {
  market: string; code: string; name: string; market_cap: number | string | null;
  listed_shares: number | string | null; fundamental_observed_at: Date | string | null;
  fundamental_updated_at: Date | string | null;
  candles: Array<[string, string | null, string | null, number | string | null, number | string | null,
    number | string | null, number | string | null, number | string | null]> | null;
};
type PackedAccumulationCandles = {
  v: 1;
  c: Array<[string, string | number | null, string | number | null, number | string | null, number | string | null,
    number | string | null, number | string | null, number | string | null]>;
};
export type AccumulationDriverRow = Omit<AccumulationDbRow, "candles"> & {
  candles: AccumulationDbRow["candles"] | PackedAccumulationCandles;
  cache_hit?: boolean;
  packed_cache_hit?: boolean;
  history_revision?: string | null;
  history_reused?: boolean;
};
const tables = {
  KR: { universe: "kr_common_stock_universe", candles: "kr_instrument_universe_candles",
    markets: ["KOSPI", "KOSDAQ"], filter: "AND f.currency = 'KRW' AND f.market_cap > 30000000000 AND f.fetched_at >= (to_date($2, 'YYYYMMDD') + INTERVAL '1 day' - INTERVAL '24 hours') AND f.fetched_at < (to_date($2, 'YYYYMMDD') + INTERVAL '1 day')" },
  US: { universe: "us_common_stock_universe", candles: "us_instrument_universe_candles",
    markets: ["NAS", "NYS", "AMS"], filter: "" },
} as const;
const utcTimestampPattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/;
const monthDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function timestamp(value: Date | string | number | null): string | null {
  if (value === null) return null;
  if (typeof value === "string") {
    const match = utcTimestampPattern.exec(value);
    if (match) {
      const [, yearText, monthText, dayText, hourText, minuteText, secondText, fraction = ""] = match;
      const year = Number(yearText), month = Number(monthText), day = Number(dayText);
      const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
      const days = month === 2 && leap ? 29 : monthDays[month - 1];
      // Keep unusual or normalized dates on the standard Date parsing path.
      if (days !== undefined && day >= 1 && day <= days && Number(hourText) < 24
        && Number(minuteText) < 60 && Number(secondText) < 60) {
        return value.slice(0, 19) + "." + fraction.padEnd(3, "0").slice(0, 3) + "Z";
      }
    }
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function numeric(value: number | string | null): number {
  return value === null || (typeof value === "string" && value.trim() === "") ? NaN : Number(value);
}
function nullablePositive(value: number | string | null): number | null {
  const number = numeric(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}
export function groupAccumulationRows(rows: AccumulationDriverRow[], options: { deferPackedTimestamps?: boolean } = {}): AccumulationInstrument[] {
  // Candle JSON repeats timestamps across bars. Reuse conversions for this result only.
  const timestamps = new Map<string, string | null>();
  const days = new Map<number, string>();
  const parts = Array.from({ length: 1000 }, (_, i) => String(i).padStart(3, "0"));
  const pairs = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));
  const numericTimestamp = (value: number): string | null => {
    if (!Number.isSafeInteger(value) || value < -2208988800000 || value >= 4102444800000) return timestamp(value);
    const day = Math.floor(value / 86400000);
    let prefix = days.get(day);
    if (prefix === undefined) {
      prefix = new Date(day * 86400000).toISOString().slice(0, 10);
      if (days.size < 4096) days.set(day, prefix);
    }
    const time = value - day * 86400000;
    return prefix + "T" + pairs[Math.floor(time / 3600000)] + ":" + pairs[Math.floor(time / 60000) % 60]
      + ":" + pairs[Math.floor(time / 1000) % 60] + "." + parts[time % 1000] + "Z";
  };
  const cachedTimestamp = (value: Date | string | number | null): string | null => {
    if (typeof value === "number") return numericTimestamp(value);
    if (typeof value !== "string") return timestamp(value);
    const cached = timestamps.get(value);
    if (cached !== undefined) return cached;
    const result = timestamp(value);
    // Once full, stop admitting new values. Evicting on every unique candle
    // makes the conversion path expensive for histories with distinct times.
    if (timestamps.size < 8192) timestamps.set(value, result);
    return result;
  };
  const candleTimestamp = (value: string | number | null): string | number | null => {
    if (options.deferPackedTimestamps && typeof value === "number" && Number.isSafeInteger(value)
      && value >= -2208988800000 && value < 4102444800000) return value;
    return cachedTimestamp(value);
  };
  return rows.map(row => ({ market: row.market, code: row.code, name: row.name,
        marketCap: nullablePositive(row.market_cap), listedShares: nullablePositive(row.listed_shares),
        fundamentalObservedAt: cachedTimestamp(row.fundamental_observed_at),
        fundamentalUpdatedAt: cachedTimestamp(row.fundamental_updated_at),
        candles: (row.candles && !Array.isArray(row.candles) ? row.candles.c : row.candles ?? []).map(([date, tradingAt, fetchedAt, open, high, low, close, volume]) => ({
          date, tradingAt: candleTimestamp(tradingAt), updatedAt: candleTimestamp(fetchedAt) ?? "",
          open: numeric(open), high: numeric(high), low: numeric(low), close: numeric(close), volume: numeric(volume),
        })),
  }));
}

/** Shared with the read-only production plan probe. */
export function buildAccumulationSql(region: AccumulationRegion): string {
  const config = tables[region];
  return "WITH eligible AS (SELECT u.market,u.code,u.name,f.market_cap,f.listed_shares,f.observed_at AS fundamental_observed_at,f.fetched_at AS fundamental_updated_at "
    + "FROM " + config.universe + " u "
    // The snapshot table has a unique (market, code) constraint.
    + "LEFT JOIN instrument_fundamental_snapshots f ON f.market=u.market AND f.code=u.code "
    + "AND f.observed_at < (to_date($2, 'YYYYMMDD') + INTERVAL '1 day') "
    + "WHERE " + commonStockEligibilitySql(region, "u") + " AND u.market=ANY($1::text[]) "
    + config.filter + ") "
    + "SELECT e.market,e.code,e.name,e.market_cap,e.listed_shares,e.fundamental_observed_at,e.fundamental_updated_at, "
    + "(h.market IS NOT NULL) AS cache_hit, (h.market IS NOT NULL AND h.packed_candles IS NOT NULL) AS packed_cache_hit, "
    + "CASE WHEN h.market IS NOT NULL THEN COALESCE(h.packed_candles,h.candles) ELSE "
    + "(SELECT json_agg(json_build_array(x.candle_date,x.candle_time,x.fetched_at,x.open,x.high,x.low,x.close,x.volume) ORDER BY x.candle_date) "
    + "FROM (SELECT c.candle_date,c.candle_time,c.fetched_at,c.open,c.high,c.low,c.close,c.volume FROM " + config.candles + " c "
    + "WHERE c.market=e.market AND c.code=e.code AND c.timeframe='D' AND c.close IS NOT NULL AND c.candle_date <= $2 AND " + validDailyCandleSql("c")
    + " ORDER BY c.candle_date DESC LIMIT $3) x) END AS candles FROM eligible e "
    + "LEFT JOIN accumulation_daily_history_cache h ON h.region='" + region + "' AND h.market=e.market AND h.code=e.code "
    + "AND $3 = 120 AND h.valid AND (h.latest_date IS NULL OR h.latest_date <= $2) "
    + "ORDER BY e.market,e.code";
}

/** Each instrument belongs to exactly one partition. */
export function buildPartitionedAccumulationSql(region: AccumulationRegion): string {
  const anchor = "AND u.market=ANY($1::text[])";
  const sql = buildAccumulationSql(region);
  if (sql.split(anchor).length !== 2) throw new Error("INVALID_ACCUMULATION_SQL");
  return sql.replace(anchor, anchor + " AND ((hashtext(u.market || ':' || u.code)::bigint & 2147483647) % $4::bigint) = $5::bigint");
}

/** Omit history only when the same snapshot confirms the cached revision. */
export function buildRevisionAccumulationSql(region: AccumulationRegion): string {
  const sql = buildPartitionedAccumulationSql(region);
  const start = "CASE WHEN h.market IS NOT NULL THEN COALESCE(h.packed_candles,h.candles) ELSE ";
  const end = " END AS candles";
  const offset = sql.indexOf(start);
  const endOffset = sql.indexOf(end, offset);
  if (offset < 0 || endOffset < 0 || sql.indexOf(start, offset + 1) >= 0) throw new Error("INVALID_ACCUMULATION_SQL");
  const expression = sql.slice(offset, endOffset + end.length);
  const reusable = "h.packed_candles IS NOT NULL AND h.cache_revision IS NOT NULL AND ($6::jsonb ->> (e.market || ':' || e.code)) = h.cache_revision::text";
  return sql.replace(expression, () => "h.cache_revision::text AS history_revision, COALESCE((" + reusable + "),false) AS history_reused, "
    + "CASE WHEN " + reusable + " THEN NULL ELSE " + expression.replace(/ AS candles$/, "") + " END AS candles");
}

async function loadPartition(region: AccumulationRegion, cutoff: string, snapshot: string, partition: number, deadline: number, metrics: AccumulationLoadMetrics, previous?: AccumulationRevisionPartitions[number]) {
  const config = tables[region];
  const waitStarted = metrics.start();
  let client: PoolClient;
  try { client = await acquireAccumulationClient(getPool(), Math.min(ACQUIRE_TIMEOUT_MS, remainingMs(deadline))); }
  finally { metrics.finish("poolWait", waitStarted); }
  let destroy = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    // PostgreSQL requires a literal for SET TRANSACTION SNAPSHOT.
    if (!/^[0-9A-F]+-[0-9A-F]+-[0-9]+$/i.test(snapshot)) throw new Error("INVALID_ACCUMULATION_SNAPSHOT");
    await client.query("SET TRANSACTION SNAPSHOT '" + snapshot + "'");
    await client.query(`SET LOCAL statement_timeout = '${Math.min(QUERY_TIMEOUT_MS, remainingMs(deadline))}ms'`);
    const queryStarted = metrics.start();
    let response;
    try {
      response = await client.query<AccumulationDriverRow>({
        name: `accumulation-scan-${region.toLowerCase()}-partition-v8`,
        text: buildRevisionAccumulationSql(region),
        values: [config.markets, cutoff, ACCUMULATION_POLICY.historyBars, ACCUMULATION_PARTITIONS, partition,
          JSON.stringify(Object.fromEntries(Array.from(previous ?? [], ([key, entry]) => [key, entry.revision])))],
      });
    } finally { metrics.finish("query", queryStarted); }
    metrics.recordCacheRows(response.rows);
    await client.query("COMMIT");
    return response.rows;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { destroy = true; }
    throw error;
  } finally { client.release(destroy); }
}

/** Read all partitions from one exported snapshot, without provider calls or writes. */
export async function loadAccumulationInstruments(region: AccumulationRegion, asOf: Date): Promise<AccumulationInstrument[]> {
  const deadline = Date.now() + SCAN_TIMEOUT_MS;
  const metrics = createAccumulationLoadMetrics();
  let failed = true;
  let admitted = false;
  const gateStarted = metrics.start();
  try {
    const result = await withSnapshotSlot(() => {
      admitted = true;
      metrics.finish("snapshotGate", gateStarted);
      return loadSnapshot(region, asOf, deadline, metrics);
    }, deadline);
    sourceLoadTimings.set(result, metrics.snapshot());
    failed = false;
    return result;
  } finally {
    if (!admitted) metrics.finish("snapshotGate", gateStarted);
    const timing = metrics.snapshot();
    if (process.env.NODE_ENV !== "test" && (failed || timing.elapsedMs >= 5000)) {
      console.info("[AccumulationLoad]", JSON.stringify({ region, failed, ...timing }));
    }
  }
}

async function loadSnapshot(region: AccumulationRegion, asOf: Date, deadline: number, metrics: AccumulationLoadMetrics): Promise<AccumulationInstrument[]> {
  const cutoff = cacheDateCutoff(region, asOf);
  const waitStarted = metrics.start();
  let client: PoolClient;
  try { client = await acquireAccumulationClient(getPool(), Math.min(ACQUIRE_TIMEOUT_MS, remainingMs(deadline))); }
  finally { metrics.finish("poolWait", waitStarted); }
  let destroy = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const exported = await client.query<{ snapshot: string }>("SELECT pg_export_snapshot() AS snapshot");
    const snapshot = exported.rows[0]?.snapshot;
    if (!snapshot) throw new Error("INVALID_ACCUMULATION_SNAPSHOT");
    const partitions: AccumulationInstrument[][] = new Array(ACCUMULATION_PARTITIONS);
    const previous = revisionCache.get(region, cutoff);
    const nextRevisions: AccumulationRevisionPartitions = Array.from({ length: ACCUMULATION_PARTITIONS }, () => new Map());
    let next = 0;
    let failed = false;
    const worker = async () => {
      while (!failed) {
        const index = next++;
        if (index >= ACCUMULATION_PARTITIONS) return;
        const gateStarted = metrics.start();
        let admitted = false;
        try {
          const rows = await withPartitionSlot(() => {
            admitted = true;
            metrics.finish("partitionGate", gateStarted);
            return loadPartition(region, cutoff, snapshot, index, deadline, metrics, previous?.[index]);
          }, deadline);
          // Release each raw driver result after mapping instead of retaining all
          // partitions alongside the final instrument objects.
          const mappingStarted = metrics.start();
          try {
            const mapped = groupAccumulationRows(rows, { deferPackedTimestamps: true });
            for (let i = 0; i < rows.length; i++) {
              const row = rows[i], instrument = mapped[i];
              const key = accumulationRevisionKey(row.market, row.code);
              if (row.history_reused) {
                const entry = previous?.[index].get(key);
                if (!entry || entry.revision !== row.history_revision) throw new Error("INVALID_ACCUMULATION_REVISION");
                instrument.candles = entry.candles;
              }
              if (row.packed_cache_hit && row.history_revision) {
                markRevisionHistory(instrument.candles);
                nextRevisions[index].set(key, { revision: row.history_revision, candles: instrument.candles });
              }
            }
            partitions[index] = mapped;
          }
          finally { metrics.finish("mapping", mappingStarted); }
        } catch (error) {
          failed = true;
          throw error;
        } finally { if (!admitted) metrics.finish("partitionGate", gateStarted); }
      }
    };
    // Keep the exporter alive until all active workers have finished or rolled back.
    const outcomes = await Promise.allSettled(Array.from({ length: PARTITION_CONCURRENCY }, worker));
    const failure = outcomes.find(result => result.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
    await client.query("COMMIT");
    revisionCache.set(region, cutoff, nextRevisions);
    return partitions.flat();
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { destroy = true; }
    throw error;
  } finally { client.release(destroy); }
}
