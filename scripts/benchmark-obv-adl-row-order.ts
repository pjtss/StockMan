import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";

type Candle = { date: string; close: number };
const descending: Candle[] = Array.from({ length: 120 }, (_, index) => ({ date: new Date(Date.UTC(2026, 11, 17 - index)).toISOString().slice(0, 10).replace(/-/g, ""), close: 100 + index }));
let baselineComparisons = 0;
let optimizedComparisons = 0;

function baseline(input: Candle[]) {
  return input.filter((row) => Number.isFinite(row.close) && row.close > 0).sort((left, right) => {
    baselineComparisons++;
    return left.date.localeCompare(right.date);
  });
}

function optimized(input: Candle[]) {
  const rows = input.filter((row) => Number.isFinite(row.close) && row.close > 0);
  let ascending = true;
  let strictlyDescending = rows.length > 1;
  for (let index = 1; index < rows.length; index++) {
    optimizedComparisons++;
    const order = rows[index - 1].date.localeCompare(rows[index].date);
    if (order > 0) ascending = false;
    else strictlyDescending = false;
  }
  if (strictlyDescending) rows.reverse();
  else if (!ascending) rows.sort((left, right) => left.date.localeCompare(right.date));
  return rows;
}

const ascending = [...descending].reverse();
const mixed = [...descending].sort((left, right) => (Number(left.date.slice(-2)) * 17 % 31) - (Number(right.date.slice(-2)) * 17 % 31));
const duplicates = [...descending.slice(0, 15), { ...descending[14], close: 777 }, ...descending.slice(15)];
for (const sample of [descending, ascending, mixed, duplicates, descending.map((row, index) => index % 9 ? row : { ...row, close: Number.NaN })]) {
  assert.deepEqual(optimized(sample), baseline(sample));
}

function measure(fn: (input: Candle[]) => Candle[]) {
  const started = performance.now();
  let checksum = 0;
  for (let iteration = 0; iteration < 2_000; iteration++) checksum += fn(descending).length;
  return { durationMs: performance.now() - started, checksum };
}
measure(baseline); measure(optimized);
const before: number[] = [], after: number[] = [];
baselineComparisons = 0; optimizedComparisons = 0;
for (let round = 0; round < 9; round++) {
  const order = round % 2 ? [optimized, baseline] : [baseline, optimized];
  const measured = order.map(measure);
  assert.equal(measured[0].checksum, measured[1].checksum);
  for (let index = 0; index < order.length; index++) (order[index] === baseline ? before : after).push(measured[index].durationMs);
}
const median = (values: number[]) => [...values].sort((left, right) => left - right)[4];
const baselineMedianMs = median(before), optimizedMedianMs = median(after);
console.log(JSON.stringify({ rows: descending.length, iterations: 2_000, rounds: 9, baselineMedianMs: +baselineMedianMs.toFixed(2), optimizedMedianMs: +optimizedMedianMs.toFixed(2), improvementPercent: +((baselineMedianMs - optimizedMedianMs) / baselineMedianMs * 100).toFixed(1), baselineComparatorCalls: baselineComparisons, optimizedComparatorCalls: optimizedComparisons, sortedDescendingInput: true, parityCases: 5, synthetic: true }));
