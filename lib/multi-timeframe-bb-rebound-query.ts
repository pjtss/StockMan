import { validDailyCandleSql } from "@/lib/candle-sql-quality";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";
import { MULTI_TIMEFRAME_BB_WINDOW_LENGTH } from "@/lib/multi-timeframe-bb-window";

export function buildMultiTimeframeBbReboundCandleQuery(market: "KR" | "US") {
  const candlesTable = market === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
  const universeTable = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
  const dailyEligibility = commonStockEligibilitySql(market, "u");
  const laneEligibility = commonStockEligibilitySql(market, "universe");

  return `
    SELECT market, code, timeframe, date, open, high, low, close, volume, "fetchedAt"
    FROM (
      SELECT c.market, c.code, c.timeframe, c.candle_date AS date,
             c.open, c.high, c.low, c.close, c.volume, c.fetched_at AS "fetchedAt"
      FROM ${candlesTable} c
      JOIN ${universeTable} u ON u.market = c.market AND u.code = c.code
      WHERE c.timeframe = 'D' AND ${validDailyCandleSql("c")} AND ${dailyEligibility}

      UNION ALL

      SELECT candles.market, candles.code, candles.timeframe, candles.date,
             candles.open, candles.high, candles.low, candles.close,
             candles.volume, candles."fetchedAt"
      FROM ${universeTable} universe
      CROSS JOIN (VALUES
        ('W', ${MULTI_TIMEFRAME_BB_WINDOW_LENGTH}),
        ('M', ${MULTI_TIMEFRAME_BB_WINDOW_LENGTH})
      ) lane(timeframe, candle_limit)
      CROSS JOIN LATERAL (
        SELECT c.market, c.code, c.timeframe, c.candle_date AS date,
               c.open, c.high, c.low, c.close, c.volume,
               c.fetched_at AS "fetchedAt"
        FROM ${candlesTable} c
        WHERE c.market = universe.market AND c.code = universe.code
          AND c.timeframe = lane.timeframe AND ${validDailyCandleSql("c")}
        ORDER BY c.candle_date DESC
        LIMIT lane.candle_limit
      ) candles
      WHERE ${laneEligibility}
    ) candle_rows
    ORDER BY market, code, timeframe, date`;
}
