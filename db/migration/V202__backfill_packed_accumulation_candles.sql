-- Bound row locks and WAL per transaction during the wire-format backfill.
CREATE OR REPLACE PROCEDURE backfill_packed_accumulation_candles() LANGUAGE plpgsql AS $$
DECLARE processed integer; item record; last_region text := ''; last_market text := ''; last_code text := '';
BEGIN
  LOOP
    processed := 0;
    FOR item IN SELECT region,market,code FROM accumulation_daily_history_cache
      WHERE (region,market,code) > (last_region,last_market,last_code) AND candles IS NOT NULL AND packed_candles IS NULL
      ORDER BY region,market,code LIMIT 100 FOR UPDATE
    LOOP
      UPDATE accumulation_daily_history_cache SET packed_candles=pack_accumulation_candles(candles)
        WHERE region=item.region AND market=item.market AND code=item.code;
      last_region := item.region; last_market := item.market; last_code := item.code;
      processed := processed + 1;
    END LOOP;
    COMMIT;
    EXIT WHEN processed=0;
  END LOOP;
END $$;
CALL backfill_packed_accumulation_candles();
DROP PROCEDURE backfill_packed_accumulation_candles();
