import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  recommend: vi.fn().mockResolvedValue({ ok: true, market: "KR", mode: "scalp", results: [] }),
  after: vi.fn(),
  readCache: vi.fn().mockResolvedValue(null),
  writeCache: vi.fn().mockResolvedValue(undefined),
  withAutomationLock: vi.fn(async (_key: string, task: () => Promise<unknown>) => task()),
}));

vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), after: mocks.after }));
vi.mock("@/lib/multi-timeframe-recommendations", () => ({ recommendMultiTimeframe: mocks.recommend }));
vi.mock("@/lib/kis-cache", () => ({ readKisCache: mocks.readCache, writeKisCache: mocks.writeCache }));
vi.mock("@/lib/automation-lock", () => ({ withAutomationLock: mocks.withAutomationLock }));

import { GET } from "./route";

describe("daytrade scan route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.after.mockReset();
    mocks.recommend.mockResolvedValue({ ok: true, market: "KR", mode: "scalp", results: [] });
    mocks.readCache.mockResolvedValue(null);
    mocks.writeCache.mockResolvedValue(undefined);
    mocks.withAutomationLock.mockImplementation(async (_key: string, task: () => Promise<unknown>) => task());
  });

  it("keeps a one-result scan synchronous and clamps its filters", async () => {
    const response = await GET(new Request("http://localhost/api/scan/daytrade?market=kr&limit=0"));
    expect(response.status).toBe(200);
    expect(mocks.recommend).toHaveBeenCalledWith("KR", "scalp", 1);
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("queues wider scans and returns a pollable 202 response", async () => {
    const callbacks: Array<() => Promise<void>> = [];
    mocks.after.mockImplementation((callback: () => Promise<void>) => callbacks.push(callback));
    const response = await GET(new Request("http://localhost/api/scan/daytrade?market=us&limit=999"));
    expect(response.status).toBe(202);
    expect(response.headers.get("retry-after")).toBe("10");
    expect(await response.json()).toMatchObject({ ok: false, status: "SCANNING", market: "US", requestedResultLimit: 100, retryAfterSeconds: 10, results: [] });
    expect(mocks.writeCache).toHaveBeenCalledWith(expect.stringMatching(/:job$/), expect.objectContaining({ status: "QUEUED" }));
    expect(callbacks).toHaveLength(1);
    expect(mocks.recommend).not.toHaveBeenCalled();

    await callbacks[0]();
    expect(mocks.withAutomationLock).toHaveBeenCalledWith("technical-entry-analysis:US:scalp:100", expect.any(Function));
    expect(mocks.recommend).toHaveBeenCalledWith("US", "scalp", 100);
    expect(mocks.writeCache).toHaveBeenCalledWith(expect.stringMatching(/:job$/), expect.objectContaining({ status: "COMPLETED" }));
  });

  it("returns a fresh scan cache without starting duplicate work", async () => {
    const cached = { ok: true, status: "COMPLETED", market: "KR", mode: "scalp", qualifiedCount: 1, results: [], responseMeta: { generatedAt: new Date().toISOString() } };
    mocks.readCache.mockResolvedValueOnce(cached);
    const response = await GET(new Request("http://localhost/api/scan/daytrade?market=kr&limit=30"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(cached);
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("returns the current job state while a recent scan is queued", async () => {
    const job = { scanId: "scan-1", status: "RUNNING", queuedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    mocks.readCache.mockResolvedValueOnce(null).mockResolvedValueOnce(job);
    const response = await GET(new Request("http://localhost/api/scan/daytrade?market=US&limit=30"));
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ status: "SCANNING", scanId: "scan-1" });
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("returns a JSON 503 on synchronous or background scan failure", async () => {
    mocks.recommend.mockRejectedValueOnce(new Error("db unavailable"));
    const syncResponse = await GET(new Request("http://localhost/api/scan/daytrade?market=US&limit=1"));
    expect(syncResponse.status).toBe(503);
    expect(await syncResponse.json()).toMatchObject({ ok: false, error: "DAYTRADE_SCAN_UNAVAILABLE" });

    const callbacks: Array<() => Promise<void>> = [];
    mocks.after.mockImplementation((callback: () => Promise<void>) => callbacks.push(callback));
    await GET(new Request("http://localhost/api/scan/daytrade?market=US&limit=30"));
    mocks.recommend.mockRejectedValueOnce(new Error("provider unavailable"));
    await callbacks[0]();
    expect(mocks.writeCache).toHaveBeenCalledWith(expect.stringMatching(/:job$/), expect.objectContaining({ status: "FAILED", errorCode: expect.any(String) }));
  });
});
