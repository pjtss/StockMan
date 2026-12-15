-- Match the accumulation query's complete valid-candle predicate.
CREATE INDEX CONCURRENTLY IF NOT EXISTS kr_accumulation_valid_daily_idx
  ON kr_instrument_universe_candles (market, code, candle_date DESC)
  INCLUDE (candle_time, fetched_at, open, high, low, close, volume)
  WHERE timeframe = 'D' AND close IS NOT NULL AND CASE WHEN candle_date ~ '^[0-9]{8}$' THEN
      substring(candle_date, 1, 4)::integer BETWEEN 1 AND 9999
      AND substring(candle_date, 5, 2)::integer BETWEEN 1 AND 12
      AND substring(candle_date, 7, 2)::integer BETWEEN 1 AND CASE substring(candle_date, 5, 2)::integer
        WHEN 2 THEN CASE WHEN substring(candle_date, 1, 4)::integer % 400 = 0 OR (substring(candle_date, 1, 4)::integer % 4 = 0 AND substring(candle_date, 1, 4)::integer % 100 <> 0) THEN 29 ELSE 28 END
        WHEN 4 THEN 30 WHEN 6 THEN 30 WHEN 9 THEN 30 WHEN 11 THEN 30
        ELSE 31 END
    ELSE false END
    AND open > 0 AND high > 0 AND low > 0 AND close > 0 AND volume >= 0
    AND open < 'Infinity'::numeric
    AND high < 'Infinity'::numeric
    AND low < 'Infinity'::numeric
    AND close < 'Infinity'::numeric
    AND volume < 'Infinity'::numeric
    AND high >= GREATEST(open, low, close)
    AND low <= LEAST(open, high, close);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid = to_regclass('kr_accumulation_valid_daily_idx') AND indisvalid AND indisready) THEN
    RAISE EXCEPTION 'kr_accumulation_valid_daily_idx is invalid; inspect before retrying';
  END IF;
END $$;
