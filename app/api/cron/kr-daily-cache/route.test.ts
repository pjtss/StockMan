import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  globalEnabled: true,
  workerLockAvailable: true,
  settings: { enabled: true, startTime: "15:40", endTime: "16:50", activeDays: [1, 3, 4, 5], intervalSeconds: 3_600 },
  latest: null as null | { id: number | string; status: string; started_at: string },
  acquire: vi.fn(async (key: string) => key === "kr-daily-cache-worker" && !mocks.workerLockAvailable
    ? null
    : { release: vi.fn(async () => undefined) }),
  failOrphan: vi.fn(async () => true),
  skipped: vi.fn(async () => undefined),
  run: vi.fn(async () => ({ status: "COMPLETED", processedCount: 1, successCount: 1, failureCount: 0 })),
  automation: vi.fn(async (_key: string, task: () => Promise<unknown>) => task()),
  notifyIssue: vi.fn(async () => undefined),
}));

vi.mock("@/lib/automation-lock", () => ({ acquireAutomationLock: mocks.acquire }));
vi.mock("@/lib/feature-module-settings", () => ({ loadFeatureModuleSettings: async () => mocks.settings }));
vi.mock("@/lib/kr-daily-cache-job", () => ({ runKrDailyCacheNow: mocks.run }));
vi.mock("@/lib/automation-run", () => ({ withAutomationRun: mocks.automation }));
vi.mock("@/lib/automation-run-repository", () => ({
  failOrphanedAutomationRun: mocks.failOrphan,
  loadLatestExecutedAutomationRun: async () => mocks.latest,
  recordSkippedAutomationRun: mocks.skipped,
}));
vi.mock("@/lib/us-daily-global-gate", () => ({ isDailyCandleAutomationEnabled: async () => mocks.globalEnabled }));
vi.mock("@/lib/automation-completion-discord", () => ({ notifyDailyCacheRefreshIssue: mocks.notifyIssue }));

import { POST } from "./route";

function request() {
  return new Request("https://example.test/api/cron/kr-daily-cache", { method: "POST" });
}

describe("POST /api/cron/kr-daily-cache", () => {
  beforeEach(() => {
    mocks.globalEnabled = true;
    mocks.workerLockAvailable = true;
    mocks.settings = { enabled: true, startTime: "15:40", endTime: "16:50", activeDays: [1, 3, 4, 5], intervalSeconds: 3_600 };
    mocks.latest = null;
    mocks.acquire.mockClear();
    mocks.failOrphan.mockClear();
    mocks.skipped.mockClear();
    mocks.run.mockClear();
    mocks.automation.mockClear();
    mocks.notifyIssue.mockClear();
  });

  it("runs outside configured hours and active days, recovering a lockless RUNNING row", async () => {
    mocks.latest = { id: "42", status: "RUNNING", started_at: new Date(Date.now() - 5 * 60_000).toISOString() };

    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "COMPLETED", intervalSeconds: 3_600, recoveredOrphanRun: true });
    expect(mocks.acquire.mock.calls.map(([key]) => key)).toEqual(["public-daily-cache-refresh:kr-daily-cache", "kr-daily-cache-worker"]);
    expect(mocks.failOrphan).toHaveBeenCalledWith("42");
    expect(mocks.automation).toHaveBeenCalledOnce();
    expect(mocks.run).toHaveBeenCalledOnce();
    expect(mocks.skipped).not.toHaveBeenCalled();
  });

  it("does not start another worker while the worker advisory lock is held", async () => {
    mocks.workerLockAvailable = false;
    mocks.latest = { id: "42", status: "RUNNING", started_at: new Date(Date.now() - 5 * 60_000).toISOString() };

    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ skipped: true, reason: "already_running" });
    expect(mocks.failOrphan).not.toHaveBeenCalled();
    expect(mocks.run).not.toHaveBeenCalled();
  });

  it("preserves the interval gate for a recent completed run", async () => {
    mocks.latest = { id: 42, status: "SUCCESS", started_at: new Date().toISOString() };

    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ skipped: true, reason: "outside_interval" });
    expect(mocks.acquire).toHaveBeenCalledOnce();
    expect(mocks.run).not.toHaveBeenCalled();
  });
});
