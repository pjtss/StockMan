CREATE INDEX CONCURRENTLY IF NOT EXISTS rss_llm_retention_idx ON market_rss_llm_analyses (analyzed_at);
CREATE INDEX CONCURRENTLY IF NOT EXISTS dart_automation_retention_idx ON dart_automation_events (updated_at);
CREATE INDEX CONCURRENTLY IF NOT EXISTS user_sessions_retention_idx ON user_sessions ((LEAST(expires_at, COALESCE(revoked_at, expires_at))));
CREATE INDEX CONCURRENTLY IF NOT EXISTS stockman_history_retention_idx ON stockman_event_history (changed_at);
CREATE INDEX CONCURRENTLY IF NOT EXISTS stockman_analyses_retention_idx ON stockman_event_analyses (created_at);
CREATE INDEX CONCURRENTLY IF NOT EXISTS stockman_metrics_retention_idx ON stockman_event_metrics (created_at);
CREATE INDEX CONCURRENTLY IF NOT EXISTS scanner_schedule_history_retention_idx ON scanner_schedule_history (updated_at);
CREATE INDEX CONCURRENTLY IF NOT EXISTS sec_automation_retention_idx ON sec_automation_events (updated_at);
