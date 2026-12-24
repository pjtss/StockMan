import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";

type Row = { date: string; time: string; value: number };
const rows: Row[] = Array.from({ length: 120 }, (_, index) => ({
  date: `202612${String(17 - Math.floor(index / 120)).padStart(2, "0")}`,
  time: `${String(9 + Math.floor(index / 60)).padStart(2, "0")}${String(index % 60).padStart(2, "0")}`,
  value: index,
}));

function previous(input: Row[], interval: number) {
  const grouped = new Map<string, Row[]>();
  let copiedRows = 0;
  for (const row of input) {
    const minute = Number(row.time.slice(2, 4));
    const bucketTime = `${row.time.slice(0, 2)}${String(Math.floor(minute / interval) * interval).padStart(2, "0")}`;
    const key = `${row.date}:${bucketTime}`;
    const existing = grouped.get(key) ?? [];
    copiedRows += existing.length + 1;
    grouped.set(key, [...existing, row]);
  }
  return { groups: [...grouped.entries()], copiedRows };
}

function append(input: Row[], interval: number) {
  const grouped = new Map<string, Row[]>();
  for (const row of input) {
    const minute = Number(row.time.slice(2, 4));
    const bucketTime = `${row.time.slice(0, 2)}${String(Math.floor(minute / interval) * interval).padStart(2, "0")}`;
    const key = `${row.date}:${bucketTime}`;
    const group = grouped.get(key);
    if (group) group.push(row);
    else grouped.set(key, [row]);
  }
  return { groups: [...grouped.entries()], copiedRows: 0 };
}

for (const interval of [5, 30, 60]) assert.deepEqual(append(rows, interval).groups, previous(rows, interval).groups);

function measure(fn: (input: Row[], interval: number) => { groups: Array<[string, Row[]]>; copiedRows: number }, interval: number) {
  const started = performance.now();
  let checksum = 0;
  for (let iteration = 0; iteration < 5_000; iteration++) checksum += fn(rows, interval).groups.length;
  return { durationMs: performance.now() - started, checksum };
}

const results = [5, 30, 60].map((interval) => {
  const before: number[] = [];
  const after: number[] = [];
  for (let round = 0; round < 9; round++) {
    const order = round % 2 ? [append, previous] : [previous, append];
    const measured = order.map((fn) => measure(fn, interval));
    assert.equal(measured[0].checksum, measured[1].checksum);
    for (let index = 0; index < order.length; index++) (order[index] === previous ? before : after).push(measured[index].durationMs);
  }
  const median = (values: number[]) => [...values].sort((left, right) => left - right)[4];
  const previousMedianMs = median(before);
  const appendMedianMs = median(after);
  const copiedRows = previous(rows, interval).copiedRows;
  return {
    intervalMinutes: interval,
    groupCount: append(rows, interval).groups.length,
    previousMedianMs: +previousMedianMs.toFixed(2),
    appendMedianMs: +appendMedianMs.toFixed(2),
    improvementPercent: +((previousMedianMs - appendMedianMs) / previousMedianMs * 100).toFixed(1),
    rowCopiesBefore: copiedRows,
    rowCopiesAfter: rows.length,
  };
});
console.log(JSON.stringify({ inputRows: rows.length, iterations: 5_000, rounds: 9, results, synthetic: true }));
