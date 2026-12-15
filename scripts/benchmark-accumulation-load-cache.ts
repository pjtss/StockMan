import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { createAccumulationLoadCache } from "../lib/accumulation-load-cache";
import { groupAccumulationRows, type AccumulationDbRow } from "../lib/accumulation-repository";

// Synthetic PostgreSQL JSON decoding and repository mapping only, excluding network and SQL.
const count = 4820;
const candleJson = JSON.stringify(Array.from({ length: 120 }, (_, i) => [
  new Date(Date.UTC(2026, 11, 15 - i)).toISOString().slice(0, 10).replaceAll("-", ""), null, "2026-12-15T12:00:00.000Z", 10, 12, 9, 11, 100000,
]));
function load() {
  const rows: AccumulationDbRow[] = Array.from({ length: count }, (_, i) => ({
    market: "NAS", code: String(i), name: String(i), market_cap: null, listed_shares: null,
    fundamental_observed_at: null, fundamental_updated_at: null, candles: JSON.parse(candleJson),
  }));
  return groupAccumulationRows(rows);
}
async function main() {
  const reuseCompleted = process.argv.includes("--reuse");
  let fetches = 0;
  const fetch = async () => { fetches++; return load(); };
  const cached = createAccumulationLoadCache(fetch, 15000);
  const read = () => reuseCompleted ? cached("US", new Date("2026-12-15T12:00:00Z")) : fetch();
  const measure = async () => {
    const start = performance.now();
    const value = await read();
    return { ms: Math.round(performance.now() - start), value };
  };
  global.gc?.();
  const before = process.memoryUsage().heapUsed;
  const first = await measure();
  const second = await measure();
  assert.equal(fetches, reuseCompleted ? 1 : 2);
  assert.equal(first.value === second.value, reuseCompleted);
  global.gc?.();
  console.log(JSON.stringify({ reuseCompleted, count, bars: 120, firstMs: first.ms, secondMs: second.ms,
    fetches, sameReference: first.value === second.value, heapDeltaMiB: Math.round((process.memoryUsage().heapUsed - before) / 1048576) }));
}
void main();
