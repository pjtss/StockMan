-- Derived daily history. A dirty entry always falls back to the source.
CREATE TABLE accumulation_daily_history_cache (
  region text NOT NULL CHECK (region IN ('KR','US')),
  market text NOT NULL, code text NOT NULL, valid boolean NOT NULL DEFAULT false,
  latest_date text, candles json,
  PRIMARY KEY (region,market,code)
);

-- Match the scanner's valid-candle predicate and tuple order.
CREATE FUNCTION accumulation_daily_history(p_region text,p_market text,p_code text)
RETURNS TABLE(latest_date text,candles json) LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF p_region='KR' THEN
    RETURN QUERY SELECT max(x.candle_date),
      json_agg(json_build_array(x.candle_date,x.candle_time,x.fetched_at,x.open,x.high,x.low,x.close,x.volume) ORDER BY x.candle_date)
    FROM (SELECT c.candle_date,c.candle_time,c.fetched_at,c.open,c.high,c.low,c.close,c.volume
      FROM kr_instrument_universe_candles c
      WHERE c.market=p_market AND c.code=p_code AND c.timeframe = 'D' AND c.close IS NOT NULL AND CASE WHEN c.candle_date ~ '^[0-9]{8}$' THEN
      substring(c.candle_date, 1, 4)::integer BETWEEN 1 AND 9999
      AND substring(c.candle_date, 5, 2)::integer BETWEEN 1 AND 12
      AND substring(c.candle_date, 7, 2)::integer BETWEEN 1 AND CASE substring(c.candle_date, 5, 2)::integer
        WHEN 2 THEN CASE WHEN substring(c.candle_date, 1, 4)::integer % 400 = 0 OR (substring(c.candle_date, 1, 4)::integer % 4 = 0 AND substring(c.candle_date, 1, 4)::integer % 100 <> 0) THEN 29 ELSE 28 END
        WHEN 4 THEN 30 WHEN 6 THEN 30 WHEN 9 THEN 30 WHEN 11 THEN 30
        ELSE 31 END
    ELSE false END
    AND c.open > 0 AND c.high > 0 AND c.low > 0 AND c.close > 0 AND c.volume >= 0
    AND c.open < 'Infinity'::numeric
    AND c.high < 'Infinity'::numeric
    AND c.low < 'Infinity'::numeric
    AND c.close < 'Infinity'::numeric
    AND c.volume < 'Infinity'::numeric
    AND c.high >= GREATEST(c.open, c.low, c.close)
    AND c.low <= LEAST(c.open, c.high, c.close)
      ORDER BY c.candle_date DESC LIMIT 120) x;
  ELSIF p_region='US' THEN
    RETURN QUERY SELECT max(x.candle_date),
      json_agg(json_build_array(x.candle_date,x.candle_time,x.fetched_at,x.open,x.high,x.low,x.close,x.volume) ORDER BY x.candle_date)
    FROM (SELECT c.candle_date,c.candle_time,c.fetched_at,c.open,c.high,c.low,c.close,c.volume
      FROM us_instrument_universe_candles c
      WHERE c.market=p_market AND c.code=p_code AND c.timeframe = 'D' AND c.close IS NOT NULL AND CASE WHEN c.candle_date ~ '^[0-9]{8}$' THEN
      substring(c.candle_date, 1, 4)::integer BETWEEN 1 AND 9999
      AND substring(c.candle_date, 5, 2)::integer BETWEEN 1 AND 12
      AND substring(c.candle_date, 7, 2)::integer BETWEEN 1 AND CASE substring(c.candle_date, 5, 2)::integer
        WHEN 2 THEN CASE WHEN substring(c.candle_date, 1, 4)::integer % 400 = 0 OR (substring(c.candle_date, 1, 4)::integer % 4 = 0 AND substring(c.candle_date, 1, 4)::integer % 100 <> 0) THEN 29 ELSE 28 END
        WHEN 4 THEN 30 WHEN 6 THEN 30 WHEN 9 THEN 30 WHEN 11 THEN 30
        ELSE 31 END
    ELSE false END
    AND c.open > 0 AND c.high > 0 AND c.low > 0 AND c.close > 0 AND c.volume >= 0
    AND c.open < 'Infinity'::numeric
    AND c.high < 'Infinity'::numeric
    AND c.low < 'Infinity'::numeric
    AND c.close < 'Infinity'::numeric
    AND c.volume < 'Infinity'::numeric
    AND c.high >= GREATEST(c.open, c.low, c.close)
    AND c.low <= LEAST(c.open, c.high, c.close)
      ORDER BY c.candle_date DESC LIMIT 120) x;
  ELSE
    RAISE EXCEPTION 'Invalid accumulation region';
  END IF;
END $$;

-- Statement-level transition tables avoid one trigger invocation per candle.
CREATE FUNCTION invalidate_accumulation_daily_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE keys_sql text; eligible_sql text; universe_name text;
BEGIN
  IF TG_OP='TRUNCATE' THEN
    UPDATE accumulation_daily_history_cache SET valid=false WHERE region=TG_ARGV[0] AND valid;
    RETURN NULL;
  END IF;
  IF TG_OP='INSERT' THEN
    keys_sql := 'SELECT DISTINCT market,code FROM new_rows WHERE timeframe=''D''';
  ELSIF TG_OP='DELETE' THEN
    keys_sql := 'SELECT DISTINCT market,code FROM old_rows WHERE timeframe=''D''';
  ELSE
    keys_sql := 'SELECT market,code FROM new_rows WHERE timeframe=''D'' UNION SELECT market,code FROM old_rows WHERE timeframe=''D''';
  END IF;
  IF TG_ARGV[0]='KR' THEN
    universe_name := 'kr_common_stock_universe';
    eligible_sql := 'u.enabled=true AND u.daily_active=true AND u.instrument_type=''COMMON_STOCK'' AND COALESCE(u.is_etp,false)=false AND COALESCE(u.is_warrant,false)=false AND COALESCE(u.is_preferred,false)=false AND COALESCE(u.is_suspended,false)=false AND COALESCE(u.trading_halt_code,'''') NOT IN (''Y'',''1'') AND COALESCE(u.liquidation_code,'''') NOT IN (''Y'',''1'') AND COALESCE(u.managed_issue_code,'''') NOT IN (''Y'',''1'')';
  ELSIF TG_ARGV[0]='US' THEN
    universe_name := 'us_common_stock_universe';
    eligible_sql := 'u.enabled=true AND u.daily_active=true AND u.instrument_type=''COMMON_STOCK'' AND COALESCE(u.is_etf,false)=false AND COALESCE(u.is_warrant,false)=false AND COALESCE(u.is_derivative,false)=false AND COALESCE(u.is_dr,false)=false AND COALESCE(u.is_leveraged,false)=false AND COALESCE(u.is_inverse,false)=false';
  ELSE
    RAISE EXCEPTION 'Invalid accumulation region';
  END IF;
  -- Invalidate existing entries even when a symbol has since been disabled.
  EXECUTE 'UPDATE accumulation_daily_history_cache h SET valid=false FROM (' || keys_sql ||
    ') k WHERE h.region=$1 AND h.market=k.market AND h.code=k.code AND h.valid' USING TG_ARGV[0];
  -- Dirty markers serialize cache rebuilds and backfill with concurrent writes.
  EXECUTE 'INSERT INTO accumulation_daily_history_cache(region,market,code,valid)
    SELECT $1,k.market,k.code,false FROM (' || keys_sql || ') k JOIN ' || universe_name ||
    ' u ON u.market=k.market AND u.code=k.code WHERE ' || eligible_sql ||
    ' ORDER BY k.market,k.code ON CONFLICT(region,market,code) DO UPDATE SET valid=false' USING TG_ARGV[0];
  RETURN NULL;
END $$;
CREATE TRIGGER kr_accum_history_insert AFTER INSERT ON kr_instrument_universe_candles REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION invalidate_accumulation_daily_history('KR');
CREATE TRIGGER kr_accum_history_update AFTER UPDATE ON kr_instrument_universe_candles REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION invalidate_accumulation_daily_history('KR');
CREATE TRIGGER kr_accum_history_delete AFTER DELETE ON kr_instrument_universe_candles REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION invalidate_accumulation_daily_history('KR');
CREATE TRIGGER kr_accum_history_truncate AFTER TRUNCATE ON kr_instrument_universe_candles FOR EACH STATEMENT EXECUTE FUNCTION invalidate_accumulation_daily_history('KR');
CREATE TRIGGER us_accum_history_insert AFTER INSERT ON us_instrument_universe_candles REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION invalidate_accumulation_daily_history('US');
CREATE TRIGGER us_accum_history_update AFTER UPDATE ON us_instrument_universe_candles REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION invalidate_accumulation_daily_history('US');
CREATE TRIGGER us_accum_history_delete AFTER DELETE ON us_instrument_universe_candles REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION invalidate_accumulation_daily_history('US');
CREATE TRIGGER us_accum_history_truncate AFTER TRUNCATE ON us_instrument_universe_candles FOR EACH STATEMENT EXECUTE FUNCTION invalidate_accumulation_daily_history('US');
