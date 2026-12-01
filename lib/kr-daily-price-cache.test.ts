import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { getDb } from "@/lib/db";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/db", () => ({
  getDb: vi.fn(),
  getPool: () => ({ query }),
}));

import { loadCachedKrDailyCandlesBulk, saveKrDailyCandles } from "./kr-daily-price-cache";
import { saveUsDailyCandles } from "./us-daily-price-cache";
import { upsertWeeklyFromDaily } from "./daily-to-weekly-upsert";

describe("KR bulk daily candle cache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.DAILY_CACHE_API_URL;
  });

  it("uses PostgreSQL column aliases and returns candle date with fetched timestamp", async () => {
    query.mockResolvedValueOnce({ rows: [{
      market: "KOSPI",
      code: "005930",
      candleDate: "20261111",
      open: "100",
      high: "110",
      low: "90",
      close: "105",
      volume: "1000",
      tradingValue: "105321",
      fetchedAt: "2026-11-11T07:00:00.000Z",
    }] });

    const result = await loadCachedKrDailyCandlesBulk([{ market: "KOSPI", code: "005930" }], 1, "D");
    expect(query.mock.calls[0][0]).toContain('c.candle_date AS "candleDate"');
    expect(query.mock.calls[0][0]).toContain('c.trading_value AS "tradingValue"');
    expect(query.mock.calls[0][0]).toContain('c.fetched_at AS "fetchedAt"');
    expect(result.get("KOSPI:005930")).toEqual([{
      date: "20261111",
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 1000,
      tradingValue: 105321,
      fetchedAt: "2026-11-11T07:00:00.000Z",
    }]);
  });
});

describe("KIS candle history persistence", () => {
  it.each(["KR", "US"] as const)("%s persists every valid D/W/M candle and verifies unchanged dates", async (market) => {
    const candles = Array.from({ length: 25 }, (_, index) => ({
      date: `202611${String(index + 1).padStart(2, "0")}`,
      open: 100, high: 110, low: 90, close: 105, volume: 1000,
    }));
    const oldest = candles[0];
    const onRowsWritten = vi.fn();
    const values = vi.fn().mockReturnThis();
    const onConflictDoUpdate = vi.fn().mockReturnThis();
    const where = vi.fn()
      .mockResolvedValueOnce([{ candleDate: oldest.date }])
      .mockResolvedValueOnce([{ candleDate: oldest.date }])
      .mockResolvedValueOnce([{ candleDate: oldest.date }])
      .mockResolvedValueOnce([]);
    const tx = {
      insert: () => ({ values, onConflictDoUpdate, returning: async () => candles.slice(1).map((candle) => ({ candleDate: candle.date })) }),
      select: () => ({ from: () => ({ where }) }),
      execute: vi.fn(),
    };
    vi.mocked(getDb).mockReturnValue({
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ code: "005930" }] }) }) }),
      transaction: async (run: (transaction: typeof tx) => unknown) => run(tx),
    } as unknown as ReturnType<typeof getDb>);

    const save = (timeframe: "D" | "W" | "M") => market === "KR"
      ? saveKrDailyCandles("KOSPI", "005930", candles, timeframe, { onRowsWritten })
      : saveUsDailyCandles("NAS", "AAPL", candles, timeframe, { onRowsWritten });
    for (const timeframe of ["D", "W", "M"] as const) {
      expect(await save(timeframe)).toBe(25);
      expect(onRowsWritten).toHaveBeenLastCalledWith(24);
      expect(values).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ candleDate: oldest.date, timeframe, source: "KIS" })]));
      expect(values.mock.lastCall?.[0]).toHaveLength(25);
      const condition = new PgDialect().sqlToQuery(onConflictDoUpdate.mock.lastCall?.[0].setWhere);
      expect(condition.sql).toContain("IS DISTINCT FROM ROW");
      expect(condition.params).toEqual([candles.at(-1)!.date]);
    }
    await expect(save("W")).rejects.toThrow("UPSERT verification mismatch");
    expect(onRowsWritten).toHaveBeenCalledTimes(3);
  });

  it("preserves KIS weekly rows during projection and cleanup", async () => {
    const execute = vi.fn()
      .mockResolvedValueOnce({ rows: [{ total: 1, ready: 1 }] })
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rows: [{ count: 1 }] });
    vi.mocked(getDb).mockReturnValue({ execute } as unknown as ReturnType<typeof getDb>);
    await upsertWeeklyFromDaily("KR");
    const statements = execute.mock.calls.map(([statement]) => new PgDialect().sqlToQuery(statement).sql);
    expect(statements[0]).toContain("kr_latest_daily_candles");
    expect(statements[1]).toContain("original.source = 'KIS'");
    expect(statements[1]).toContain("WHERE kr_instrument_universe_candles.source = 'LOCAL_DERIVED'");
    expect(statements[2]).toContain("c.source = 'LOCAL_DERIVED'");
  });
});
