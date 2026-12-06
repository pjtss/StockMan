import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { refreshRecentDailyCandleCache } from "./recent-daily-candle-cache";

describe("recent daily candle cache maintenance", () => {
  it("backfills 22 validated daily candles into both market caches", () => {
    const migration = readFileSync("db/migration/V187__extend_recent_daily_candles_for_rvol.sql", "utf8");
    for (const [source, cache] of [
      ["us_instrument_universe_candles", "us_recent_daily_candles"],
      ["kr_instrument_universe_candles", "kr_recent_daily_candles"],
    ]) {
      expect(migration).toContain(`FROM ${source} c`);
      expect(migration).toContain(`INSERT INTO ${cache}`);
      expect(migration).toContain("WHERE row_number <= 22");
      expect(migration).toContain("ON CONFLICT (market, code, candle_date) DO UPDATE");
    }
  });

  it.each([
    ["KR", "KOSDAQ", "kr_instrument_universe_candles", "kr_recent_daily_candles"],
    ["US", "NYSE", "us_instrument_universe_candles", "us_recent_daily_candles"],
  ] as const)("uses the fixed source and bounded cache tables for %s", async (region, market, source, cache) => {
    const execute = vi.fn(async () => undefined);

    await refreshRecentDailyCandleCache(execute, region, market, "TEST1");

    expect(execute).toHaveBeenCalledTimes(1);
    const statement = execute.mock.calls[0]?.[0];
    expect(statement).toBeDefined();
    const query = new PgDialect().sqlToQuery(statement!);
    expect(query.sql).toContain(`FROM ${source} c`);
    expect(query.sql).toContain(`INSERT INTO ${cache}`);
    expect(query.sql).toContain(`DELETE FROM ${cache} cached`);
    expect(query.sql).toContain("INSERT INTO public_daily_export_candle_summaries");
    expect(query.sql).toContain("DELETE FROM public_daily_export_candle_summaries summary");
    expect(query.sql).toContain("compact_candles");
    expect(query.sql).toContain("compact_candle_columns");
    expect(query.sql).toContain("json_build_array(COALESCE(json_agg(recent.candle_date ORDER BY recent.candle_date ASC)");
    expect(query.sql).toContain("full_candles");
    expect(query.sql).toContain("json_agg(json_build_array(");
    expect(query.sql).toContain("json_agg(json_build_object(");
    expect(query.sql).toContain("c.timeframe = 'D'");
    expect(query.sql).toContain("c.candle_date ~ '^[0-9]{8}$'");
    expect(query.sql).toContain("c.volume >= 0");
    expect(query.sql).toContain("c.high >= GREATEST(c.open, c.low, c.close)");
    expect(query.sql).toContain("LIMIT 22");
    expect(query.sql).toContain("summary_recent AS MATERIALIZED");
    expect(query.sql).toContain("SELECT * FROM recent ORDER BY candle_date DESC LIMIT 20");
    expect(query.sql).toContain("FROM summary_recent recent");
    expect(query.sql).toContain("ON CONFLICT (market, code, candle_date) DO UPDATE");
    expect(query.params).toEqual([market, "TEST1", market, "TEST1", market, "TEST1"]);
    expect(query.sql).not.toContain("TEST1");
    if (region === "KR") {
      expect(query.sql).toContain("recent.trading_value > '-Infinity'");
      expect(query.sql).not.toContain("recent.trading_value > '-Infinity'::numeric");
    } else {
      expect(query.sql).toContain("recent.trading_value > '-Infinity'::numeric");
    }
  });
});
