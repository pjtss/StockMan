import { getPool } from "@/lib/db";
import { validDailyCandleSql } from "@/lib/candle-sql-quality";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";

export type DailyActivityPool = { query: (text: string, values?: unknown[]) => Promise<{ rowCount?: number | null }> };
export type DailyActivityStatusSyncReport =
  | { status: "COMPLETED"; updatedRows: Record<string, number> }
  | { status: "FAILED"; errorCode: string };
export type DailyActivityStatusSyncOptions = { force?: boolean };

/** 시장별 최신 일봉에서 7일을 초과해 지연된 종목과 일봉이 없는 종목을 비활성화한다. */
const ACTIVITY_STATUS_TTL_MS = 60_000;
const activityStatusCache = new Map<string, { expiresAt: number; value: Record<string, number> }>();
const activityStatusInflight = new Map<string, Promise<Record<string, number>>>();

export async function syncDailyActivityStatus(market?: "KR" | "US", poolOverride?: DailyActivityPool, options: DailyActivityStatusSyncOptions = {}) {
  // Test/diagnostic pools must not read or write the process-wide production cache.
  if (poolOverride) return syncDailyActivityStatusUncached(market, poolOverride);
  const inflightKey = market ?? "ALL";
  if (options.force) {
    const prior = activityStatusInflight.get(inflightKey);
    if (prior) await prior.catch(() => undefined);
    activityStatusCache.delete(inflightKey);
  }
  const cached = activityStatusCache.get(inflightKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const existing = activityStatusInflight.get(inflightKey);
  if (existing) return existing;
  const request = syncDailyActivityStatusUncached(market, poolOverride);
  activityStatusInflight.set(inflightKey, request);
  try {
    const value = await request;
    activityStatusCache.set(inflightKey, { value, expiresAt: Date.now() + ACTIVITY_STATUS_TTL_MS });
    return value;
  } finally {
    if (activityStatusInflight.get(inflightKey) === request) activityStatusInflight.delete(inflightKey);
  }
}

/** Keep a completed candle refresh successful when this optional follow-up fails. */
export async function syncDailyActivityStatusBestEffort(
  market: "KR" | "US",
  sync: (market: "KR" | "US", poolOverride?: DailyActivityPool, options?: DailyActivityStatusSyncOptions) => Promise<Record<string, number>> = syncDailyActivityStatus,
): Promise<DailyActivityStatusSyncReport> {
  try {
    return { status: "COMPLETED", updatedRows: await sync(market, undefined, { force: true }) };
  } catch (error) {
    const candidate = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    const errorCode = /^[A-Za-z0-9_-]{1,32}$/.test(candidate) ? candidate : "UNKNOWN";
    return { status: "FAILED", errorCode };
  }
}

async function syncDailyActivityStatusUncached(market?: "KR" | "US", poolOverride?: DailyActivityPool) {
  const pool = poolOverride ?? getPool();
  const result: Record<string, number> = {};
  const jobs = ([
    ["kr_common_stock_universe", "kr_latest_daily_candles", "kr_latest_daily_candles", "", ["KOSPI", "KOSDAQ"]],
    ["us_common_stock_universe", "us_latest_daily_candles", "us_instrument_universe_candles", " AND c.timeframe='D'", ["NAS", "AMS", "NYS"]],
  ] as const).filter(([universe]) => !market || (market === "KR" ? universe.startsWith("kr_") : universe.startsWith("us_")));
  await Promise.all(jobs.map(async ([universe, latestCandles, activityCandles, timeframeFilter, markets]) => {
    const eligible = commonStockEligibilitySql(universe.startsWith("kr_") ? "KR" : "US", "u", { requireDailyActive: false }).replaceAll(" = ", "=").replaceAll(", ", ",");
    const r = await pool.query(`WITH eligible_universe AS (SELECT u.market,u.code FROM ${universe} u WHERE ${eligible} AND u.market=ANY($1)), valid_latest_candles AS (SELECT c.market,c.candle_date FROM ${latestCandles} c WHERE ${validDailyCandleSql("c")} AND c.market=ANY($1)), market_latest AS (SELECT market,MAX(candle_date) AS candle_date FROM valid_latest_candles GROUP BY market), recent_activity AS (SELECT DISTINCT c.market,c.code FROM ${activityCandles} c JOIN eligible_universe e ON e.market=c.market AND e.code=c.code JOIN market_latest ml ON ml.market=c.market WHERE ${validDailyCandleSql("c")}${timeframeFilter} AND c.market=ANY($1) AND c.volume > 0 AND c.candle_date >= to_char(to_date(ml.candle_date,'YYYYMMDD') - interval '7 days','YYYYMMDD')), desired_status AS (SELECT u.market,u.code,(a.code IS NOT NULL) AS daily_active FROM ${universe} u JOIN market_latest ml ON ml.market=u.market LEFT JOIN recent_activity a ON a.market=u.market AND a.code=u.code WHERE ${eligible} AND u.market=ANY($1)) UPDATE ${universe} u SET daily_active=d.daily_active,updated_at=NOW() FROM desired_status d WHERE u.market=d.market AND u.code=d.code AND u.daily_active IS DISTINCT FROM d.daily_active RETURNING u.daily_active`, [markets]);
    result[universe] = r.rowCount ?? 0;
  }));
  return result;
}
