import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authorized: vi.fn(),
  settings: vi.fn(),
  withinSchedule: vi.fn(),
  running: vi.fn(),
  latest: vi.fn(),
  skipped: vi.fn(),
  exclusive: vi.fn(),
  scan: vi.fn(),
  send: vi.fn(),
  cache: vi.fn(),
}));

vi.mock("@/lib/cron-auth", () => ({ isCronRequestAuthorized: mocks.authorized }));
vi.mock("@/lib/feature-module-settings", () => ({ loadFeatureModuleSettings: mocks.settings }));
vi.mock("@/lib/schedule-time", () => ({ isWithinSchedule: mocks.withinSchedule }));
vi.mock("@/lib/automation-run", () => ({ withExclusiveAutomationRun: mocks.exclusive }));
vi.mock("@/lib/automation-run-repository", () => ({
  loadLatestExecutedAutomationRun: mocks.latest,
  loadRunningAutomationRun: mocks.running,
  recordSkippedAutomationRun: mocks.skipped,
}));
vi.mock("@/lib/us-minute-obv-adl", () => ({ scanUsMinuteObvAdl: mocks.scan }));
vi.mock("@/lib/discord-us-minute-obv-adl", () => ({ sendUsMinuteObvAdlSignals: mocks.send }));
vi.mock("@/lib/kis-cache", () => ({ readKisCache: mocks.cache }));

import { POST } from "./route";

describe("US minute OBV/ADL cron", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorized.mockReturnValue(false);
    mocks.settings.mockResolvedValue({ enabled: true, intervalSeconds: 60 });
    mocks.withinSchedule.mockReturnValue(true);
    mocks.running.mockResolvedValue(null);
    mocks.latest.mockResolvedValue(null);
    mocks.exclusive.mockImplementation(async (_key: string, operation: () => Promise<unknown>) => ({ acquired: true, result: await operation() }));
    mocks.cache.mockResolvedValue(null);
    mocks.scan.mockResolvedValue({ ok: true, qualified: [], instrumentCount: 0, successCount: 0, failureCount: 0 });
    mocks.send.mockResolvedValue({ ok: true, sent: false, reason: "no_new_candidates" });
  });

  it("rejects unauthenticated cron requests before reading settings or running work", async () => {
    const response = await POST(new Request("https://example.test/api/cron/us-minute-obv-adl", { method: "POST" }));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, error: "UNAUTHORIZED" });
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(mocks.scan).not.toHaveBeenCalled();
  });

  it("runs only after cron authorization and persists safe scan completion through the normal path", async () => {
    mocks.authorized.mockReturnValue(true);

    const response = await POST(new Request("https://example.test/api/cron/us-minute-obv-adl", {
      method: "POST",
      headers: { "x-cron-secret": "test-secret" },
    }));

    expect(response.status).toBe(200);
    expect(mocks.authorized).toHaveBeenCalledOnce();
    expect(mocks.running).toHaveBeenCalledWith("us-minute-obv-adl");
    expect(mocks.latest).toHaveBeenCalledWith("us-minute-obv-adl");
    expect(mocks.scan).toHaveBeenCalledOnce();
    expect(mocks.send).toHaveBeenCalledWith([]);
    expect(await response.json()).toMatchObject({ ok: true, instrumentCount: 0, newlyQualified: [] });
  });
});
