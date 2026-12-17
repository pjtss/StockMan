import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";

const sorted = Array.from({ length: 5_000 }, (_, index) => String(20000000 + index));
const dates = [...sorted].reverse();

function sortLocale(input: string[]) {
  return [...input].sort((left, right) => left.localeCompare(right));
}
function sortCodeUnit(input: string[]) {
  return [...input].sort((left, right) => left < right ? -1 : left > right ? 1 : 0);
}

assert.deepEqual(sortCodeUnit(dates), sortLocale(dates));
function measure(sort: (input: string[]) => string[]) {
  const started = performance.now();
  let checksum = 0;
  for (let iteration = 0; iteration < 300; iteration++) {
    const result = sort(dates);
    checksum += result.length + result[0].length + result.at(-1)!.length;
  }
  return { durationMs: performance.now() - started, checksum };
}

const locale: number[] = [];
const codeUnit: number[] = [];
for (let round = 0; round < 9; round++) {
  const order = round % 2 ? [sortCodeUnit, sortLocale] : [sortLocale, sortCodeUnit];
  const results = order.map((sort) => measure(sort));
  assert.equal(results[0].checksum, results[1].checksum);
  for (let index = 0; index < order.length; index++) {
    (order[index] === sortLocale ? locale : codeUnit).push(results[index].durationMs);
  }
}
const median = (values: number[]) => [...values].sort((left, right) => left - right)[Math.floor(values.length / 2)];
const beforeMs = median(locale);
const afterMs = median(codeUnit);
console.log(JSON.stringify({
  rows: dates.length,
  iterations: 300,
  rounds: 9,
  localeCompareMedianMs: +beforeMs.toFixed(2),
  codeUnitMedianMs: +afterMs.toFixed(2),
  improvementPercent: +((beforeMs - afterMs) / beforeMs * 100).toFixed(1),
  outputParity: true,
  synthetic: true,
}));
