import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { getDb } from "@/lib/db";

const { query, fetchKrDailyPrice, insertedValues } = vi.hoisted(() => ({ query: vi.fn(), fetchKrDailyPrice: vi.fn(), insertedValues: vi.fn() }));
vi.mock("@/lib/db", () => ({
  getDb: vi.fn(),
  getPool: () => ({ query }),
}));
vi.mock("@/lib/kis-kr-daily-price", () => ({ fetchKrDailyPrice }));

import { loadCachedKrDailyCandlesBulk, refreshKrDailyCandles, saveKrDailyCandles } from "./kr-daily-price-cache";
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
    const execute = vi.fn().mockResolvedValue({ rows: candles.slice(1).map((candle) => ({ candle_date: candle.date })) });
    const txSelect = vi.fn(() => ({ from: () => ({ where }) }));
    const tx = {
      insert: () => ({ values, onConflictDoUpdate, returning: async () => candles.slice(1).map((candle) => ({ candleDate: candle.date })) }),
      select: txSelect,
      execute,
    };
    vi.mocked(getDb).mockReturnValue({
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ code: "005930" }] }) }) }),
      transaction: async (run: (transaction: typeof tx) => unknown) => run(tx),
    } as unknown as ReturnType<typeof getDb>);

    const save = (timeframe: "D" | "W" | "M") => market === "KR"
      ? saveKrDailyCandles("KOSPI", "005930", candles, timeframe, { onRowsWritten })
      : saveUsDailyCandles("NAS", "AAPL", candles, timeframe, { onRowsWritten });
    for (const timeframe of ["D", "W", "M"] as const) {
      const executeStart = execute.mock.calls.length;
      expect(await save(timeframe)).toBe(25);
      expect(onRowsWritten).toHaveBeenLastCalledWith(24);
      if (market === "KR") {
        expect(values).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ candleDate: oldest.date, timeframe, source: "KIS" })]));
        expect(values.mock.lastCall?.[0]).toHaveLength(25);
        const condition = new PgDialect().sqlToQuery(onConflictDoUpdate.mock.lastCall?.[0].setWhere);
        expect(condition.sql).toContain("IS DISTINCT FROM ROW");
        expect(condition.params).toEqual([candles.at(-1)!.date]);
      }
      const timeframeStatements = execute.mock.calls.slice(executeStart).map(([statement]) => new PgDialect().sqlToQuery(statement).sql);
      if (market === "US") {
        expect(timeframeStatements[0]).toContain("jsonb_to_recordset");
        expect(timeframeStatements[0]).toContain("FROM us_common_stock_universe u");
        for (const flag of ["u.enabled = true", "u.instrument_type = 'COMMON_STOCK'", "u.is_etf = false", "u.is_warrant = false", "u.is_derivative = false", "u.is_dr = false", "u.is_leveraged = false", "u.is_inverse = false"]) {
          expect(timeframeStatements[0]).toContain(flag);
        }
        expect(timeframeStatements[0]).toContain("fetched_at = NOW()");
        expect(timeframeStatements[0]).toContain("IS DISTINCT FROM ROW");
      }
      if (timeframe === "D") {
        expect(timeframeStatements.some((statement) => statement.includes("recent_daily_candles"))).toBe(true);
        expect(timeframeStatements.some((statement) => statement.includes("public_daily_export_candle_summaries"))).toBe(true);
      } else {
        expect(timeframeStatements.some((statement) => statement.includes("recent_daily_candles"))).toBe(false);
      }
    }
    if (market === "KR") await expect(save("W")).rejects.toThrow("UPSERT verification mismatch");
    else expect(txSelect).not.toHaveBeenCalled();
    expect(onRowsWritten).toHaveBeenCalledTimes(3);
  });

  it("does not issue a verification SELECT for unchanged US candle rows", async () => {
    const candles = Array.from({ length: 25 }, (_, index) => ({
      date: `202611${String(index + 1).padStart(2, "0")}`,
      open: 100, high: 110, low: 90, close: 105, volume: 1000,
    }));
    const txSelect = vi.fn();
    const execute = vi.fn().mockResolvedValue({ rows: candles.slice(0, 2).map(({ date }) => ({ candle_date: date })) });
    const tx = { execute, select: txSelect };
    const select = vi.fn(() => ({ from: () => ({ where: () => ({ limit: async () => [{ code: "AAPL" }] }) }) }));
    vi.mocked(getDb).mockReturnValue({
      select,
      transaction: async (run: (transaction: typeof tx) => unknown) => run(tx),
    } as unknown as ReturnType<typeof getDb>);

    const saved = await saveUsDailyCandles("NAS", "AAPL", candles, "W");

    expect(saved).toBe(candles.length);
    expect(txSelect).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    const insertQuery = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
    expect(insertQuery.sql).toContain("FROM us_common_stock_universe u");
    expect(insertQuery.params).toContain("NAS");
    expect(insertQuery.params).toContain("AAPL");
  });

  it("fails closed when the official US common-stock master rejects the symbol", async () => {
    const candle = { date: "20261111", open: 100, high: 110, low: 90, close: 105, volume: 1000 };
    const execute = vi.fn().mockResolvedValue({ rows: [] });
    const select = vi.fn();
    const tx = { execute, select: vi.fn() };
    vi.mocked(getDb).mockReturnValue({
      select,
      transaction: async (run: (transaction: typeof tx) => unknown) => run(tx),
    } as unknown as ReturnType<typeof getDb>);

    expect(await saveUsDailyCandles("NAS", "AAPL", [candle], "D")).toBe(0);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(select).not.toHaveBeenCalled();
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

describe("KR KIS candle refresh windows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02T00:00:00.000Z"));
    const candles = Array.from({ length: 25 }, (_, index) => ({
      date: `202610${String(index + 1).padStart(2, "0")}`,
      open: 100, high: 110, low: 90, close: 105, volume: 1000,
    }));
    const values = vi.fn().mockImplementation(function (this: unknown, rows: unknown[]) {
      insertedValues(rows);
      return this;
    });
    const onConflictDoUpdate = vi.fn().mockReturnValue({
      returning: async () => candles.map((candle) => ({ candleDate: candle.date })),
    });
    const tx = {
      insert: () => ({ values, onConflictDoUpdate }),
      execute: vi.fn(),
    };
    vi.mocked(getDb).mockReturnValue({
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ code: "005930" }] }) }) }),
      transaction: async (run: (transaction: typeof tx) => unknown) => run(tx),
    } as unknown as ReturnType<typeof getDb>);
    fetchKrDailyPrice.mockResolvedValue({ ok: true, candles, diagnostics: {} });
  });

  afterEach(() => vi.useRealTimers());

  it.each([
    ["D", 35, 60],
    ["W", 20, 210],
    ["M", 20, 915],
  ] as const)("requests a bounded %s range and keeps every returned candle", async (timeframe, minimumHistory, windowDays) => {
    query.mockResolvedValueOnce({ rows: [{ candle_count: minimumHistory }] });
    const start = new Date("2026-12-02T00:00:00.000Z");
    start.setUTCDate(start.getUTCDate() - windowDays);

    const response = await refreshKrDailyCandles("005930", timeframe, "KOSPI");

    expect(fetchKrDailyPrice).toHaveBeenCalledWith({ code: "005930", timeframe, startDate: start.toISOString().slice(0, 10) });
    expect(response?.diagnostics.savedCandleCount).toBe(25);
    expect(insertedValues.mock.lastCall?.[0]).toHaveLength(25);
  });

  it("uses the bootstrap horizon below the minimum history and still persists the full response", async () => {
    query.mockResolvedValueOnce({ rows: [{ candle_count: 34 }] });

    const response = await refreshKrDailyCandles("005930", "D", "KOSPI");

    expect(fetchKrDailyPrice).toHaveBeenCalledWith({ code: "005930", timeframe: "D" });
    expect(response?.diagnostics.savedCandleCount).toBe(25);
    expect(insertedValues.mock.lastCall?.[0]).toHaveLength(25);
  });
});
