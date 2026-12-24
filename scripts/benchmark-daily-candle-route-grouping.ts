import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";

type Row = { market: string; code: string; name: string; candle_date: string };
type Group = { market: string; code: string; name: string; candles: string[] };
const rows: Row[] = [];
for (const market of ["NAS", "NYS", "AMS"]) for (let codeIndex = 0; codeIndex < 100; codeIndex++) {
  const code = `C${codeIndex}`;
  for (let candleIndex = 0; candleIndex < 120; candleIndex++) rows.push({ market, code, name: code, candle_date: `2026${String(12 - Math.floor(candleIndex / 28)).padStart(2, "0")}${String(28 - candleIndex % 28).padStart(2, "0")}` });
}
function repeatedSet(input: Row[]) {
  const grouped = new Map<string, Group>();
  let setCalls = 0;
  for (const row of input) {
    const key = `${row.market}:${row.code}`;
    const item = grouped.get(key) ?? { market: row.market, code: row.code, name: row.name, candles: [] };
    item.candles.push(row.candle_date);
    grouped.set(key, item);
    setCalls++;
  }
  return { grouped, setCalls };
}
function firstSetOnly(input: Row[]) {
  const grouped = new Map<string, Group>();
  let setCalls = 0;
  for (const row of input) {
    const key = `${row.market}:${row.code}`;
    let item = grouped.get(key);
    if (!item) {
      item = { market: row.market, code: row.code, name: row.name, candles: [] };
      grouped.set(key, item);
      setCalls++;
    }
    item.candles.push(row.candle_date);
  }
  return { grouped, setCalls };
}
const expected = repeatedSet(rows), actual = firstSetOnly(rows);
assert.deepEqual(actual.grouped, expected.grouped);
assert.equal(expected.setCalls, rows.length);
assert.equal(actual.setCalls, 300);
function measure(fn: (input: Row[]) => { grouped: Map<string, Group>; setCalls: number }) {
  const started = performance.now();
  let candleCount = 0;
  for (let iteration = 0; iteration < 20; iteration++) candleCount += fn(rows).grouped.size * 120;
  assert.equal(candleCount, 720_000);
  return performance.now() - started;
}
const repeated: number[] = [], firstOnly: number[] = [];
for (let round = 0; round < 9; round++) {
  const order = round % 2 === 0 ? [repeatedSet, firstSetOnly] : [firstSetOnly, repeatedSet];
  for (const fn of order) (fn === repeatedSet ? repeated : firstOnly).push(measure(fn));
}
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const repeatedMs = median(repeated), firstOnlyMs = median(firstOnly);
console.log(JSON.stringify({ repeatedSetMedianMs: +repeatedMs.toFixed(2), firstSetOnlyMedianMs: +firstOnlyMs.toFixed(2), improvementPercent: +((repeatedMs - firstOnlyMs) / repeatedMs * 100).toFixed(1), rows: rows.length, groups: actual.grouped.size, mapSetCallsBefore: expected.setCalls, mapSetCallsAfter: actual.setCalls, iterations: 20, rounds: 9, synthetic: true }));
