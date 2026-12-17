-- Match the compact/ISO date key used by the bounded US OBV snapshot lookup.
CREATE INDEX CONCURRENTLY IF NOT EXISTS us_obv_candles_date_lookup_idx
  ON us_instrument_universe_candles (market, code, timeframe, (replace(candle_date, '-', '')) DESC, fetched_at DESC)
  WHERE timeframe = 'D' AND candle_date ~ '^(\\d{8}|\\d{4}-\\d{2}-\\d{2})$';
