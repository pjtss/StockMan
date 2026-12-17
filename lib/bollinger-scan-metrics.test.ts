import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadFeatureModuleSettings: vi.fn(),
  loadStoredKrInstrumentScopes: vi.fn(),
  loadKrMarketCapSnapshots: vi.fn(),
  loadCachedKrDailyCandlesBulk: vi.fn(),
}));

vi.mock("@/lib/feature-module-settings", () => ({ loadFeatureModuleSettings: mocks.loadFeatureModuleSettings }));
vi.mock("@/lib/kr-instruments", () => ({ loadStoredKrInstrumentScopes: mocks.loadStoredKrInstrumentScopes }));
vi.mock("@/lib/kr-market-cap", () => ({
  KR_MARKET_CAP_MAX_AGE_HOURS: 24,
  loadKrMarketCapSnapshots: mocks.loadKrMarketCapSnapshots,
  meetsKrMarketCapFloorKrw: (value: number | null | undefined, floor = 30_000_000_000) => value != null && Number.isFinite(value) && value > floor,
}));
vi.mock("@/lib/kr-daily-price-cache", () => ({ loadCachedKrDailyCandlesBulk: mocks.loadCachedKrDailyCandlesBulk }));

import { scanStoredKrBollingerBands } from "@/lib/kr-bollinger-band";
import { scanStoredUsBollingerBands } from "@/lib/us-bollinger-band";
import { compactAutomationSummary } from "@/lib/automation-run";

const candles = Array.from({ length: 40 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10).replace(/-/g, "");
  const close = 40 + index + Math.sin(index);
  return { date, open: close, high: close + 1, low: close - 1, close, volume: 1000 + index, fetchedAt: "2026-12-17T00:00:00.000Z", raw: null };
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadFeatureModuleSettings.mockResolvedValue({ featureSettings: {} });
  mocks.loadStoredKrInstrumentScopes.mockResolvedValue({ scopes: [{ market: "KOSPI", code: "000001", name: "테스트" }], universe: { ok: true, source: "TEST" } });
  mocks.loadKrMarketCapSnapshots.mockResolvedValue(new Map([["KOSPI:000001", 31_000_000_000]]));
  mocks.loadCachedKrDailyCandlesBulk.mockResolvedValue(new Map([["KOSPI:000001", candles]]));
});

describe("Bollinger scan workload metrics", () => {
  it("reports KR candle rows and scan/calculation durations", async () => {
    const result = await scanStoredKrBollingerBands({ sourceCheckedAt: "2026-12-17T00:00:00.000Z", policy: { period: 20, reboundAfterBreakout: false } });
    expect(result.scanMetrics.candleRowCount).toBe(40);
    expect(result.scanMetrics.calculationDurationMs).toBeGreaterThanOrEqual(0);
    expect(result.scanMetrics.totalDurationMs).toBeGreaterThanOrEqual(result.scanMetrics.calculationDurationMs);
    expect((compactAutomationSummary(result) as typeof result).scanMetrics).toEqual(result.scanMetrics);
  });

  it("reports US candle rows and scan/calculation durations", async () => {
    const context = {
      universe: { scopes: [{ market: "NAS", code: "METRIC", name: "Metrics" }], universe: { ok: true, source: "TEST" } },
      candles: new Map([["NAS:METRIC", candles]]), candleLimit: 40, timeframe: "D" as const,
      timings: { universeMs: 1, candlesMs: 2, totalMs: 3 },
    };
    const result = await scanStoredUsBollingerBands({ sourceCheckedAt: "2026-12-17T00:00:00.000Z", context, policy: { period: 20, reboundAfterBreakout: false } });
    expect(result.scanMetrics.candleRowCount).toBe(40);
    expect(result.scanMetrics.calculationDurationMs).toBeGreaterThanOrEqual(0);
    expect(result.scanMetrics.totalDurationMs).toBeGreaterThanOrEqual(result.scanMetrics.calculationDurationMs);
    expect((compactAutomationSummary(result) as typeof result).scanMetrics).toEqual(result.scanMetrics);
  });
});
