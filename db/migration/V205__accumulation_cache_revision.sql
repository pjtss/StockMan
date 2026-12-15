-- A new revision is assigned on every cache mutation, including invalidation.
-- Older applications can continue reading the existing columns.
ALTER TABLE accumulation_daily_history_cache ADD COLUMN cache_revision uuid;
CREATE FUNCTION stamp_accumulation_cache_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.cache_revision := gen_random_uuid();
  RETURN NEW;
END $$;
CREATE TRIGGER accumulation_cache_revision
  BEFORE INSERT OR UPDATE ON accumulation_daily_history_cache
  FOR EACH ROW EXECUTE FUNCTION stamp_accumulation_cache_revision();
