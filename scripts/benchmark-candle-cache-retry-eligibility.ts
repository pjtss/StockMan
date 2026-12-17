import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";

type Instrument = { market: string; code: string };
const instruments: Instrument[] = Array.from({ length: 5_000 }, (_, index) => {
  const uniqueIndex = index % 3_000;
  return { market: uniqueIndex % 2 ? "nas" : "KOSPI", code: ` ${uniqueIndex % 2 ? "c" : ""}${String(uniqueIndex).padStart(6, "0")} ` };
});
function previous(input: Instrument[]) {
  return [...new Map(input.map(item => [`${item.market.trim().toUpperCase()}:${item.code.trim().toUpperCase()}`, { market: item.market.trim().toUpperCase(), code: item.code.trim().toUpperCase() }])).values()];
}
function singlePass(input: Instrument[]) {
  const unique = new Map<string, Instrument>();
  for (const item of input) {
    const market = item.market.trim().toUpperCase();
    const code = item.code.trim().toUpperCase();
    unique.set(`${market}:${code}`, { market, code });
  }
  return [...unique.values()];
}
const expected = previous(instruments), actual = singlePass(instruments);
assert.deepEqual(actual, expected);
assert.equal(actual.length, 3_000);
function measure(fn: (input: Instrument[]) => Instrument[]) {
  const started = performance.now();
  let count = 0;
  for (let iteration = 0; iteration < 30; iteration++) count += fn(instruments).length;
  assert.equal(count, 90_000);
  return performance.now() - started;
}
const before: number[] = [], after: number[] = [];
for (let round = 0; round < 9; round++) {
  const order = round % 2 === 0 ? [previous, singlePass] : [singlePass, previous];
  for (const fn of order) (fn === previous ? before : after).push(measure(fn));
}
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const beforeMs = median(before), afterMs = median(after);
console.log(JSON.stringify({ previousMedianMs: +beforeMs.toFixed(2), singlePassMedianMs: +afterMs.toFixed(2), improvementPercent: +((beforeMs - afterMs) / beforeMs * 100).toFixed(1), inputInstruments: instruments.length, uniqueInstruments: actual.length, iterations: 30, rounds: 9, synthetic: true }));
