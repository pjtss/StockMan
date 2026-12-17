import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  scopes: vi.fn(),
  execute: vi.fn(),
  refresh: vi.fn(),
  dailyActivity: vi.fn().mockResolvedValue({ status: "COMPLETED", updatedRows: {} }),
}));
vi.mock("@/lib/kr-instruments", () => ({ loadStoredKrInstrumentScopes: mocks.scopes }));
vi.mock("@/lib/db", () => ({ getDb: () => ({ execute: mocks.execute }) }));
vi.mock("@/lib/kr-daily-price-cache", () => ({ refreshKrDailyCandles: mocks.refresh }));
vi.mock("@/lib/candle-cache-failure-history", () => ({ recordCandleCacheFailure: vi.fn() }));
vi.mock("@/lib/candle-cache-retry", () => ({
  listDueCandleCacheRetryTimeframes: async () => [],
  loadDueCandleCacheRetries: async () => [],
  markCandleCacheRetrySuccess: vi.fn(),
}));
vi.mock("@/lib/daily-cache-followup", () => ({
  refreshDailyBollingerCaches: vi.fn(),
  refreshDailyGoldenCrossCache: vi.fn(),
}));
vi.mock("@/lib/daily-to-weekly-upsert", () => ({ upsertWeeklyFromDaily: vi.fn() }));
vi.mock("@/lib/daily-activity-status", () => ({ syncDailyActivityStatusBestEffort: mocks.dailyActivity }));
vi.mock("@/lib/automation-lock", () => ({ withAutomationLock: async (_key: string, run: () => unknown) => run() }));

import { runKrDailyCacheNow } from "./kr-daily-cache-job";

it("prioritizes missing daily candles while bounding weekly and monthly refreshes", async () => {
  const scopes = Array.from({ length: 101 }, (_, index) => ({
    market: "KOSPI", code: String(index).padStart(6, "0"),
  }));
  const gap = scopes.at(-1)!;
  mocks.scopes.mockResolvedValue({ scopes });
  mocks.execute.mockResolvedValueOnce({ rows: scopes.map((item) => ({ ...item, daily_gap: item === gap })) })
    .mockResolvedValueOnce({ rows: scopes })
    .mockResolvedValueOnce({ rows: scopes })
    .mockResolvedValueOnce({ rows: [] });
  mocks.refresh.mockResolvedValue({ diagnostics: { savedCandleCount: 25 } });

  const result = await runKrDailyCacheNow();
  expect(result.status).toBe("COMPLETED");
  expect(result.dueTimeframes).toEqual(["D", "W", "M"]);
  expect(mocks.refresh.mock.calls[0].slice(0, 2)).toEqual([gap.code, "D"]);
  for (const [timeframe, count] of [["D", 101], ["W", 100], ["M", 100]] as const) {
    expect(mocks.refresh.mock.calls.filter(([, lane]) => lane === timeframe)).toHaveLength(count);
  }
});

it("keeps a successful candle refresh completed when daily-activity reconciliation fails", async () => {
  mocks.scopes.mockResolvedValue({ scopes: [{ market: "KOSPI", code: "005930" }] });
  mocks.execute.mockResolvedValue({ rows: [] });
  mocks.refresh.mockResolvedValue({ diagnostics: { savedCandleCount: 1 } });
  mocks.dailyActivity.mockResolvedValue({ status: "FAILED", errorCode: "42P01" });

  const result = await runKrDailyCacheNow({ timeframes: ["D"], force: true });

  expect(result.status).toBe("COMPLETED");
  expect(result.dailyActivityStatus).toEqual({ status: "FAILED", errorCode: "42P01" });
  expect(mocks.dailyActivity).toHaveBeenCalledWith("KR");
});
