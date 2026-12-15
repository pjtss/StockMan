import { describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ authorized: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/cron-auth", () => ({ isCronRequestAuthorized: mocks.authorized }));
vi.mock("@/lib/accumulation-snapshot", () => ({ refreshAccumulationSnapshot: mocks.refresh }));
import { POST } from "./route";
describe("accumulation snapshot cron", () => {
  it("rejects unauthorized and invalid requests before refreshing", async () => {
    mocks.authorized.mockReturnValue(false);
    expect((await POST(new Request("http://localhost?region=US"))).status).toBe(401);
    mocks.authorized.mockReturnValue(true);
    expect((await POST(new Request("http://localhost?region=OTHER"))).status).toBe(400);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("refreshes the selected market", async () => {
    mocks.authorized.mockReturnValue(true); mocks.refresh.mockResolvedValue({ skipped: false, count: 2 });
    const response = await POST(new Request("http://localhost?region=US"));
    expect(response.status).toBe(200); expect(mocks.refresh).toHaveBeenCalledWith("US");
  });
});
