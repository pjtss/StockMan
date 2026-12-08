import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  background: undefined as undefined | (() => Promise<void>),
  acquireLock: vi.fn(),
  release: vi.fn(),
  settings: vi.fn(),
  latestRun: vi.fn(),
  runWithAutomation: vi.fn(),
  runKr: vi.fn(),
  runUs: vi.fn(),
  enabled: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: mocks.after };
});
vi.mock("@/lib/automation-lock", () => ({ acquireAutomationLock: mocks.acquireLock }));
vi.mock("@/lib/automation-run", () => ({ withAutomationRun: mocks.runWithAutomation }));
vi.mock("@/lib/automation-run-repository", () => ({ loadLatestExecutedAutomationRun: mocks.latestRun }));
vi.mock("@/lib/feature-module-settings", () => ({ loadFeatureModuleSettings: mocks.settings }));
vi.mock("@/lib/kr-daily-cache-job", () => ({ runKrDailyCacheNow: mocks.runKr }));
vi.mock("@/lib/us-daily-global-gate", () => ({ isDailyCandleAutomationEnabled: mocks.enabled }));
vi.mock("@/lib/us-daily-price-cache-warm", () => ({ warmUsDailyPriceCache: mocks.runUs }));

import { handlePublicDailyCacheRefresh } from "./public-daily-cache-refresh";

describe("public full daily cache refresh progress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.after.mockImplementation((callback: () => Promise<void>) => { mocks.background = callback; });
    mocks.acquireLock.mockResolvedValue({ release: mocks.release });
    mocks.settings.mockResolvedValue({ enabled: true, intervalSeconds: 3_600 });
    mocks.latestRun.mockResolvedValue({ status: "FAILED", started_at: new Date(Date.now() - 7_200_000) });
    mocks.enabled.mockResolvedValue(true);
    mocks.runWithAutomation.mockImplementation(async (_key: string, task: (reportProgress: (progress: Record<string, unknown>) => void) => Promise<unknown>) => task(vi.fn()));
    mocks.runUs.mockResolvedValue({ instrumentCount: 10, successCount: 10, failureCount: 0, savedCandleCount: 100 });
  });

  it("connects the US worker stage heartbeat to the automation run", async () => {
    const response = await handlePublicDailyCacheRefresh("US");
    const accepted = await response.json();
    expect(response.status).toBe(202);
    expect(accepted).toMatchObject({ ok: true, accepted: true, status: "RUNNING", statusUrl: `/api/public/daily-cache/refresh/status?requestId=${accepted.requestId}` });
    expect(accepted.requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    await (mocks as unknown as { background: () => Promise<void> }).background();
    expect(mocks.runUs).toHaveBeenCalledWith(expect.objectContaining({ timeframes: ["D"], onProgress: expect.any(Function) }));
    expect(mocks.runWithAutomation).toHaveBeenCalledWith("us-daily-cache", expect.any(Function), expect.objectContaining({ jobType: `manual-candle-cache:${accepted.requestId}`, market: "US", timeframe: "D" }));
    expect(mocks.release).toHaveBeenCalledOnce();
  });
});
