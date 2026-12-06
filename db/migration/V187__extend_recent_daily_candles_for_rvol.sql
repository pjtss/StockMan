-- Keep the fast per-instrument daily cache deep enough for RVOL(20), even
-- while today's unfinished daily candle is excluded from the scan.
WITH ranked AS (
  SELECT c.market, c.code, c.timeframe, c.candle_date,
         c.open, c.high, c.low, c.close, c.volume, c.trading_value, c.fetched_at,
         ROW_NUMBER() OVER (
           PARTITION BY c.market, c.code
           ORDER BY c.candle_date DESC
         ) AS row_number
    FROM us_instrument_universe_candles c
   WHERE c.timeframe = 'D'
     AND CASE WHEN c.candle_date ~ '^[0-9]{8}$' THEN
       substring(c.candle_date, 1, 4)::integer BETWEEN 1 AND 9999
       AND substring(c.candle_date, 5, 2)::integer BETWEEN 1 AND 12
       AND substring(c.candle_date, 7, 2)::integer BETWEEN 1 AND CASE substring(c.candle_date, 5, 2)::integer
         WHEN 2 THEN CASE WHEN substring(c.candle_date, 1, 4)::integer % 400 = 0 OR (substring(c.candle_date, 1, 4)::integer % 4 = 0 AND substring(c.candle_date, 1, 4)::integer % 100 <> 0) THEN 29 ELSE 28 END
         WHEN 4 THEN 30 WHEN 6 THEN 30 WHEN 9 THEN 30 WHEN 11 THEN 30 ELSE 31 END
       ELSE false END
     AND c.open > 0 AND c.high > 0 AND c.low > 0 AND c.close > 0 AND c.volume >= 0
     AND c.open < 'Infinity'::numeric AND c.high < 'Infinity'::numeric
     AND c.low < 'Infinity'::numeric AND c.close < 'Infinity'::numeric AND c.volume < 'Infinity'::numeric
     AND c.high >= GREATEST(c.open, c.low, c.close)
     AND c.low <= LEAST(c.open, c.high, c.close)
)
INSERT INTO us_recent_daily_candles
  (market, code, timeframe, candle_date, open, high, low, close, volume, trading_value, fetched_at)
SELECT market, code, timeframe, candle_date, open, high, low, close, volume, trading_value, fetched_at
  FROM ranked
 WHERE row_number <= 22
ON CONFLICT (market, code, candle_date) DO UPDATE
  SET timeframe = EXCLUDED.timeframe,
      open = EXCLUDED.open,
      high = EXCLUDED.high,
      low = EXCLUDED.low,
      close = EXCLUDED.close,
      volume = EXCLUDED.volume,
      trading_value = EXCLUDED.trading_value,
      fetched_at = EXCLUDED.fetched_at;

WITH ranked AS (
  SELECT c.market, c.code, c.timeframe, c.candle_date,
         c.open, c.high, c.low, c.close, c.volume, c.trading_value, c.fetched_at,
         ROW_NUMBER() OVER (
           PARTITION BY c.market, c.code
           ORDER BY c.candle_date DESC
         ) AS row_number
    FROM kr_instrument_universe_candles c
   WHERE c.timeframe = 'D'
     AND CASE WHEN c.candle_date ~ '^[0-9]{8}$' THEN
       substring(c.candle_date, 1, 4)::integer BETWEEN 1 AND 9999
       AND substring(c.candle_date, 5, 2)::integer BETWEEN 1 AND 12
       AND substring(c.candle_date, 7, 2)::integer BETWEEN 1 AND CASE substring(c.candle_date, 5, 2)::integer
         WHEN 2 THEN CASE WHEN substring(c.candle_date, 1, 4)::integer % 400 = 0 OR (substring(c.candle_date, 1, 4)::integer % 4 = 0 AND substring(c.candle_date, 1, 4)::integer % 100 <> 0) THEN 29 ELSE 28 END
         WHEN 4 THEN 30 WHEN 6 THEN 30 WHEN 9 THEN 30 WHEN 11 THEN 30 ELSE 31 END
       ELSE false END
     AND c.open > 0 AND c.high > 0 AND c.low > 0 AND c.close > 0 AND c.volume >= 0
     AND c.open < 'Infinity'::double precision AND c.high < 'Infinity'::double precision
     AND c.low < 'Infinity'::double precision AND c.close < 'Infinity'::double precision AND c.volume < 'Infinity'::double precision
     AND c.high >= GREATEST(c.open, c.low, c.close)
     AND c.low <= LEAST(c.open, c.high, c.close)
)
INSERT INTO kr_recent_daily_candles
  (market, code, timeframe, candle_date, open, high, low, close, volume, trading_value, fetched_at)
SELECT market, code, timeframe, candle_date, open, high, low, close, volume, trading_value, fetched_at
  FROM ranked
 WHERE row_number <= 22
ON CONFLICT (market, code, candle_date) DO UPDATE
  SET timeframe = EXCLUDED.timeframe,
      open = EXCLUDED.open,
      high = EXCLUDED.high,
      low = EXCLUDED.low,
      close = EXCLUDED.close,
      volume = EXCLUDED.volume,
      trading_value = EXCLUDED.trading_value,
      fetched_at = EXCLUDED.fetched_at;

COMMENT ON TABLE us_recent_daily_candles IS
  'Latest 22 valid daily candles per ticker for RVOL(20) and bounded daily reads.';
COMMENT ON TABLE kr_recent_daily_candles IS
  'Latest 22 valid daily candles per ticker for RVOL(20) and bounded daily reads.';
