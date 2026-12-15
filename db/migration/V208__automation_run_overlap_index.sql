-- Bound historical overlap searches by completion time.
CREATE INDEX CONCURRENTLY IF NOT EXISTS automation_runs_module_overlap_idx
  ON automation_runs (module_key, (COALESCE(finished_at, 'infinity'::timestamptz)), started_at DESC, id DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS automation_runs_module_started_id_idx
  ON automation_runs (module_key, started_at DESC, id DESC);
