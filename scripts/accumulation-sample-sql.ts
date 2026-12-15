import { validDailyCandleSql } from "../lib/candle-sql-quality";
import type { AccumulationRegion } from "../lib/accumulation-session";

/** Limit eligible instruments before evaluating their candle histories. */
export function buildAccumulationSampleSql(sql: string, region: AccumulationRegion, size: number) {
  if (![1, 10, 50].includes(size)) throw new Error("INVALID_ACCUMULATION_SAMPLE");
  const start = "SELECT e.market";
  const source = "FROM eligible e";
  if (sql.split(start).length !== 2 || sql.split(source).length !== 2) throw new Error("INVALID_ACCUMULATION_SQL");
  const candles = region === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
  const sample = `, sampled AS MATERIALIZED (
    SELECT e.* FROM eligible e WHERE EXISTS (
      SELECT 1 FROM ${candles} c WHERE c.market=e.market AND c.code=e.code
        AND c.timeframe='D' AND c.candle_date <= $2 AND ${validDailyCandleSql("c")}
    ) ORDER BY e.market,e.code LIMIT ${size}
  ) `;
  return sql.replace(start, () => sample + start).replace("c.candles FROM eligible e", "c.candles FROM sampled e");
}
