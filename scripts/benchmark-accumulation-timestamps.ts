import { performance } from "node:perf_hooks";
import { groupAccumulationRows } from "../lib/accumulation-repository";
import { evaluateAccumulationScan } from "../lib/accumulation-scan";
import { accumulationCandles } from "../lib/accumulation-test-fixtures";

// Synthetic workload. Run with node --expose-gc --import tsx scripts/benchmark-accumulation-timestamps.ts
const candles = accumulationCandles(120);
const rows = Array.from({ length: 4820 }, (_, i) => ({
  market: "NAS", code: "T" + i, name: "T" + i, market_cap: 1e10, listed_shares: 100,
  fundamental_observed_at: null, fundamental_updated_at: null,
  candles: { v: 1 as const, c: candles.map(c => [
    c.date, Date.parse("2026-12-15T21:00:00Z") + i, Date.parse("2026-12-15T22:00:00Z") + i,
    c.open, c.high, c.low, c.close, c.volume,
  ] as [string, number, number, number, number, number, number, number]) },
}));
let expected = "";
for (let round = 0; round < 3; round++) {
  for (const defer of round % 2 ? [true, false] : [false, true]) {
    global.gc?.();
    const start = performance.now();
    const mapped = groupAccumulationRows(rows, { deferPackedTimestamps: defer });
    const mappedAt = performance.now();
    const result = evaluateAccumulationScan("US", mapped, { asOf: new Date("2026-12-16T00:00:00Z"), limit: 10 });
    const end = performance.now();
    const json = JSON.stringify(result);
    if (!expected) expected = json;
    else if (json !== expected) throw new Error("ACCUMULATION_REPORT_MISMATCH");
    console.log(JSON.stringify({ round, defer, mapMs: Math.round(mappedAt - start),
      scanMs: Math.round(end - mappedAt), totalMs: Math.round(end - start), matched: result.summary.matched }));
  }
}
