'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildUsScreenResultsQuery } = require('./export-us-screen-results-query.cjs');
const { commonStockEligibilitySql } = require('./instrument-eligibility.cjs');

test('US screen export query restricts explicit ticker input to official active common stocks', () => {
  const query = buildUsScreenResultsQuery();
  const policy = commonStockEligibilitySql('US', 'u', { requireDailyActive: false });
  assert.ok(query.includes(policy));
  assert.match(query, /u\.code=ANY\(\$1\)/);
  assert.match(query, /u\.enabled = true/);
  assert.match(query, /u\.instrument_type = 'COMMON_STOCK'/);
  assert.match(query, /COALESCE\(u\.is_etf, false\) = false/);
  assert.match(query, /COALESCE\(u\.is_derivative, false\) = false/);
  assert.doesNotMatch(query, /daily_active/);
});
