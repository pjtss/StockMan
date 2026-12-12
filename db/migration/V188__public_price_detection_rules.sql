CREATE TABLE IF NOT EXISTS price_detection_rules (
  id BIGSERIAL PRIMARY KEY,
  market TEXT NOT NULL CHECK (market IN ('KR', 'US')),
  exchange TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  rule_type TEXT NOT NULL CHECK (rule_type IN (
    'PRICE_ABOVE', 'PRICE_BELOW', 'CROSS_ABOVE', 'CROSS_BELOW',
    'CHANGE_RATE_ABOVE', 'CHANGE_RATE_BELOW'
  )),
  threshold NUMERIC(18, 6) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((market = 'KR' AND exchange IN ('KOSPI', 'KOSDAQ')) OR
         (market = 'US' AND exchange IN ('NAS', 'NYS', 'AMS'))),
  UNIQUE (market, exchange, code, rule_type, threshold)
);

CREATE INDEX IF NOT EXISTS price_detection_rules_updated_idx
  ON price_detection_rules(updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS price_detection_rules_scan_idx
  ON price_detection_rules(market, exchange, code)
  WHERE enabled = TRUE;
