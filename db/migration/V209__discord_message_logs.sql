CREATE TABLE IF NOT EXISTS discord_message_logs (
  id BIGSERIAL PRIMARY KEY,
  channel_key TEXT NOT NULL,
  message_summary TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL,
  http_status INTEGER,
  discord_message_id TEXT,
  error_message TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT discord_message_logs_status_check CHECK (status IN ('SENDING', 'SENT', 'FAILED', 'UNCERTAIN'))
);

CREATE INDEX IF NOT EXISTS discord_message_logs_created_idx
  ON discord_message_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS discord_message_logs_channel_created_idx
  ON discord_message_logs (channel_key, created_at DESC);
