CREATE TABLE IF NOT EXISTS price_detection_rule_states (
  rule_id BIGINT PRIMARY KEY REFERENCES price_detection_rules(id) ON DELETE CASCADE,
  last_value NUMERIC(18, 6),
  is_matched BOOLEAN NOT NULL DEFAULT FALSE,
  last_observed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
