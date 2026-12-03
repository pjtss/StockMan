'use strict';

const { commonStockEligibilitySql } = require('./instrument-eligibility.cjs');

function buildUsScreenResultsQuery() {
  return `SELECT u.code,u.name,u.market,u.enabled,f.market_cap,x.timeframe,x.candle_date,x.close,x.high,x.low,x.volume
    FROM us_common_stock_universe u
    LEFT JOIN instrument_fundamental_snapshots f ON f.market=u.market AND f.code=u.code
    LEFT JOIN us_instrument_universe_candles x ON x.market=u.market AND x.code=u.code AND x.timeframe IN ('D','W') AND x.volume>100
    WHERE u.code=ANY($1) AND ${commonStockEligibilitySql("US", "u", { requireDailyActive: false })}
    ORDER BY u.code,x.candle_date`;
}

module.exports = { buildUsScreenResultsQuery };
