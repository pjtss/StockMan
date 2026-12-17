import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";

type Row = Record<string, unknown>;
const rows: Row[] = Array.from({ length: 120 }, (_, index) => ({
  stck_bsop_date: "20261217",
  stck_cntg_hour: `${String(9 + Math.floor(index / 60)).padStart(2, "0")}${String(index % 60).padStart(2, "0")}00`,
  stck_oprc: index % 11 === 0 ? null : String(100 + index),
  open: String(100 + index),
  stck_hgpr: String(102 + index),
  stck_lwpr: String(99 + index),
  stck_prpr: index % 13 === 0 ? null : String(101 + index),
  price: String(101 + index),
  cntg_vol: String(index + 1),
}));

function previous(row: Row) {
  const value = (...keys: string[]): number | null => {
    const raw = keys.map((key) => row[key]).find((item) => item !== null && item !== undefined);
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
    if (typeof raw !== "string" || raw.trim() === "") return null;
    const parsed = Number(raw.trim());
    return Number.isFinite(parsed) ? parsed : null;
  };
  return [value("stck_oprc", "open"), value("stck_hgpr", "high"), value("stck_lwpr", "low"), value("stck_prpr", "prpr", "price"), value("cntg_vol", "stck_cntg_vol", "volume")];
}

function direct(row: Row) {
  const value = (first: string, second?: string, third?: string): number | null => {
    let raw = row[first];
    if ((raw === null || raw === undefined) && second !== undefined) raw = row[second];
    if ((raw === null || raw === undefined) && third !== undefined) raw = row[third];
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
    if (typeof raw !== "string" || raw.trim() === "") return null;
    const parsed = Number(raw.trim());
    return Number.isFinite(parsed) ? parsed : null;
  };
  return [value("stck_oprc", "open"), value("stck_hgpr", "high"), value("stck_lwpr", "low"), value("stck_prpr", "prpr", "price"), value("cntg_vol", "stck_cntg_vol", "volume")];
}

assert.deepEqual(rows.map(previous), rows.map(direct));
function measure(fn: (row: Row) => Array<number | null>) {
  const started = performance.now();
  let checksum = 0;
  for (let iteration = 0; iteration < 20_000; iteration++) {
    for (const row of rows) for (const value of fn(row)) checksum += value ?? 0;
  }
  return { durationMs: performance.now() - started, checksum };
}

const before: number[] = [];
const after: number[] = [];
for (let round = 0; round < 9; round++) {
  const order = round % 2 ? [direct, previous] : [previous, direct];
  const measured = order.map((fn) => measure(fn));
  assert.equal(measured[0].checksum, measured[1].checksum);
  for (let index = 0; index < order.length; index++) (order[index] === previous ? before : after).push(measured[index].durationMs);
}
const median = (values: number[]) => [...values].sort((left, right) => left - right)[4];
const previousMedianMs = median(before);
const directMedianMs = median(after);
console.log(JSON.stringify({ rows: rows.length, iterations: 20_000, rounds: 9, previousMedianMs: +previousMedianMs.toFixed(2), directMedianMs: +directMedianMs.toFixed(2), improvementPercent: +((previousMedianMs - directMedianMs) / previousMedianMs * 100).toFixed(1), arraysPerRowBefore: 5, arraysPerRowAfter: 0, outputParity: true, synthetic: true }));
