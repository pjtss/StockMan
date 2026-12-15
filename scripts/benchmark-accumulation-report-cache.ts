import { strict as assert } from "node:assert";
import { createAccumulationReportCache } from "../lib/accumulation-report-cache";

// Synthetic report retention only. Run each mode in a separate process with --expose-gc.
const bounded = process.argv.includes("--bounded");
function report() {
  return { results: Array.from({ length: 1000 }, () => ({ timeframeMeta: { daily: {
    usedCandles: Array.from({ length: 120 }, () => ({
      date: "20261215", tradingAt: null, updatedAt: "2026-12-15T12:00:00.000Z",
    })),
  } } })) };
}
type Report = ReturnType<typeof report>;
const cache = createAccumulationReportCache<Report>({ ttlMs: 15000, maxEntries: 32, maxWeight: 240000,
  weight: r => Math.max(1, r.results.reduce((n, row) => n + row.timeframeMeta.daily.usedCandles.length, 0)) });
const old = new Map<string, Report>();
global.gc?.();
const initial = process.memoryUsage().heapUsed;
for (let i = 0; i < 32; i++) {
  const key = String(i), value = report();
  if (bounded) cache.set(key, value);
  else old.set(key, value);
}
global.gc?.();
const retained = Array.from({ length: 32 }, (_, i) => bounded ? cache.get(String(i)) : old.get(String(i))).filter(Boolean).length;
assert.equal(retained, bounded ? 2 : 32);
console.log(JSON.stringify({ bounded, retained, heapDeltaMiB: Math.round((process.memoryUsage().heapUsed - initial) / 1048576) }));
