import { describe, expect, it } from "vitest";
import { createAccumulationLoadMetrics } from "./accumulation-load-metrics";

describe("accumulation load metrics", () => {
  it("reports overlapping phase totals separately from elapsed wall time", () => {
    let clock = 10;
    const metrics = createAccumulationLoadMetrics(() => clock);
    const first = metrics.start();
    clock = 15;
    const second = metrics.start();
    clock = 25;
    metrics.finish("query", first);
    clock = 30;
    metrics.finish("query", second);
    metrics.finish("mapping", 28);
    metrics.recordCacheRows([{ cache_hit: true, packed_cache_hit: true }, { cache_hit: true }, { cache_hit: false }, {}]);
    expect(metrics.snapshot()).toEqual({
      elapsedMs: 20, snapshotGate: { count: 0, totalMs: 0, maxMs: 0 },
      partitionGate: { count: 0, totalMs: 0, maxMs: 0 }, poolWait: { count: 0, totalMs: 0, maxMs: 0 },
      query: { count: 2, totalMs: 30, maxMs: 15 }, mapping: { count: 1, totalMs: 2, maxMs: 2 },
      cache: { hit: 2, packed: 1, fallback: 1, reused: 0 },
    });
  });
});
