import { sql, type SQL } from "drizzle-orm";
import { commonStockEligibilitySql } from "./instrument-eligibility";
import type { AccumulationRegion } from "./accumulation-session";

/** Rebuild only an officially eligible symbol inside its candle-write transaction. */
export async function refreshAccumulationHistoryCache(
  execute: (statement: SQL) => Promise<unknown>, region: AccumulationRegion, market: string, code: string,
) {
  const universe = sql.raw(region === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe");
  const eligibility = sql.raw(commonStockEligibilitySql(region, "u"));
  await execute(sql`INSERT INTO accumulation_daily_history_cache(region,market,code,valid,latest_date,candles)
    SELECT ${region},u.market,u.code,true,h.latest_date,h.candles FROM ${universe} u
    CROSS JOIN LATERAL accumulation_daily_history(${region},u.market,u.code) h
    WHERE u.market=${market} AND u.code=${code} AND ${eligibility}
    ON CONFLICT(region,market,code) DO UPDATE SET valid=true,latest_date=EXCLUDED.latest_date,candles=EXCLUDED.candles`);
}
