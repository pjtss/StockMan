import { describe, expect, it } from "vitest";
import { Client } from "pg";
import { latestDailyCandlesSql } from "./daily-candle-latest-sql";
import { validDailyCandleSql } from "./candle-sql-quality";

describe("latest daily candle SQL", () => {
  it("uses a bounded ordered lookup with the shared validity predicate", () => {
    const sql = latestDailyCandlesSql("us_instrument_universe_candles", "requested.code");
    expect(sql).toContain("c.market = u.market AND c.code = requested.code AND c.timeframe = $3");
    expect(sql).toContain(validDailyCandleSql("c"));
    expect(sql).toContain("ORDER BY c.candle_date DESC");
    expect(sql).toContain("LIMIT $4");
    expect(sql).not.toContain("ROW_NUMBER");
  });
});

const url = process.env.CANDLE_TEST_DATABASE_URL;
describe.skipIf(!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname))("PostgreSQL latest candle lookup", () => {
  it("matches the window query and visits fewer rows", async () => {
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      await client.query("BEGIN");
      await client.query(`CREATE TEMP TABLE us_instrument_universe_candles (
        market text, code text, timeframe text, candle_date text, open numeric, high numeric, low numeric,
        close numeric, volume numeric, trading_value double precision, fetched_at timestamptz,
        UNIQUE(market,code,timeframe,candle_date)) ON COMMIT DROP;
        CREATE INDEX ON us_instrument_universe_candles(market,code,timeframe,candle_date DESC);
        INSERT INTO us_instrument_universe_candles
        SELECT 'NAS','C'||i,'D',to_char(date '2000-01-01'+d,'YYYYMMDD'),10,12,9,11,100,NULL,now()
        FROM generate_series(1,10) i CROSS JOIN generate_series(1,5000) d;
        UPDATE us_instrument_universe_candles SET close=-1 WHERE candle_date > to_char(date '2000-01-01'+4990,'YYYYMMDD');
        ANALYZE us_instrument_universe_candles`);
      const prefix = "SELECT u.code, latest.* FROM (SELECT 'NAS'::text AS market, unnest($2::text[]) AS code) u CROSS JOIN LATERAL (";
      const suffix = ") latest WHERE u.market=$1 ORDER BY u.code,latest.candle_date DESC";
      const optimized = prefix + latestDailyCandlesSql("us_instrument_universe_candles", "u.code") + suffix;
      const baseline = prefix + `SELECT candle_date,open,high,low,close,volume,trading_value,fetched_at FROM (
        SELECT c.candle_date,c.open,c.high,c.low,c.close,c.volume,COALESCE(c.trading_value,c.close*c.volume) AS trading_value,c.fetched_at,
          ROW_NUMBER() OVER (PARTITION BY c.candle_date ORDER BY c.fetched_at DESC) AS rn
        FROM us_instrument_universe_candles c WHERE c.market=u.market AND c.code=u.code AND c.timeframe=$3
          AND ${validDailyCandleSql("c")}
        ) latest WHERE rn=1 ORDER BY candle_date DESC LIMIT $4` + suffix;
      const params = ["NAS", Array.from({ length: 10 }, (_, i) => "C" + (i + 1)), "D", 120];
      expect((await client.query(optimized, params)).rows).toEqual((await client.query(baseline, params)).rows);
      async function visited(statement: string) {
        const plan = (await client.query("EXPLAIN (ANALYZE, FORMAT JSON) " + statement, params)).rows[0]["QUERY PLAN"][0].Plan;
        function walk(node: any): number {
          const own = node["Relation Name"] === "us_instrument_universe_candles"
            ? (node["Actual Rows"] + (node["Rows Removed by Filter"] ?? 0)) * node["Actual Loops"] : 0;
          return own + (node.Plans ?? []).reduce((sum: number, child: any) => sum + walk(child), 0);
        }
        return walk(plan);
      }
      const before = await visited(baseline), after = await visited(optimized);
      expect(after).toBeLessThan(before / 5);
      process.stdout.write(`candle scan rows: ${before} -> ${after}\n`);
    } finally {
      await client.query("ROLLBACK");
      await client.end();
    }
  }, 60000);
});
