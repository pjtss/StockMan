import { performance } from "node:perf_hooks";

type Phase = "snapshotGate" | "partitionGate" | "poolWait" | "query" | "mapping";

/** Per-load aggregate timings only. No SQL, instrument identifiers or errors. */
export function createAccumulationLoadMetrics(now: () => number = () => performance.now()) {
  const started = now();
  const phases: Record<Phase, { count: number; totalMs: number; maxMs: number }> = {
    snapshotGate: { count: 0, totalMs: 0, maxMs: 0 },
    partitionGate: { count: 0, totalMs: 0, maxMs: 0 },
    poolWait: { count: 0, totalMs: 0, maxMs: 0 },
    query: { count: 0, totalMs: 0, maxMs: 0 },
    mapping: { count: 0, totalMs: 0, maxMs: 0 },
  };
  const cache = { hit: 0, packed: 0, fallback: 0, reused: 0 };
  return {
    start: now,
    recordCacheRows(rows: Array<{ cache_hit?: boolean; packed_cache_hit?: boolean; history_reused?: boolean }>) {
      for (const row of rows) {
        if (row.history_reused === true) cache.reused++;
        if (row.cache_hit === true) {
          cache.hit++;
          if (row.packed_cache_hit === true) cache.packed++;
        } else if (row.cache_hit === false) cache.fallback++;
      }
    },
    finish(phase: Phase, since: number) {
      const elapsed = Math.max(0, now() - since);
      const entry = phases[phase];
      entry.count++;
      entry.totalMs += elapsed;
      entry.maxMs = Math.max(entry.maxMs, elapsed);
    },
    snapshot() {
      const rounded = (entry: typeof phases.query) => ({
        count: entry.count, totalMs: Math.round(entry.totalMs), maxMs: Math.round(entry.maxMs),
      });
      return { elapsedMs: Math.round(now() - started), snapshotGate: rounded(phases.snapshotGate),
        partitionGate: rounded(phases.partitionGate), poolWait: rounded(phases.poolWait),
        query: rounded(phases.query), mapping: rounded(phases.mapping), cache: { ...cache } };
    },
  };
}
export type AccumulationLoadMetrics = ReturnType<typeof createAccumulationLoadMetrics>;
export type AccumulationLoadSnapshot = ReturnType<AccumulationLoadMetrics["snapshot"]>;
