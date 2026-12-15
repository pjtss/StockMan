import { getPool } from "./db";
import { ACCUMULATION_POLICY } from "./accumulation-screener-core";
import { cacheDateCutoff, type AccumulationRegion } from "./accumulation-session";
import type { AccumulationInstrument } from "./accumulation-scan";
import { validDailyCandleSql } from "./candle-sql-quality";
import { commonStockEligibilitySql } from "./instrument-eligibility";
import type { Pool, PoolClient } from "pg";

const ACQUIRE_TIMEOUT_MS = 5_000;
const QUERY_TIMEOUT_MS = 30_000;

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
  candle_date: string | null; candle_time: Date | string | null; fetched_at: Date | string | null;
  open: number | string | null; high: number | string | null; low: number | string | null;
  close: number | string | null; volume: number | string | null;
};
const tables = {
  KR: { universe: "kr_common_stock_universe", candles: "kr_instrument_universe_candles",
    markets: ["KOSPI", "KOSDAQ"], filter: "AND f.currency = 'KRW' AND f.market_cap > 30000000000 AND f.fetched_at >= (to_date($2, 'YYYYMMDD') + INTERVAL '1 day' - INTERVAL '24 hours') AND f.fetched_at < (to_date($2, 'YYYYMMDD') + INTERVAL '1 day')" },
  US: { universe: "us_common_stock_universe", candles: "us_instrument_universe_candles",
    markets: ["NAS", "NYS", "AMS"], filter: "" },
} as const;
function timestamp(value: Date | string | null): string | null {
  if (value === null) return null;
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
export function groupAccumulationRows(rows: AccumulationDbRow[]): AccumulationInstrument[] {
  const groups = new Map<string, AccumulationInstrument>();
  for (const row of rows) {
    const key = row.market + ":" + row.code;
    let instrument = groups.get(key);
    if (!instrument) {
      instrument = { market: row.market, code: row.code, name: row.name,
        marketCap: nullablePositive(row.market_cap), listedShares: nullablePositive(row.listed_shares),
        fundamentalObservedAt: timestamp(row.fundamental_observed_at),
        fundamentalUpdatedAt: timestamp(row.fundamental_updated_at), candles: [] };
      groups.set(key, instrument);
    }
    if (row.candle_date !== null) instrument.candles.push({
      date: row.candle_date, tradingAt: timestamp(row.candle_time), updatedAt: timestamp(row.fetched_at) ?? "",
      open: numeric(row.open), high: numeric(row.high), low: numeric(row.low), close: numeric(row.close), volume: numeric(row.volume),
    });
  }
  return [...groups.values()];
}

/** One SELECT snapshot, no fetch providers or writes. Values remain parameterized. */
export async function loadAccumulationInstruments(region: AccumulationRegion, asOf: Date): Promise<AccumulationInstrument[]> {
  const config = tables[region];
  const sql = "WITH eligible AS (SELECT u.market,u.code,u.name,f.market_cap,f.listed_shares,f.observed_at AS fundamental_observed_at,f.fetched_at AS fundamental_updated_at "
    + "FROM " + config.universe + " u "
    + "LEFT JOIN LATERAL (SELECT market_cap,listed_shares,observed_at,fetched_at,currency FROM instrument_fundamental_snapshots f "
    + "WHERE f.market=u.market AND f.code=u.code AND f.observed_at < (to_date($2, 'YYYYMMDD') + INTERVAL '1 day') "
    + "ORDER BY f.observed_at DESC NULLS LAST,f.fetched_at DESC NULLS LAST LIMIT 1) f ON true "
    + "WHERE " + commonStockEligibilitySql(region, "u") + " AND u.market=ANY($1::text[]) "
    + config.filter + ") "
    + "SELECT e.market,e.code,e.name,e.market_cap,e.listed_shares,e.fundamental_observed_at,e.fundamental_updated_at, "
    + "c.candle_date,c.candle_time,c.fetched_at,c.open,c.high,c.low,c.close,c.volume FROM eligible e "
    + "LEFT JOIN LATERAL (SELECT c.candle_date,c.candle_time,c.fetched_at,c.open,c.high,c.low,c.close,c.volume FROM " + config.candles + " c "
    + "WHERE c.market=e.market AND c.code=e.code AND c.timeframe='D' AND c.candle_date <= $2 AND " + validDailyCandleSql("c")
    + " ORDER BY c.candle_date DESC LIMIT $3) c ON true "
    + "ORDER BY e.market,e.code,c.candle_date";
  const client = await acquireAccumulationClient(getPool());
  let destroy = false;
  try {
    await client.query("BEGIN READ ONLY");
    await client.query(`SET LOCAL statement_timeout = '${QUERY_TIMEOUT_MS}ms'`);
    const response = await client.query<AccumulationDbRow>({
      name: `accumulation-scan-${region.toLowerCase()}-daily-v2`,
      text: sql,
      values: [config.markets, cacheDateCutoff(region, asOf), ACCUMULATION_POLICY.historyBars],
    });
    await client.query("COMMIT");
    return groupAccumulationRows(response.rows);
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { destroy = true; }
    throw error;
  } finally { client.release(destroy); }
}
