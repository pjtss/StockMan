-- Keep the previous JSON shape and original candles available for rollback.
CREATE PROCEDURE backfill_compact_accumulation_json() LANGUAGE plpgsql AS $$
DECLARE item record; compact json; processed integer;
  last_region text := ''; last_market text := ''; last_code text := '';
BEGIN
  LOOP
    processed := 0;
    FOR item IN SELECT region,market,code,packed_candles FROM accumulation_daily_history_cache
      WHERE (region,market,code) > (last_region,last_market,last_code) AND packed_candles IS NOT NULL
      ORDER BY region,market,code LIMIT 100 FOR UPDATE
    LOOP
      compact := compact_accumulation_json(item.packed_candles);
      IF compact::text IS DISTINCT FROM item.packed_candles::text THEN
        UPDATE accumulation_daily_history_cache SET packed_candles=compact
          WHERE region=item.region AND market=item.market AND code=item.code;
      END IF;
      last_region := item.region; last_market := item.market; last_code := item.code;
      processed := processed + 1;
    END LOOP;
    COMMIT;
    EXIT WHEN processed=0;
  END LOOP;
END $$;
CALL backfill_compact_accumulation_json();
DROP PROCEDURE backfill_compact_accumulation_json();
