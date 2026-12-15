import { accumulationCandles } from "../lib/accumulation-test-fixtures";
import { evaluateAccumulationScan } from "../lib/accumulation-scan";
import { markRevisionHistory } from "../lib/accumulation-history-ownership";
import { createHash } from "node:crypto";

// Synthetic, local only. Histories are distinct, as in a database load.
const count = 4820, base = accumulationCandles(120);
const rows = Array.from({ length: count }, (_, i) => ({
  market: "NAS", code: String(i), name: String(i), marketCap: null, listedShares: null,
  fundamentalUpdatedAt: null, candles: base.map((c, j) => ({
    ...c, close: c.close + i * 0.001, high: c.high + i * 0.001,
    low: c.low + i * 0.001, open: c.open + i * 0.001,
    volume: j === 119 && i % 10 ? 100 : c.volume, updatedAt: Date.parse("2026-12-14T22:00:00Z") - i,
  })),
}));
const options = { asOf: new Date("2026-12-15T00:00:00Z"), limit: 10 };
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const run = () => evaluateAccumulationScan("US", rows, options);
const expected = digest(run());
function measure() {
  const samples: number[] = [];
  for (let i = 0; i < 10; i++) {
    const start = performance.now(), result = run();
    samples.push(Math.round(performance.now() - start));
    if (digest(result) !== expected) throw new Error("SUMMARY_MISMATCH");
  }
  return samples;
}
const uncachedMs = measure();
const started = performance.now();
for (const row of rows) markRevisionHistory(row.candles);
const freezeMs = Math.round(performance.now() - started);
const coldStart = performance.now();
if (digest(run()) !== expected) throw new Error("SUMMARY_MISMATCH");
const coldMs = Math.round(performance.now() - coldStart);
console.log(JSON.stringify({ workload: "synthetic", symbols: count, uncachedMs, freezeMs, coldMs, warmMs: measure(), sha256: expected }));
