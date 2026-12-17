import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { indexCandleCacheRetries, type CandleCacheRetryRow } from "../lib/candle-cache-retry";

const rows: CandleCacheRetryRow[] = Array.from({ length: 500 }, (_, index) => ({
  market: index % 2 ? "nas" : "NYSE",
  code: `ticker${index}`,
  timeframe: (["D", "W", "M"] as const)[index % 3],
  attempts: index % 4,
}));

function previous(input: CandleCacheRetryRow[]) {
  return {
    keys: new Set(input.map((row) => `${row.market.toUpperCase()}:${row.code.toUpperCase()}:${row.timeframe}`)),
    rowsByKey: new Map(input.map((row) => [`${row.market.toUpperCase()}:${row.code.toUpperCase()}:${row.timeframe}`, row])),
    timeframes: new Set(input.map((row) => row.timeframe)),
  };
}

const expected = previous(rows);
const actual = indexCandleCacheRetries(rows);
assert.deepEqual([...actual.keys], [...expected.keys]);
assert.deepEqual([...actual.rowsByKey], [...expected.rowsByKey]);
assert.deepEqual([...actual.timeframes], [...expected.timeframes]);

function measure(fn: (input: CandleCacheRetryRow[]) => ReturnType<typeof previous>) {
  const started = performance.now();
  for (let iteration = 0; iteration < 500; iteration++) fn(rows);
  return performance.now() - started;
}
const before: number[] = [];
const after: number[] = [];
for (let round = 0; round < 9; round++) {
  const order = round % 2 === 0 ? [previous, indexCandleCacheRetries] : [indexCandleCacheRetries, previous];
  for (const fn of order) (fn === previous ? before : after).push(measure(fn));
}
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const previousMedianMs = median(before);
const singlePassMedianMs = median(after);
console.log(JSON.stringify({
  rows: rows.length,
  iterations: 500,
  rounds: 9,
  previousMedianMs: +previousMedianMs.toFixed(2),
  singlePassMedianMs: +singlePassMedianMs.toFixed(2),
  improvementPercent: +((previousMedianMs - singlePassMedianMs) / previousMedianMs * 100).toFixed(1),
  traversals: "3 -> 1",
  temporaryMapArrays: "3 -> 0",
  synthetic: true,
}));
