import { describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ loadIntradayMvpPolicy: vi.fn() }));
vi.mock("@/lib/intraday-mvp-policy", () => ({ loadIntradayMvpPolicy: mocks.loadIntradayMvpPolicy }));
import { GET } from "./route";
import { intradayMemoryState } from "@/lib/intraday-memory-state";

vi.mock("@/lib/scanner-hours", () => ({ isDomesticScannerOpen: async () => true, isUsScannerOpen: async () => true }));
vi.mock("@/lib/intraday-detection-worker", () => ({ getIntradayWorkerSnapshot: () => ({ status: "RUNNING" }) }));
vi.mock("@/lib/instrument-eligibility", () => ({ filterActiveUsCommonStockRows: async (rows: unknown[]) => rows }));

describe("intraday MVP result API", () => {
  it("returns only qualified TOP100 candidates with criteria metadata", async () => {
    mocks.loadIntradayMvpPolicy.mockResolvedValue({ windowMinutes: 1, thresholdPercent: 1, threshold: 0.01, requiredSamples: 1, windowMs: 60_000 });
    intradayMemoryState.upsertCandidate({ market: "NAS", code: "MVP", priority: 100, lastSeenAt: 1, lastCheckedAt: 0, nextCheckAt: 1, consecutiveFailures: 0, marketCap: 1_000, mvpTracking: true, focusTracking: true, mvpQualified: true });
    intradayMemoryState.rotateSnapshot([{ market: "NAS", code: "MVP", name: "MVP Corp", rank: 1 }]);
    intradayMemoryState.recordRollingTurnover("NAS", "MVP", "2026-09-13", 0, 10, 1_000, 60_000, 0.01);
    const response = await GET();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.criteria).toMatchObject({ windowMinutes: 1, requiredSamples: 1, minTurnoverToMarketCapRatio: 0.01, marketCapSource: "KIS_FIXED" });
    expect(body.status.reason).toBe("QUALIFIED");
    expect(body.items).toEqual([expect.objectContaining({ market: "NAS", code: "MVP", sampleCount: 1, rollingTurnoverRatio: 0.01 })]);
    expect(body.criteria).toMatchObject({ retainedTurnoverMinutes: 10, retentionSource: "PROCESS_MEMORY" });
    expect(body.usFocusItems).toEqual([expect.objectContaining({ market: "NAS", code: "MVP", name: "MVP Corp", currency: "USD", turnoverWindows: expect.arrayContaining([expect.objectContaining({ minutes: 1, complete: true, tradingValue: 10 }), expect.objectContaining({ minutes: 5, tradingValue: null, complete: false }), expect.objectContaining({ minutes: 10, tradingValue: null, complete: false })]) })]);
    intradayMemoryState.removeCandidate("NAS", "MVP");
  });

  it("does not expose a qualified candidate after it leaves the current TOP100 snapshot", async () => {
    intradayMemoryState.upsertCandidate({ market: "NAS", code: "STALE", priority: 100, lastSeenAt: 1, lastCheckedAt: 0, nextCheckAt: 1, consecutiveFailures: 0, marketCap: 1_000, mvpTracking: true, mvpQualified: true });
    intradayMemoryState.rotateSnapshot([{ market: "NAS", code: "OTHER" }]);
    const body = await (await GET()).json();
    expect(body.items).toEqual([]);
    expect(body.status.reason).toBe("NO_TOP100");
    intradayMemoryState.removeCandidate("NAS", "STALE");
  });
});
