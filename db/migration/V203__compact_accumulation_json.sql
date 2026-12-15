-- Preserve JSON string contents and number representations. Only whitespace
-- outside strings is removed from the existing packed cache.
CREATE FUNCTION compact_accumulation_json(input json) RETURNS json
LANGUAGE sql IMMUTABLE STRICT AS $function$
  SELECT regexp_replace(input::text,
    $pattern$("(?:[^"\\]|\\.)*")|[[:space:]]+$pattern$,
    $replacement$\1$replacement$, 'g')::json
$function$;

CREATE OR REPLACE FUNCTION pack_accumulation_cache_write() RETURNS trigger
LANGUAGE plpgsql AS $function$
BEGIN
  NEW.packed_candles := compact_accumulation_json(pack_accumulation_candles(NEW.candles));
  RETURN NEW;
END
$function$;
