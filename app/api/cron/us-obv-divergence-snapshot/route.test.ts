import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  isAuthorized: vi.fn(),
  loadSettings: vi.fn(),
  loadLatestRun: vi.fn(),
  withAutomationRun: vi.fn(),
  refreshSnapshot: vi.fn(),
}));

vi.mock("@/lib/cron-auth", () => ({ isCronRequestAuthorized: state.isAuthorized }));
vi.mock("@/lib/feature-module-settings", () => ({ loadFeatureModuleSettings: state.loadSettings }));
vi.mock("@/lib/automation-run-repository", () => ({ loadLatestExecutedAutomationRun: state.loadLatestRun }));
vi.mock("@/lib/automation-run", () => ({ withAutomationRun: state.withAutomationRun }));
vi.mock("@/lib/us-obv-divergence-snapshot", () => ({ refreshUsObvDivergenceSnapshot: state.refreshSnapshot }));

import { POST } from "./route";

describe("US OBV divergence snapshot cron", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.isAuthorized.mockReturnValue(false);
    state.loadSettings.mockResolvedValue({ enabled: true, intervalSeconds: 1_800 });
    state.loadLatestRun.mockResolvedValue(null);
    state.withAutomationRun.mockImplementation(async (_moduleKey: string, run: () => Promise<unknown>) => run());
    state.refreshSnapshot.mockResolvedValue({ ok: true, updated: 1 });
  });

  it("rejects unauthenticated requests before starting automation", async () => {
    const response = await POST(new Request("http://localhost/api/cron/us-obv-divergence-snapshot", { method: "POST" }));
    expect(response.status).toBe(401);
    expect(state.loadSettings).not.toHaveBeenCalled();
    expect(state.loadLatestRun).not.toHaveBeenCalled();
    expect(state.withAutomationRun).not.toHaveBeenCalled();
    expect(state.refreshSnapshot).not.toHaveBeenCalled();
  });

  it("runs the snapshot for a request accepted by cron authentication", async () => {
    state.isAuthorized.mockReturnValue(true);
    const response = await POST(new Request("http://localhost/api/cron/us-obv-divergence-snapshot", {
      method: "POST",
      headers: { "x-cron-secret": "test-secret" },
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, updated: 1 });
    expect(state.withAutomationRun).toHaveBeenCalledOnce();
    expect(state.refreshSnapshot).toHaveBeenCalledOnce();
  });
});
