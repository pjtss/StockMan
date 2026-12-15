import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { accumulationCandles } from "../lib/accumulation-test-fixtures";
import { evaluateAccumulationScan, type AccumulationInstrument } from "../lib/accumulation-scan";

// Local synthetic workload only. No database or external API is accessed.
const count = Number(process.argv[2] ?? 250);
const iterations = Number(process.argv[3] ?? 5);
const limit = Number(process.argv[4] ?? 100);
const scenario = process.argv[5] ?? "all-match";
if (!Number.isInteger(count) || count < 1 || count > 5000 ||
    !Number.isInteger(iterations) || iterations < 1 || iterations > 30 ||
    !Number.isInteger(limit) || limit < 1 || limit > 1000 || !["all-match", "mixed"].includes(scenario)) {
  throw new Error("Usage: tsx scripts/measure-accumulation-scan.mts [1..5000 symbols] [1..30 iterations] [1..1000 limit] [all-match|mixed]");
}
const asOf = new Date("2026-12-15T00:00:00Z");
const candles = accumulationCandles(120).map(c => ({ ...c, updatedAt: "2026-12-14T22:00:00Z" }));
const nonMatching = candles.map((c, i) => i === candles.length - 1 ? { ...c, volume: 100 } : c);
const instruments: AccumulationInstrument[] = Array.from({ length: count }, (_, i) => ({
  code: String(i).padStart(6, "0"), name: "Synthetic " + i, market: "NAS",
  marketCap: 40_000_000_000, listedShares: null, fundamentalUpdatedAt: null, candles: scenario === "mixed" && i % 10 !== 0 ? nonMatching : candles,
}));
function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
const run = () => evaluateAccumulationScan("US", instruments, { asOf, limit });
const reference = run(); // warm-up and correctness reference
const expected = digest(reference);
const samples: number[] = [];
for (let i = 0; i < iterations; i++) {
  const started = performance.now();
  const result = run();
  samples.push(performance.now() - started);
  if (digest(result) !== expected) throw new Error("NON_DETERMINISTIC_SCAN_RESULT");
}
const sorted = [...samples].sort((a, b) => a - b);
const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1];
console.log(JSON.stringify({
  workload: "synthetic", node: process.version, symbols: count, barsPerSymbol: 120,
  iterations, limit, scenario, p50Ms: +percentile(0.5).toFixed(2), p95Ms: +percentile(0.95).toFixed(2),
  symbolsPerSecondAtP50: Math.round(count * 1000 / percentile(0.5)),
  summary: reference.summary, resultSha256: expected,
}, null, 2));
