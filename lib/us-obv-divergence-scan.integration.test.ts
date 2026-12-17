import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";

const url = process.env.CANDLE_TEST_DATABASE_URL;
describe.skipIf(!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname))("PostgreSQL US OBV candle date lookup", () => {
  const client = new Client({ connectionString: url });
  beforeAll(async () => client.connect());
  afterAll(async () => client.end());

  it("preserves compact/ISO date selection and uses the normalized date index", async () => {
    await client.query("BEGIN");
    try {
      await client.query(`CREATE TEMP TABLE us_instrument_universe_candles (
        market text, code text, timeframe text, candle_date text, fetched_at timestamptz,
        UNIQUE(market,code,timeframe,candle_date)) ON COMMIT DROP`);
      await client.query(`INSERT INTO us_instrument_universe_candles
        SELECT 'NAS', 'C'||symbol, 'D', to_char(date '2010-01-01'+day, 'YYYYMMDD'),
               timestamptz '2026-01-01 00:00:00+00'
        FROM generate_series(1,500) symbol CROSS JOIN generate_series(0,1999) day`);
      await client.query(`UPDATE us_instrument_universe_candles SET candle_date =
        to_char(to_date(candle_date,'YYYYMMDD'),'YYYY-MM-DD') WHERE candle_date LIKE '2026%'`);
      await client.query(`CREATE INDEX us_obv_candles_date_lookup_idx
        ON us_instrument_universe_candles (market, code, timeframe,
          (replace(candle_date, '-', '')) DESC, fetched_at DESC)
        WHERE timeframe = 'D' AND candle_date ~ '^(\\d{8}|\\d{4}-\\d{2}-\\d{2})$'`);
      await client.query("ANALYZE us_instrument_universe_candles");
      const indexed = await client.query(`SELECT candle_date FROM us_instrument_universe_candles c
        WHERE market='NAS' AND code='C1' AND timeframe='D'
          AND replace(c.candle_date, '-', '') <= to_char(date '2026-01-01','YYYYMMDD')
          AND c.candle_date ~ '^(\\d{8}|\\d{4}-\\d{2}-\\d{2})$'
        ORDER BY replace(c.candle_date, '-', '') DESC, c.fetched_at DESC LIMIT 160`);
      const baseline = await client.query(`SELECT candle_date FROM us_instrument_universe_candles c
        WHERE market='NAS' AND code='C1' AND timeframe='D'
          AND (CASE WHEN c.candle_date ~ '^\\d{8}$'
               THEN to_date(c.candle_date,'YYYYMMDD') ELSE c.candle_date::date END) <= date '2026-01-01'
        ORDER BY CASE WHEN c.candle_date ~ '^\\d{8}$'
               THEN to_date(c.candle_date,'YYYYMMDD') ELSE c.candle_date::date END DESC,
                 c.fetched_at DESC LIMIT 160`);
      expect(indexed.rows).toEqual(baseline.rows);
      const plan = await client.query(`EXPLAIN (FORMAT JSON) SELECT candle_date FROM us_instrument_universe_candles c
        WHERE market='NAS' AND code='C1' AND timeframe='D'
          AND replace(c.candle_date, '-', '') <= to_char(date '2026-01-01','YYYYMMDD')
          AND c.candle_date ~ '^(\\d{8}|\\d{4}-\\d{2}-\\d{2})$'
        ORDER BY replace(c.candle_date, '-', '') DESC, c.fetched_at DESC LIMIT 160`);
      expect(JSON.stringify(plan.rows[0]["QUERY PLAN"])).toContain("us_obv_candles_date_lookup_idx");
    } finally {
      await client.query("ROLLBACK");
    }
  }, 60000);
});
