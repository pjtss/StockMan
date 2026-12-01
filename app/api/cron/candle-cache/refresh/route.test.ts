import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  background: undefined as undefined | (() => Promise<void>),
  authorized: true,
  acquireLock: vi.fn(),
  release: vi.fn(),
  enabled: true,
  globalEnabled: true,
  runWithAutomation: vi.fn(),
  runKr: vi.fn(),
  runUs: vi.fn(),
  query: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: mocks.after };
});
vi.mock("@/lib/automation-lock", () => ({ acquireAutomationLock: mocks.acquireLock }));
vi.mock("@/lib/automation-run", () => ({ withAutomationRun: mocks.runWithAutomation }));
vi.mock("@/lib/cron-auth", () => ({ isCronRequestAuthorized: () => mocks.authorized }));
vi.mock("@/lib/feature-module-settings", () => ({ loadFeatureModuleSettings: async () => ({ enabled: mocks.enabled }) }));
vi.mock("@/lib/kr-daily-cache-job", () => ({ runKrDailyCacheNow: mocks.runKr }));
vi.mock("@/lib/db", () => ({ getPool: () => ({ query: mocks.query }) }));
vi.mock("@/lib/us-daily-global-gate", () => ({ isDailyCandleAutomationEnabled: async () => mocks.globalEnabled }));
vi.mock("@/lib/us-daily-price-cache-warm", () => ({ warmUsDailyPriceCache: mocks.runUs }));

import { GET, POST } from "@/app/api/cron/candle-cache/refresh/route";

const jsonRequest = (body: unknown) => new Request("https://example.test/api/cron/candle-cache/refresh", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("manual candle cache refresh route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorized = true;
    mocks.enabled = true;
    mocks.globalEnabled = true;
    mocks.after.mockImplementation((callback: () => Promise<void>) => { mocks.background = callback; });
    mocks.acquireLock.mockResolvedValue({ release: mocks.release });
    mocks.runWithAutomation.mockImplementation(async (_key: string, task: () => Promise<unknown>) => task());
    mocks.runKr.mockResolvedValue({ instrumentCount: 4, successCount: 4, failureCount: 0, savedCandleCount: 8 });
    mocks.runUs.mockResolvedValue({ instrumentCount: 4, successCount: 4, failureCount: 0, savedCandleCount: 8 });
  });

  it("requires cron authentication and validates the request before locking", async () => {
    mocks.authorized = false;
    expect((await POST(jsonRequest({ market: "US", timeframe: "D" }))).status).toBe(401);
    mocks.authorized = true;
    expect((await POST(jsonRequest({ market: "JP", timeframe: "D" }))).status).toBe(400);
    expect(mocks.acquireLock).not.toHaveBeenCalled();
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

  it("returns bounded run status metrics without exposing the stored summary", async () => {
    const requestId = "123e4567-e89b-12d3-a456-426614174000";
    mocks.query.mockResolvedValue({ rows: [{ id: "9", status: "PARTIAL", started_at: "2026-12-01T00:00:00.000Z", finished_at: null, summary: { instrumentCount: 4, failureCount: 1, failures: [{ code: "SECRET" }] } }] });
    const response = await GET(new Request(`https://example.test/api/cron/candle-cache/refresh?requestId=${requestId}`));
    const body = await response.json();
    expect(body).toMatchObject({ ok: false, requestId, runId: 9, status: "PARTIAL", metrics: { instrumentCount: 4, failureCount: 1 } });
    expect(JSON.stringify(body)).not.toContain("SECRET");
  });
});
