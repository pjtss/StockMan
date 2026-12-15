import { afterEach, describe, expect, it, vi } from "vitest";
import { createAccumulationReportCache } from "./accumulation-report-cache";

afterEach(() => vi.useRealTimers());
describe("accumulation report cache", () => {
  it("expires entries without another request", async () => {
    vi.useFakeTimers();
    const cache = createAccumulationReportCache<number>({ ttlMs: 15000, maxEntries: 32, maxWeight: 10, weight: n => n });
    cache.set("a", 3);
    expect(cache.get("a")).toBe(3);
    await vi.advanceTimersByTimeAsync(15000);
    expect(cache.get("a")).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("bounds total weight and entries and rejects oversized reports", () => {
    vi.useFakeTimers();
    const cache = createAccumulationReportCache<number>({ ttlMs: 15000, maxEntries: 2, maxWeight: 10, weight: n => n });
    cache.set("a", 6); cache.set("b", 4); cache.set("c", 5);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBe(4); expect(cache.get("c")).toBe(5);
    cache.set("d", 11);
    expect(cache.get("d")).toBeUndefined();
    cache.set("b", 2);
    expect(cache.get("b")).toBe(2); expect(cache.get("c")).toBe(5);
    expect(vi.getTimerCount()).toBe(2);
  });
});
