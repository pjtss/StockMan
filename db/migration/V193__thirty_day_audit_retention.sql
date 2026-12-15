-- Retain append-only protection for live audit rows. Only expired rows may be deleted.
CREATE OR REPLACE FUNCTION stockman_event_append_only_guard() RETURNS trigger AS $$
DECLARE
  recorded_at timestamptz;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_TABLE_NAME = 'stockman_event_history' THEN
      recorded_at := OLD.changed_at;
    ELSE
      recorded_at := OLD.created_at;
    END IF;
    IF recorded_at < NOW() - INTERVAL '30 days' THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'stockman event audit rows are immutable within retention';
END;
$$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS market_rss_seen_tickers (
  ticker TEXT PRIMARY KEY,
  first_seen_at TIMESTAMPTZ NOT NULL
);
-- This table previously existed only after the first DART automation call.
CREATE TABLE IF NOT EXISTS dart_automation_events (
  external_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  claimed_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO market_rss_seen_tickers(ticker, first_seen_at)
SELECT ticker, MIN(analyzed_at) FROM market_rss_llm_analyses
WHERE ticker IS NOT NULL GROUP BY ticker
ON CONFLICT (ticker) DO NOTHING;
