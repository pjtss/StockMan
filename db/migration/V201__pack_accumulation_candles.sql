-- Store timestamps as epoch milliseconds for the scanner wire format.
-- Keep original candles for older application releases and rollback.
ALTER TABLE accumulation_daily_history_cache ADD COLUMN packed_candles json;

CREATE FUNCTION pack_accumulation_candles(input json) RETURNS json
LANGUAGE plpgsql STABLE AS $$
DECLARE packed json;
BEGIN
  IF input IS NULL OR json_typeof(input) <> 'array' THEN RETURN input; END IF;
  SELECT json_build_object('v',1,'c',COALESCE(json_agg(json_build_array(
    b.value->0,
    CASE WHEN b.value->>1 IS NULL THEN NULL
      WHEN (b.value->>1)::timestamptz >= timestamptz '1900-01-01 00:00:00Z'
       AND (b.value->>1)::timestamptz < timestamptz '2100-01-01 00:00:00Z'
      THEN to_json(floor(extract(epoch FROM (b.value->>1)::timestamptz)*1000)::bigint)
      ELSE b.value->1 END,
    CASE WHEN b.value->>2 IS NULL THEN NULL
      WHEN (b.value->>2)::timestamptz >= timestamptz '1900-01-01 00:00:00Z'
       AND (b.value->>2)::timestamptz < timestamptz '2100-01-01 00:00:00Z'
      THEN to_json(floor(extract(epoch FROM (b.value->>2)::timestamptz)*1000)::bigint)
      ELSE b.value->2 END,
    b.value->3,b.value->4,b.value->5,b.value->6,b.value->7
  ) ORDER BY b.ordinality),'[]'::json))
  INTO packed FROM json_array_elements(input) WITH ORDINALITY AS b(value,ordinality);
  RETURN packed;
END $$;

CREATE FUNCTION pack_accumulation_cache_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.packed_candles := pack_accumulation_candles(NEW.candles);
  RETURN NEW;
END $$;
CREATE TRIGGER accumulation_cache_pack BEFORE INSERT OR UPDATE OF candles
  ON accumulation_daily_history_cache FOR EACH ROW EXECUTE FUNCTION pack_accumulation_cache_write();
