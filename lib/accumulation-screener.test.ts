import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./accumulation-snapshot", () => ({ readAccumulationSnapshot: vi.fn(), filterActiveSnapshotInstruments: async (_region: string, rows: unknown[]) => rows }));
import { readAccumulationSnapshot } from "./accumulation-snapshot";
import { runAccumulationScreener } from "./accumulation-screener";
import { accumulationInstrument, accumulationAsOf } from "./accumulation-test-fixtures";
const read = vi.mocked(readAccumulationSnapshot);
const load = vi.fn<() => Promise<ReturnType<typeof accumulationInstrument>[]>>();
beforeEach(() => {
  load.mockReset(); read.mockReset();
  read.mockImplementation(async () => ({ generatedAt: accumulationAsOf.toISOString(), cutoff: "20261215", instruments: await load() }));
});
describe("accumulation shared orchestration", () => {
  it("passes one clock and normalized options through the complete pipeline", async () => {
    load.mockResolvedValue([accumulationInstrument()]);
    const report = await runAccumulationScreener("US", { asOf: accumulationAsOf, limit: NaN });
    expect(read).toHaveBeenCalledWith("US", accumulationAsOf);
    expect(report.count).toBe(1); expect(report.timings.totalMs).toBeGreaterThanOrEqual(0);
    expect(report.checkedAt).toBe(accumulationAsOf.toISOString());
  });
  it("coalesces concurrent scans with the same effective options", async () => {
    load.mockImplementation(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); return []; });
    const [first, second] = await Promise.all([runAccumulationScreener("US", { asOf: accumulationAsOf }), runAccumulationScreener("US", { asOf: accumulationAsOf })]);
    expect(first).toBe(second);
    expect(read).toHaveBeenCalledOnce();
  });
  it("evaluates different filters independently against the snapshot", async () => {
    load.mockImplementation(async () => { await new Promise(resolve => setTimeout(resolve, 10)); return [accumulationInstrument()]; });
    const [first, second] = await Promise.all([
      runAccumulationScreener("US", { asOf: accumulationAsOf, minRvol: 0 }),
      runAccumulationScreener("US", { asOf: accumulationAsOf, minRvol: 100 }),
    ]);
    expect(read).toHaveBeenCalledTimes(2);
    expect(first.policy.minRvol).toBe(0);
    expect(second.policy.minRvol).toBe(100);
  });
  it("clears a failed shared load so the next request can retry", async () => {
    load.mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce([]);
    await expect(runAccumulationScreener("US", { asOf: accumulationAsOf })).rejects.toThrow("unavailable");
    await expect(runAccumulationScreener("US", { asOf: accumulationAsOf })).resolves.toMatchObject({ ok: true });
    expect(load).toHaveBeenCalledTimes(2);
  });
});
