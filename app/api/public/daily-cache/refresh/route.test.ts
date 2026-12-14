import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  background: undefined as undefined | (() => Promise<void>),
  acquireLock: vi.fn(),
  release: vi.fn(),
  enabled: true,
  globalEnabled: true,
  runWithAutomation: vi.fn(),
  runKr: vi.fn(),
  runUs: vi.fn(),
  query: vi.fn(),
  latestRun: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: mocks.after };
});
vi.mock("@/lib/automation-lock", () => ({ acquireAutomationLock: mocks.acquireLock }));
vi.mock("@/lib/automation-run", () => ({ withAutomationRun: mocks.runWithAutomation }));
vi.mock("@/lib/automation-run-repository", () => ({ loadLatestExecutedAutomationRun: mocks.latestRun }));
vi.mock("@/lib/feature-module-settings", () => ({ loadFeatureModuleSettings: async () => ({ enabled: mocks.enabled }) }));
vi.mock("@/lib/kr-daily-cache-job", () => ({ runKrDailyCacheNow: mocks.runKr }));
vi.mock("@/lib/db", () => ({ getPool: () => ({ query: mocks.query }) }));
vi.mock("@/lib/us-daily-global-gate", () => ({ isDailyCandleAutomationEnabled: async () => mocks.globalEnabled }));
vi.mock("@/lib/us-daily-price-cache-warm", () => ({ warmUsDailyPriceCache: mocks.runUs }));

import { POST } from "@/app/api/public/daily-cache/refresh/route";
import { GET } from "@/app/api/public/daily-cache/refresh/status/route";

const jsonRequest = (body: unknown) => new Request("https://example.test/api/public/daily-cache/refresh", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("manual candle cache refresh route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.enabled = true;
    mocks.globalEnabled = true;
    mocks.after.mockImplementation((callback: () => Promise<void>) => { mocks.background = callback; });
    mocks.acquireLock.mockResolvedValue({ release: mocks.release });
    mocks.runWithAutomation.mockImplementation(async (_key: string, task: () => Promise<unknown>) => task());
    mocks.runKr.mockResolvedValue({ instrumentCount: 4, successCount: 4, failureCount: 0, savedCandleCount: 8 });
    mocks.runUs.mockResolvedValue({ instrumentCount: 4, successCount: 4, failureCount: 0, savedCandleCount: 8 });
    mocks.latestRun.mockResolvedValue(null);
  });

  it("accepts a request without authentication and validates before locking", async () => {
    expect((await POST(jsonRequest({ market: "US", timeframe: "D" }))).status).toBe(202);
    vi.clearAllMocks();
    expect((await POST(jsonRequest({ market: "JP", timeframe: "D" }))).status).toBe(400);
    expect(mocks.acquireLock).not.toHaveBeenCalled();
  });

  it("enforces the public refresh cooldown and releases the shared lock", async () => {
    mocks.latestRun.mockResolvedValue({ status: "SUCCESS", started_at: new Date().toISOString() });
    const response = await POST(jsonRequest({ market: "US", timeframe: "D" }));
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ error: "DAILY_CACHE_REFRESH_COOLDOWN", intervalSeconds: 3_600 });
    expect(mocks.after).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledOnce();
  });

  it("queues only the requested market and timeframe and releases the shared lock", async () => {
    const response = await POST(jsonRequest({ market: "KR", timeframe: "M" }));
    const accepted = await response.json();
    expect(response.status).toBe(202);
    expect(accepted).toMatchObject({ ok: true, accepted: true, market: "KR", timeframe: "M" });
    await (mocks as unknown as { background: () => Promise<void> }).background();
    expect(mocks.acquireLock).toHaveBeenCalledWith("public-daily-cache-refresh:kr-daily-cache");
    expect(mocks.runWithAutomation).toHaveBeenCalledWith("kr-daily-cache", expect.any(Function), expect.objectContaining({ market: "KR", timeframe: "M", triggerType: "MANUAL" }));
    expect(mocks.runKr).toHaveBeenCalledWith({ timeframes: ["M"], force: true });
    expect(mocks.runUs).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledOnce();
  });

  it("connects US worker progress to the automation run", async () => {
    mocks.runWithAutomation.mockImplementation(async (_key: string, task: (reportProgress: (progress: Record<string, unknown>) => void) => Promise<unknown>) => task(vi.fn()));
    const response = await POST(jsonRequest({ market: "US", timeframe: "D" }));
    expect(response.status).toBe(202);
    await (mocks as unknown as { background: () => Promise<void> }).background();
    expect(mocks.runUs).toHaveBeenCalledWith(expect.objectContaining({ timeframes: ["D"], force: true, onProgress: expect.any(Function) }));
  });

  it("returns bounded performance and coverage metrics without exposing codes or the stored summary", async () => {
    const requestId = "123e4567-e89b-12d3-a456-426614174000";
    mocks.query.mockResolvedValue({ rows: [{ id: "9", status: "PARTIAL", started_at: "2026-12-01T00:00:00.000Z", finished_at: null, summary: {
      instrumentCount: 4, failureCount: 1, concurrency: 4, fetchDurationP50Ms: 125, dbWriteDurationP95Ms: 440,
      planningDurationMs: 12_000, scopeLoadDurationMs: 9_000, internalSql: "SECRET SQL",
      progress: { stage: "planning", planningPhase: "stale_scan", phaseElapsedMs: 120_000, processedCount: 0, totalCount: 4, inFlightCount: 0, heartbeatAt: "2026-12-01T00:00:00.000Z", lastCode: "SECRET" },
      dailyCoverage: { count: 3, sample: [
        { market: "NAS", eligibleCount: 4, cachedCount: 4, latestDateCount: 3, gapCount: 1, latestMarketDate: "20261201", latestFetchedAt: "2026-12-01T00:00:00.000Z", codes: ["SECRET"] },
        { market: "NYS", eligibleCount: 2, cachedCount: 2, latestDateCount: 2, gapCount: 0, latestMarketDate: "20261201" },
        { market: "INVALID", eligibleCount: 1 },
      ] },
      failures: [{ code: "SECRET" }],
    } }] });
    const response = await GET(new Request(`https://example.test/api/public/daily-cache/refresh/status?requestId=${requestId}`));
    const body = await response.json();
    expect(body).toMatchObject({ ok: false, requestId, runId: 9, status: "PARTIAL", metrics: {
      instrumentCount: 4, failureCount: 1, concurrency: 4, fetchDurationP50Ms: 125, dbWriteDurationP95Ms: 440,
      planningDurationMs: 12_000, scopeLoadDurationMs: 9_000,
      progress: { stage: "planning", planningPhase: "stale_scan", phaseElapsedMs: 120_000, processedCount: 0, totalCount: 4, inFlightCount: 0, heartbeatAt: "2026-12-01T00:00:00.000Z" },
      dailyCoverage: [
        { market: "NAS", eligibleCount: 4, cachedCount: 4, latestDateCount: 3, gapCount: 1, latestMarketDate: "20261201", latestFetchedAt: "2026-12-01T00:00:00.000Z" },
        { market: "NYS", eligibleCount: 2, cachedCount: 2, latestDateCount: 2, gapCount: 0, latestMarketDate: "20261201" },
      ],
    } });
    expect(JSON.stringify(body)).not.toContain("SECRET");
    expect(JSON.stringify(body)).not.toContain("internalSql");
  });
});
