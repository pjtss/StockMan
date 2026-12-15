-- Cover the daily candle columns used by the accumulation scanner.
CREATE INDEX CONCURRENTLY IF NOT EXISTS kr_accumulation_daily_cover_idx
  ON kr_instrument_universe_candles (market, code, candle_date DESC)
  INCLUDE (candle_time, fetched_at, open, high, low, close, volume)
  WHERE timeframe = 'D' AND close IS NOT NULL;

-- A failed concurrent build can leave an invalid index behind. Fail closed.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid = to_regclass('kr_accumulation_daily_cover_idx') AND indisvalid AND indisready) THEN
    RAISE EXCEPTION 'kr_accumulation_daily_cover_idx is invalid; inspect and remove the invalid index before retrying';
  END IF;
END $$;
