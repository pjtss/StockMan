import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { validDailyCandleSql } from "@/lib/candle-sql-quality";

/**
 * Rebuilds weekly OHLCV from persisted daily candles for the eligible universe.
 * KIS weekly rows take precedence over local projections of daily candles.
 */
export async function upsertWeeklyFromDaily(market: "KR" | "US", options: { minDailyCoverage?: number; runDailyTotal?: number; runDailySuccess?: number } = {}) {
  const db = getDb();
  const universe = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
  const candles = market === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
  const latestDaily = market === "KR" ? "kr_latest_daily_candles" : "us_latest_daily_candles";
  const coverage = await db.execute(sql.raw(`SELECT COUNT(*)::int AS total, COUNT(c.code)::int AS ready
    FROM ${universe} u LEFT JOIN ${latestDaily} c ON c.market = u.market AND c.code = u.code AND ${validDailyCandleSql("c")}
    WHERE u.enabled = true AND u.daily_active = true AND u.instrument_type = 'COMMON_STOCK'`));
  const total = Number((coverage.rows[0] as any)?.total ?? 0);
  const ready = Number((coverage.rows[0] as any)?.ready ?? 0);
  const ratio = total > 0 ? ready / total : 0;
  const minCoverage = options.minDailyCoverage ?? 0.9;
  if (options.runDailyTotal !== undefined) {
    const runRatio = options.runDailyTotal > 0 ? (options.runDailySuccess ?? 0) / options.runDailyTotal : 0;
    if (runRatio < minCoverage) return { market, skipped: true, reason: "RUN_DAILY_SUCCESS_BELOW_GATE", dailyTotal: total, dailyReady: ready, dailyCoverage: Number(ratio.toFixed(4)), runDailyTotal: options.runDailyTotal, runDailySuccess: options.runDailySuccess ?? 0, runDailySuccessRate: Number(runRatio.toFixed(4)), requiredCoverage: minCoverage, upserted: 0, weeklyCandleCount: 0, source: "LOCAL_DERIVED" };
  }
  else if (ratio < minCoverage) return { market, skipped: true, reason: "DAILY_COVERAGE_BELOW_GATE", dailyTotal: total, dailyReady: ready, dailyCoverage: Number(ratio.toFixed(4)), requiredCoverage: minCoverage, upserted: 0, weeklyCandleCount: 0, source: "LOCAL_DERIVED" };
  const result = await db.execute(sql.raw(`
    WITH weekly AS (
      SELECT c.market, c.code,
             TO_CHAR(DATE_TRUNC('week', TO_DATE(c.candle_date, 'YYYYMMDD')), 'YYYYMMDD') AS week_start,
             MAX(c.candle_date) FILTER (WHERE c.candle_date IS NOT NULL) AS candle_date,
             MAX(c.candle_date) AS period_end_date,
             (array_agg(c.open ORDER BY c.candle_date ASC))[1] AS open,
             MAX(c.high) AS high,
             MIN(c.low) AS low,
             (array_agg(c.close ORDER BY c.candle_date DESC))[1] AS close,
             SUM(COALESCE(c.volume, 0)) AS volume
      FROM ${candles} c
             JOIN ${universe} u ON u.market = c.market AND u.code = c.code AND u.enabled = true AND u.daily_active = true AND u.instrument_type = 'COMMON_STOCK'
      WHERE c.timeframe = 'D' AND ${validDailyCandleSql("c")}
      GROUP BY c.market, c.code, DATE_TRUNC('week', TO_DATE(c.candle_date, 'YYYYMMDD'))
    )
    INSERT INTO ${candles} (market, code, timeframe, candle_date, period_end_date, candle_time, open, high, low, close, volume, source, fetched_at)
    SELECT market, code, 'W', candle_date, period_end_date, NULL, open, high, low, close, volume, 'LOCAL_DERIVED', NOW()
    FROM weekly w
    WHERE NOT EXISTS (
      SELECT 1 FROM ${candles} original
      WHERE original.market = w.market AND original.code = w.code AND original.timeframe = 'W'
        AND original.source = 'KIS' AND original.candle_date BETWEEN w.week_start
          AND TO_CHAR(TO_DATE(w.week_start, 'YYYYMMDD') + 6, 'YYYYMMDD')
    )
    ON CONFLICT (market, code, timeframe, candle_date) DO UPDATE SET
      period_end_date = EXCLUDED.period_end_date, open = EXCLUDED.open, high = EXCLUDED.high,
      low = EXCLUDED.low, close = EXCLUDED.close, volume = EXCLUDED.volume,
      source = EXCLUDED.source, fetched_at = EXCLUDED.fetched_at
    WHERE ${candles}.source = 'LOCAL_DERIVED'
      AND ROW(${candles}.period_end_date, ${candles}.open, ${candles}.high, ${candles}.low, ${candles}.close, ${candles}.volume)
          IS DISTINCT FROM ROW(EXCLUDED.period_end_date, EXCLUDED.open, EXCLUDED.high, EXCLUDED.low, EXCLUDED.close, EXCLUDED.volume)
  `));
  await db.execute(sql.raw(`DELETE FROM ${candles} c WHERE c.timeframe = 'W' AND c.source = 'LOCAL_DERIVED' AND NOT EXISTS (SELECT 1 FROM ${universe} u WHERE u.market = c.market AND u.code = c.code AND u.enabled = true)`));
  const count = await db.execute(sql.raw(`SELECT COUNT(*)::int AS count FROM ${candles} c WHERE c.timeframe = 'W' AND EXISTS (SELECT 1 FROM ${universe} u WHERE u.market = c.market AND u.code = c.code AND u.enabled = true)`));
  return { market, skipped: false, dailyTotal: total, dailyReady: ready, dailyCoverage: Number(ratio.toFixed(4)), requiredCoverage: minCoverage, upserted: Number((result as any).rowCount ?? 0), weeklyCandleCount: Number((count.rows[0] as any)?.count ?? 0), source: "LOCAL_DERIVED" };
}
