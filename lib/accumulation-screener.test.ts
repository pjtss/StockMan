import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./accumulation-repository", () => ({ loadAccumulationInstruments: vi.fn(), getAccumulationSourceLoadTimings: vi.fn() }));
import { loadAccumulationInstruments } from "./accumulation-repository";
import { runAccumulationScreener } from "./accumulation-screener";
import { accumulationInstrument, accumulationAsOf } from "./accumulation-test-fixtures";
const load = vi.mocked(loadAccumulationInstruments);
beforeEach(() => { load.mockReset(); });
describe("accumulation shared orchestration", () => {
  it("passes one clock and normalized options through the complete pipeline", async () => {
    load.mockResolvedValue([accumulationInstrument()]);
    const report = await runAccumulationScreener("US", { asOf: accumulationAsOf, limit: NaN });
    expect(load).toHaveBeenCalledWith("US", accumulationAsOf);
    expect(report.count).toBe(1); expect(report.timings.totalMs).toBeGreaterThanOrEqual(0);
    expect(report.checkedAt).toBe(accumulationAsOf.toISOString());
  });
  it("coalesces concurrent scans with the same effective options", async () => {
    load.mockImplementation(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); return []; });
    const [first, second] = await Promise.all([runAccumulationScreener("US", { asOf: accumulationAsOf }), runAccumulationScreener("US", { asOf: accumulationAsOf })]);
    expect(first).toBe(second);
    expect(load).toHaveBeenCalledOnce();
  });
  it("keeps distinct explicit instants separate within the same minute", async () => {
    const instrument = accumulationInstrument();
    instrument.candles.at(-1)!.updatedAt = "2026-09-05T00:00:30.000Z";
    load.mockResolvedValue([instrument]);
    const earlier = new Date("2026-09-05T00:00:15.000Z");
    const later = new Date("2026-09-05T00:00:45.000Z");
    const [first, second] = await Promise.all([
      runAccumulationScreener("US", { asOf: earlier }),
      runAccumulationScreener("US", { asOf: later }),
    ]);
    expect(first.checkedAt).toBe(earlier.toISOString());
    expect(second.checkedAt).toBe(later.toISOString());
    expect(first.count).toBe(0);
    expect(second.count).toBe(1);
    expect(load).toHaveBeenCalledOnce();
  });
  it("shares the database load across different filters while evaluating each separately", async () => {
    load.mockImplementation(async () => { await new Promise(resolve => setTimeout(resolve, 10)); return [accumulationInstrument()]; });
    const [first, second] = await Promise.all([
      runAccumulationScreener("US", { asOf: accumulationAsOf, minRvol: 0 }),
      runAccumulationScreener("US", { asOf: accumulationAsOf, minRvol: 100 }),
    ]);
    expect(load).toHaveBeenCalledOnce();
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
