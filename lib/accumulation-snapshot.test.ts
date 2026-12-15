import { gzipSync } from "node:zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ query: vi.fn(), lockQuery: vi.fn(), release: vi.fn(), load: vi.fn() }));
vi.mock("./db", () => ({ getPool: () => ({ query: mocks.query, connect: async () => ({ query: mocks.lockQuery, release: mocks.release }) }) }));
vi.mock("./accumulation-repository", () => ({ loadAccumulationInstruments: mocks.load }));
import { accumulationInstrument, accumulationAsOf } from "./accumulation-test-fixtures";
import { cacheDateCutoff } from "./accumulation-session";

beforeEach(() => { vi.resetAllMocks(); vi.resetModules(); });
describe("accumulation snapshots", () => {
  it("publishes a complete paged generation and releases the advisory lock", async () => {
    const { refreshAccumulationSnapshot } = await import("./accumulation-snapshot");
    mocks.lockQuery.mockResolvedValueOnce({ rows: [{ locked: true }] }).mockResolvedValue({ rows: [] });
    mocks.load.mockResolvedValue([accumulationInstrument()]);
    await expect(refreshAccumulationSnapshot("US", accumulationAsOf)).resolves.toEqual({ skipped: false, count: 1 });
    expect(mocks.load).toHaveBeenCalledWith("US", accumulationAsOf, { market: "", code: "", size: 50 });
    expect(mocks.lockQuery.mock.calls.map(([sql]) => sql)).toEqual([
      expect.stringContaining("pg_try_advisory_lock"), expect.stringContaining("INSERT INTO accumulation_snapshots"), expect.stringContaining("pg_advisory_unlock"),
    ]);
    expect(mocks.release).toHaveBeenCalledWith(false);
  });
  it("never publishes a partial generation after a failed load", async () => {
    const { refreshAccumulationSnapshot } = await import("./accumulation-snapshot");
    mocks.lockQuery.mockResolvedValueOnce({ rows: [{ locked: true }] }).mockResolvedValue({ rows: [] });
    mocks.load.mockRejectedValue(new Error("timeout"));
    await expect(refreshAccumulationSnapshot("KR", accumulationAsOf)).rejects.toThrow("timeout");
    expect(mocks.lockQuery.mock.calls.some(([sql]) => String(sql).includes("INSERT"))).toBe(false);
    expect(mocks.release).toHaveBeenCalledOnce();
  });
  it("reuses a generation and rejects stale or wrong-cutoff snapshots", async () => {
    const { readAccumulationSnapshot } = await import("./accumulation-snapshot");
    const instrument = accumulationInstrument();
    const cutoff = cacheDateCutoff("US", accumulationAsOf);
    mocks.query.mockResolvedValueOnce({ rows: [{ version: 1, as_of: accumulationAsOf, cutoff }] })
      .mockResolvedValueOnce({ rows: [{ payload: gzipSync(JSON.stringify([instrument])) }] });
    const first = await readAccumulationSnapshot("US", accumulationAsOf);
    expect(first.instruments).toEqual([instrument]);
    expect(await readAccumulationSnapshot("US", accumulationAsOf)).toBe(first);
    mocks.query.mockResolvedValueOnce({ rows: [{ version: 1, as_of: accumulationAsOf, cutoff }] });
    await expect(readAccumulationSnapshot("US", new Date(accumulationAsOf.getTime() + 2 * 3600000))).rejects.toThrow("SNAPSHOT_STALE");
  });
});
