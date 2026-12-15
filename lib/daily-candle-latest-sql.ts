import { validDailyCandleSql } from "./candle-sql-quality";

type CandleTable = "kr_instrument_universe_candles" | "us_instrument_universe_candles";
type CodeReference = "u.code" | "requested.code";

/** V67 uniquely identifies each candle by market, code, timeframe and date. */
export function latestDailyCandlesSql(table: CandleTable, code: CodeReference) {
  if (!["kr_instrument_universe_candles", "us_instrument_universe_candles"].includes(table)
    || !["u.code", "requested.code"].includes(code)) throw new Error("INVALID_CANDLE_SQL_REFERENCE");
  return `SELECT c.candle_date, c.open, c.high, c.low, c.close, c.volume,
      COALESCE(c.trading_value, c.close * c.volume) AS trading_value, c.fetched_at
    FROM ${table} c
    WHERE c.market = u.market AND c.code = ${code} AND c.timeframe = $3
      AND ${validDailyCandleSql("c")}
    ORDER BY c.candle_date DESC
    LIMIT $4`;
}
