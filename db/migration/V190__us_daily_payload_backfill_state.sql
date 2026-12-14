CREATE TABLE IF NOT EXISTS us_daily_payload_backfill_state (
  market TEXT NOT NULL,
  code TEXT NOT NULL,
  eligibility_fingerprint TEXT NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (market, code)
);

COMMENT ON TABLE us_daily_payload_backfill_state IS
  'Records successful US daily cache refresh attempts for legacy candles whose raw payload remains empty, preventing repeated full-history backfill scans.';
