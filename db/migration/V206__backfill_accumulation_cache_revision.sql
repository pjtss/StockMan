CREATE PROCEDURE backfill_accumulation_cache_revision() LANGUAGE plpgsql AS $$
DECLARE item record; processed integer;
  last_region text := ''; last_market text := ''; last_code text := '';
BEGIN
  LOOP
    processed := 0;
    FOR item IN SELECT region,market,code FROM accumulation_daily_history_cache
      WHERE (region,market,code) > (last_region,last_market,last_code) AND cache_revision IS NULL
      ORDER BY region,market,code LIMIT 100 FOR UPDATE
    LOOP
      UPDATE accumulation_daily_history_cache SET cache_revision=cache_revision
        WHERE region=item.region AND market=item.market AND code=item.code;
      last_region := item.region; last_market := item.market; last_code := item.code;
      processed := processed + 1;
    END LOOP;
    COMMIT;
    EXIT WHEN processed=0;
  END LOOP;
END $$;
CALL backfill_accumulation_cache_revision();
DROP PROCEDURE backfill_accumulation_cache_revision();
