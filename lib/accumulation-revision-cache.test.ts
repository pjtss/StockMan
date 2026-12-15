import { afterEach, describe, expect, it, vi } from "vitest";
import { createAccumulationRevisionCache, type AccumulationRevisionPartitions } from "./accumulation-revision-cache";
import { accumulationCandles } from "./accumulation-test-fixtures";

afterEach(() => { vi.useRealTimers(); });
describe("accumulation revision cache", () => {
  it("bounds retained histories, separates cutoffs and expires without access", () => {
    vi.useFakeTimers();
    const cache = createAccumulationRevisionCache(1000, 100);
    const partitions = (): AccumulationRevisionPartitions => [new Map([["NAS:A", { revision: "r", candles: accumulationCandles(60) }]])];
    cache.set("US", "20261215", partitions());
    expect(cache.get("US", "20261214")).toBeUndefined();
    expect(cache.get("US", "20261215")).toBeDefined();
    cache.set("KR", "20261215", partitions());
    expect(cache.get("US", "20261215")).toBeUndefined();
    vi.advanceTimersByTime(1001);
    expect(cache.get("KR", "20261215")).toBeUndefined();
  });
  it("does not retain an oversized history", () => {
    const cache = createAccumulationRevisionCache(1000, 1);
    cache.set("US", "20261215", [new Map([["NAS:A", { revision: "r", candles: accumulationCandles(2) }]])]);
    expect(cache.get("US", "20261215")).toBeUndefined();
  });
});
