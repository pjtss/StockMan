import { buildAccumulationSql } from "../lib/accumulation-repository";
import { validDailyCandleSql } from "../lib/candle-sql-quality";
import type { AccumulationRegion } from "../lib/accumulation-session";

/** Experimental bulk plan with an exact older-history fallback. */
export function buildBulkProbeSql(region: AccumulationRegion) {
  const original = buildAccumulationSql(region);
  const boundary = original.indexOf("SELECT e.market");
  if (boundary < 0) throw new Error("INVALID_ACCUMULATION_SQL");
  const candles = region === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
  const columns = "c.market,c.code,c.candle_date,c.candle_time,c.fetched_at,c.open,c.high,c.low,c.close,c.volume";
  const tuple = (a: string) => `jsonb_build_array(${a}.candle_date,${a}.candle_time,${a}.fetched_at,${a}.open,${a}.high,${a}.low,${a}.close,${a}.volume)`;
  return original.slice(0, boundary).trimEnd() + `,
    ranked AS (
      SELECT ${columns},row_number() OVER (PARTITION BY c.market,c.code ORDER BY c.candle_date DESC) AS rn
      FROM ${candles} c JOIN eligible e ON e.market=c.market AND e.code=c.code
      WHERE c.timeframe='D' AND c.candle_date BETWEEN $4 AND $2 AND ${validDailyCandleSql("c")}
    ), packed AS (
      SELECT r.market,r.code,count(*) AS n,jsonb_agg(${tuple("r")} ORDER BY r.candle_date) AS candles
      FROM ranked r WHERE r.rn <= $3 GROUP BY r.market,r.code
    )
    SELECT e.market,e.code,e.name,e.market_cap,e.listed_shares,e.fundamental_observed_at,e.fundamental_updated_at,
      coalesce(older.candles,'[]'::jsonb) || coalesce(p.candles,'[]'::jsonb) AS candles
    FROM eligible e LEFT JOIN packed p ON p.market=e.market AND p.code=e.code
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(${tuple("x")} ORDER BY x.candle_date) AS candles FROM (
        SELECT ${columns} FROM ${candles} c
        WHERE c.market=e.market AND c.code=e.code AND c.timeframe='D' AND c.candle_date < $4 AND ${validDailyCandleSql("c")}
        ORDER BY c.candle_date DESC LIMIT greatest(0,$3::bigint-coalesce(p.n,0))
      ) x
    ) older ON true ORDER BY e.market,e.code`;
}

export function bulkProbeCutoff(cutoff: string) {
  const date = new Date(`${cutoff.slice(0, 4)}-${cutoff.slice(4, 6)}-${cutoff.slice(6, 8)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 210);
  return date.toISOString().slice(0, 10).replaceAll("-", "");
}
