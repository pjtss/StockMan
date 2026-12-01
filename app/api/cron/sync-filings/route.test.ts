import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ runFilingSync: vi.fn() }));
vi.mock("@/lib/filing-sync", () => ({ runFilingSync: mocks.runFilingSync }));

import { POST } from "./route";

describe("POST /api/cron/sync-filings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.runFilingSync.mockResolvedValue({ success: true, dart: { skipped: true }, sec: { source: "SEC", items: [] } });
  });

  it("runs for an unauthenticated POST request", async () => {
    const response = await POST(new Request("http://localhost/api/cron/sync-filings", { method: "POST" }));
    expect(response.status).toBe(200);
    expect(mocks.runFilingSync).toHaveBeenCalledTimes(1);
  });
});
