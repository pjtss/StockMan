-- Commit bounded batches so backfill does not retain cache locks for the entire universe.
-- Dirty markers written by concurrent candle changes take precedence.
CREATE OR REPLACE PROCEDURE backfill_accumulation_daily_history() LANGUAGE plpgsql AS $$
DECLARE item record; last_market text; last_code text; processed integer;
BEGIN
  last_market := ''; last_code := '';
  LOOP
    processed := 0;
    FOR item IN SELECT u.market,u.code FROM kr_common_stock_universe u
      WHERE u.enabled=true AND u.daily_active=true AND u.instrument_type='COMMON_STOCK' AND COALESCE(u.is_etp,false)=false AND COALESCE(u.is_warrant,false)=false AND COALESCE(u.is_preferred,false)=false AND COALESCE(u.is_suspended,false)=false AND COALESCE(u.trading_halt_code,'') NOT IN ('Y','1') AND COALESCE(u.liquidation_code,'') NOT IN ('Y','1') AND COALESCE(u.managed_issue_code,'') NOT IN ('Y','1')
        AND (u.market,u.code) > (last_market,last_code)
      ORDER BY u.market,u.code LIMIT 100
    LOOP
      INSERT INTO accumulation_daily_history_cache(region,market,code,valid,latest_date,candles)
      SELECT 'KR',u.market,u.code,true,h.latest_date,h.candles
      FROM kr_common_stock_universe u
      CROSS JOIN LATERAL accumulation_daily_history('KR',u.market,u.code) h
      WHERE u.market=item.market AND u.code=item.code AND u.enabled=true AND u.daily_active=true AND u.instrument_type='COMMON_STOCK' AND COALESCE(u.is_etp,false)=false AND COALESCE(u.is_warrant,false)=false AND COALESCE(u.is_preferred,false)=false AND COALESCE(u.is_suspended,false)=false AND COALESCE(u.trading_halt_code,'') NOT IN ('Y','1') AND COALESCE(u.liquidation_code,'') NOT IN ('Y','1') AND COALESCE(u.managed_issue_code,'') NOT IN ('Y','1')
      ON CONFLICT(region,market,code) DO NOTHING;
      last_market := item.market; last_code := item.code; processed := processed + 1;
    END LOOP;
    COMMIT;
    EXIT WHEN processed=0;
  END LOOP;
  last_market := ''; last_code := '';
  LOOP
    processed := 0;
    FOR item IN SELECT u.market,u.code FROM us_common_stock_universe u
      WHERE u.enabled=true AND u.daily_active=true AND u.instrument_type='COMMON_STOCK' AND COALESCE(u.is_etf,false)=false AND COALESCE(u.is_warrant,false)=false AND COALESCE(u.is_derivative,false)=false AND COALESCE(u.is_dr,false)=false AND COALESCE(u.is_leveraged,false)=false AND COALESCE(u.is_inverse,false)=false
        AND (u.market,u.code) > (last_market,last_code)
      ORDER BY u.market,u.code LIMIT 100
    LOOP
      INSERT INTO accumulation_daily_history_cache(region,market,code,valid,latest_date,candles)
      SELECT 'US',u.market,u.code,true,h.latest_date,h.candles
      FROM us_common_stock_universe u
      CROSS JOIN LATERAL accumulation_daily_history('US',u.market,u.code) h
      WHERE u.market=item.market AND u.code=item.code AND u.enabled=true AND u.daily_active=true AND u.instrument_type='COMMON_STOCK' AND COALESCE(u.is_etf,false)=false AND COALESCE(u.is_warrant,false)=false AND COALESCE(u.is_derivative,false)=false AND COALESCE(u.is_dr,false)=false AND COALESCE(u.is_leveraged,false)=false AND COALESCE(u.is_inverse,false)=false
      ON CONFLICT(region,market,code) DO NOTHING;
      last_market := item.market; last_code := item.code; processed := processed + 1;
    END LOOP;
    COMMIT;
    EXIT WHEN processed=0;
  END LOOP;
END $$;
CALL backfill_accumulation_daily_history();
DROP PROCEDURE backfill_accumulation_daily_history();
