-- Cover the daily candle columns used by the accumulation scanner.
CREATE INDEX CONCURRENTLY IF NOT EXISTS us_accumulation_daily_cover_idx
  ON us_instrument_universe_candles (market, code, candle_date DESC)
  INCLUDE (candle_time, fetched_at, open, high, low, close, volume)
  WHERE timeframe = 'D' AND close IS NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid = to_regclass('us_accumulation_daily_cover_idx') AND indisvalid AND indisready) THEN
    RAISE EXCEPTION 'us_accumulation_daily_cover_idx is invalid; inspect and remove the invalid index before retrying';
  END IF;
END $$;
