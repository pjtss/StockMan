import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { buildMultiTimeframeBbReboundCandleQuery } from "./multi-timeframe-bb-rebound-query";

describe("multi-timeframe rebound candle query", () => {
  it.each(["KR", "US"] as const)("keeps full daily history and bounds %s weekly/monthly lanes", (market) => {
    const query = buildMultiTimeframeBbReboundCandleQuery(market);
    const dailyBranch = query.split("UNION ALL")[0];
    const boundedBranch = query.split("UNION ALL")[1];

    expect(query).toContain(`${market === "KR" ? "kr" : "us"}_instrument_universe_candles`);
    expect(dailyBranch).toContain("c.timeframe = 'D'");
    expect(dailyBranch).not.toMatch(/\bLIMIT\b/i);
    expect(boundedBranch).toContain("('W', 20)");
    expect(boundedBranch).toContain("('M', 20)");
    expect(boundedBranch).toContain("LIMIT lane.candle_limit");
    expect(boundedBranch).toContain("c.timeframe = lane.timeframe");
    expect(query).toContain("ORDER BY market, code, timeframe, date");
    expect(query).toContain("instrument_type = 'COMMON_STOCK'");
  });
});

it("executes bounded weekly/monthly lanes while retaining all eligible daily history", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE us_common_stock_universe (
        market text, code text, enabled boolean, daily_active boolean, instrument_type text,
        is_etf boolean, is_warrant boolean, is_derivative boolean, is_dr boolean,
        is_leveraged boolean, is_inverse boolean
      );
      CREATE TABLE us_instrument_universe_candles (
        market text, code text, timeframe text, candle_date text,
        open numeric, high numeric, low numeric, close numeric, volume numeric, fetched_at timestamptz
      );
      INSERT INTO us_common_stock_universe VALUES
        ('US','GOOD',true,true,'COMMON_STOCK',false,false,false,false,false,false),
        ('US','FUND',true,true,'ETF',true,false,false,false,false,false);
      INSERT INTO us_instrument_universe_candles
      SELECT 'US', code, timeframe, to_char(date '2026-01-01' + i, 'YYYYMMDD'),
        10, 12, 9, 11, 100, now()
      FROM (VALUES ('GOOD'),('FUND')) symbols(code)
      CROSS JOIN (VALUES ('D'),('W'),('M')) frames(timeframe)
      CROSS JOIN generate_series(0, 24) i;
    `);
    const rows = (await db.query(buildMultiTimeframeBbReboundCandleQuery("US"))).rows as {
      code: string; timeframe: string; date: string;
    }[];
    expect(rows.every(row => row.code === "GOOD")).toBe(true);
    expect(rows.filter(row => row.timeframe === "D")).toHaveLength(25);
    expect(rows.filter(row => row.timeframe === "W")).toHaveLength(20);
    expect(rows.filter(row => row.timeframe === "M")).toHaveLength(20);
    expect(rows.filter(row => row.timeframe === "W").map(row => row.date)).toEqual(
      Array.from({ length: 20 }, (_, index) => `202601${String(index + 6).padStart(2, "0")}`),
    );
  } finally { await db.close(); }
}, 30000);
