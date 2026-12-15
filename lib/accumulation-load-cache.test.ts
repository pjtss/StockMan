import { afterEach, describe, expect, it, vi } from "vitest";
import { createAccumulationLoadCache } from "./accumulation-load-cache";
import type { loadAccumulationInstruments } from "./accumulation-repository";
import { accumulationInstrument } from "./accumulation-test-fixtures";

afterEach(() => { vi.useRealTimers(); });

describe("accumulation load cache", () => {
  it("shares completed loads until expiry and separates market and cutoff", async () => {
    vi.useFakeTimers();
    const rows = [accumulationInstrument()];
    const load = vi.fn<typeof loadAccumulationInstruments>().mockResolvedValue(rows);
    const cached = createAccumulationLoadCache(load, 15_000);
    const time = new Date("2026-09-06T00:00:00Z");
    expect(await cached("US", time)).toBe(rows);
    expect(await cached("US", time)).toBe(rows);
    await cached("KR", time);
    await cached("US", new Date("2026-09-08T00:00:00Z"));
    expect(load).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(15_001);
    await cached("US", time);
    expect(load).toHaveBeenCalledTimes(4);
  });

  it("coalesces concurrent scanner loads without mixing markets or cutoffs", async () => {
    let finish!: (rows: ReturnType<typeof accumulationInstrument>[]) => void;
    const pending = new Promise<ReturnType<typeof accumulationInstrument>[]>(resolve => { finish = resolve; });
    const load = vi.fn<typeof loadAccumulationInstruments>().mockReturnValue(pending);
    const cached = createAccumulationLoadCache(load, 15_000);
    const time = new Date("2026-09-06T00:00:00Z");
    const requests = Array.from({ length: 4 }, () => cached("KR", time));
    expect(load).toHaveBeenCalledTimes(1);
    expect(requests.every(request => request === requests[0])).toBe(true);
    const otherMarket = cached("US", time);
    const otherDate = cached("KR", new Date("2026-09-08T00:00:00Z"));
    expect(load).toHaveBeenCalledTimes(3);
    const rows = [accumulationInstrument()];
    finish(rows);
    expect(await Promise.all([...requests, otherMarket, otherDate])).toEqual(Array(6).fill(rows));
  });

  it("does not retain failures or empty results", async () => {
    const load = vi.fn<typeof loadAccumulationInstruments>()
      .mockRejectedValueOnce(new Error("unavailable")).mockResolvedValue([]);
    const cached = createAccumulationLoadCache(load, 15_000);
    const time = new Date("2026-09-06T00:00:00Z");
    await expect(cached("US", time)).rejects.toThrow("unavailable");
    await cached("US", time);
    await cached("US", time);
    expect(load).toHaveBeenCalledTimes(3);
  });
});
