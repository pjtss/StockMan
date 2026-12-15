CREATE TABLE IF NOT EXISTS accumulation_snapshots (
  region text PRIMARY KEY CHECK (region IN ('KR', 'US')),
  version integer NOT NULL,
  as_of timestamptz NOT NULL,
  cutoff text NOT NULL,
  payload bytea NOT NULL,
  instrument_count integer NOT NULL CHECK (instrument_count > 0)
);
