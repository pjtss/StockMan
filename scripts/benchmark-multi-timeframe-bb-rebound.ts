import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { calculateMultiTimeframeBbWindow } from "../lib/multi-timeframe-bb-window";

type Candle = { close: number };
const symbols = 4820;
const history = (length: number, offset: number): Candle[] => Array.from({ length }, (_, index) => ({
  close: 10 + offset + index / 17 + Math.sin((index + offset) / 7) * 2,
}));
const rows = Array.from({ length: symbols }, (_, index) => ({
  daily: history(420, index / 1000),
  weekly: history(260, index / 2000),
  monthly: history(120, index / 3000),
}));

function legacyBands(values: number[]) {
  if (values.length < 20) return null;
  const window = values.slice(-20);
  const middle = window.reduce((sum, value) => sum + value, 0) / 20;
  const deviation = Math.sqrt(window.reduce((sum, value) => sum + (value - middle) ** 2, 0) / 20);
  return { middle, lower: middle - 2 * deviation, upper: middle + 2 * deviation };
}

function legacy() {
  return rows.map(({ daily, weekly, monthly }) => ({
    daily: legacyBands(daily.map(row => row.close)),
    previousDaily: legacyBands(daily.slice(0, -1).map(row => row.close)),
    weekly: legacyBands(weekly.map(row => row.close)),
    monthly: legacyBands(monthly.map(row => row.close)),
  }));
}

function optimized() {
  return rows.map(({ daily, weekly, monthly }) => ({
    daily: calculateMultiTimeframeBbWindow(daily),
    previousDaily: calculateMultiTimeframeBbWindow(daily, daily.length - 1),
    weekly: calculateMultiTimeframeBbWindow(weekly),
    monthly: calculateMultiTimeframeBbWindow(monthly),
  }));
}

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const expected = digest(legacy());
assert.equal(digest(optimized()), expected, "Bollinger results must preserve exact JSON output");

function measure(run: typeof legacy) {
  const started = performance.now();
  const result = run();
  const milliseconds = performance.now() - started;
  assert.equal(digest(result), expected);
  return milliseconds;
}

measure(legacy);
measure(optimized);
const before: number[] = [];
const after: number[] = [];
for (let round = 0; round < 9; round++) {
  if (round % 2 === 0) {
    before.push(measure(legacy));
    after.push(measure(optimized));
  } else {
    after.push(measure(optimized));
    before.push(measure(legacy));
  }
}
const median = (samples: number[]) => samples.sort((left, right) => left - right)[4];
const legacyMs = median(before);
const directMs = median(after);
console.log(JSON.stringify({
  node: process.version,
  symbols,
  histories: { daily: 420, weekly: 260, monthly: 120 },
  rounds: 9,
  legacyMs: Number(legacyMs.toFixed(2)),
  directWindowMs: Number(directMs.toFixed(2)),
  improvementPercent: Number(((1 - directMs / legacyMs) * 100).toFixed(1)),
  sha256: expected,
  parity: true,
}, null, 2));
