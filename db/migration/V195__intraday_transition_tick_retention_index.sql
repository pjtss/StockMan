-- Support foreign-key checks and bounded deletion of expired detection ticks.
CREATE INDEX CONCURRENTLY IF NOT EXISTS intraday_detection_transitions_tick_idx
  ON intraday_detection_transitions (tick_id) WHERE tick_id IS NOT NULL;
