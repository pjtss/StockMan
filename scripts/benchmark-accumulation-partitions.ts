import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { groupAccumulationRows, type AccumulationDriverRow } from "../lib/accumulation-repository";

// Synthetic heap sampling; forced GC makes elapsed time unsuitable for latency comparisons.
const incremental = process.argv.includes("--incremental");
const count = 4820, partitions = 16, concurrency = 4;
const base = Date.parse("2026-12-15T12:00:00Z");
const dates = Array.from({ length: 120 }, (_, j) => new Date(Date.UTC(2026, 11, 15 - j)).toISOString().slice(0, 10).replaceAll("-", ""));
function partition(p: number): AccumulationDriverRow[] {
  const rows: AccumulationDriverRow[] = [];
  for (let i = p; i < count; i += partitions) {
    rows.push({ market: "NAS", code: String(i), name: String(i), market_cap: null, listed_shares: null,
      fundamental_observed_at: null, fundamental_updated_at: null, candles: { v: 1,
        c: dates.map((date, j) => [date, null, base - (i * 120 + j) * 1000, 123.4567, 125.5, 120.5, 124.125, 1234567]) } });
  }
  return rows;
}
global.gc?.();
const initial = process.memoryUsage().heapUsed;
let peak = initial;
function sample() { global.gc?.(); peak = Math.max(peak, process.memoryUsage().heapUsed); }
const started = performance.now();
let mapped: ReturnType<typeof groupAccumulationRows>;
if (incremental) {
  mapped = [];
  for (let p = 0; p < partitions; p += concurrency) {
    const batch = Array.from({ length: concurrency }, (_, i) => partition(p + i));
    sample();
    for (const rows of batch) mapped.push(...groupAccumulationRows(rows));
    sample();
  }
} else {
  const raw = Array.from({ length: partitions }, (_, p) => partition(p)).flat();
  sample();
  mapped = groupAccumulationRows(raw);
  sample();
  assert.equal(raw.length, mapped.length);
}
assert.equal(mapped.length, count);
assert.equal(mapped[0].candles[0].updatedAt, new Date(base).toISOString());
console.log(JSON.stringify({ incremental, count, partitions, concurrency,
  peakHeapDeltaMiB: Math.round((peak - initial) / 1048576), elapsedMsWithGc: Math.round(performance.now() - started) }));
