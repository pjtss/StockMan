import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";

type Row = { stck_oprc: number; stck_hgpr: number; stck_lwpr: number; stck_prpr: number; cntg_vol: number; stck_cntg_hour: string; stck_bsop_date: string };
const rows: Row[] = Array.from({ length: 120 }, (_, index) => {
  const open = 80 + (index * 17) % 100;
  const close = 80 + (index * 31) % 100;
  return { stck_oprc: open, stck_hgpr: Math.max(open, close) + index % 7 + 1, stck_lwpr: Math.min(open, close) - (index % 5 + 1), stck_prpr: close, cntg_vol: 100 + index * 11, stck_cntg_hour: `${String(9 + Math.floor(index / 60)).padStart(2, "0")}${String(index % 60).padStart(2, "0")}00`, stck_bsop_date: "20261217" };
});

function groups(interval: number) {
  const result = new Map<string, Row[]>();
  for (const row of rows) {
    const minute = Number(row.stck_cntg_hour.slice(2, 4));
    const bucketTime = `${row.stck_cntg_hour.slice(0, 2)}${String(Math.floor(minute / interval) * interval).padStart(2, "0")}`;
    const key = `${row.stck_bsop_date}:${bucketTime}`;
    const group = result.get(key);
    if (group) group.push(row);
    else result.set(key, [row]);
  }
  return [...result.entries()];
}

function previous(input: Array<[string, Row[]]>, interval: number) {
  return input.map(([key, group]) => {
    const bucket = key.slice(key.indexOf(":") + 1);
    const first = group[0];
    const highs = group.map((row) => row.stck_hgpr).filter((value) => value > 0);
    const lows = group.map((row) => row.stck_lwpr).filter((value) => value > 0);
    return { ...first, stck_cntg_hour: bucket, stck_oprc: first.stck_oprc || null, stck_hgpr: highs.length ? Math.max(...highs) : null, stck_lwpr: lows.length ? Math.min(...lows) : null, stck_prpr: group.at(-1)!.stck_prpr || null, cntg_vol: group.reduce((sum, row) => sum + row.cntg_vol, 0), interval };
  }).reverse();
}

function fused(input: Array<[string, Row[]]>, interval: number) {
  return input.map(([key, group]) => {
    const bucket = key.slice(key.indexOf(":") + 1);
    const first = group[0];
    let maxHigh = 0, minLow = Number.POSITIVE_INFINITY, totalVolume = 0;
    for (const row of group) {
      if (row.stck_hgpr > 0) maxHigh = Math.max(maxHigh, row.stck_hgpr);
      if (row.stck_lwpr > 0) minLow = Math.min(minLow, row.stck_lwpr);
      totalVolume += row.cntg_vol;
    }
    return { ...first, stck_cntg_hour: bucket, stck_oprc: first.stck_oprc || null, stck_hgpr: maxHigh || null, stck_lwpr: Number.isFinite(minLow) ? minLow : null, stck_prpr: group.at(-1)!.stck_prpr || null, cntg_vol: totalVolume, interval };
  }).reverse();
}

function measure(fn: typeof previous, grouped: Array<[string, Row[]]>, interval: number) {
  const started = performance.now();
  let checksum = 0;
  for (let iteration = 0; iteration < 10_000; iteration++) checksum += fn(grouped, interval).length;
  return { durationMs: performance.now() - started, checksum };
}

const results = [5, 30, 60].map((interval) => {
  const grouped = groups(interval);
  assert.deepEqual(fused(grouped, interval), previous(grouped, interval));
  measure(previous, grouped, interval);
  measure(fused, grouped, interval);
  const before: number[] = [], after: number[] = [];
  for (let round = 0; round < 9; round++) {
    const order = round % 2 ? [fused, previous] : [previous, fused];
    const measured = order.map((fn) => measure(fn, grouped, interval));
    assert.equal(measured[0].checksum, measured[1].checksum);
    for (let index = 0; index < order.length; index++) (order[index] === previous ? before : after).push(measured[index].durationMs);
  }
  const median = (values: number[]) => [...values].sort((left, right) => left - right)[4];
  const previousMedianMs = median(before), fusedMedianMs = median(after);
  return { intervalMinutes: interval, groupCount: grouped.length, previousMedianMs: +previousMedianMs.toFixed(2), fusedMedianMs: +fusedMedianMs.toFixed(2), improvementPercent: +((previousMedianMs - fusedMedianMs) / previousMedianMs * 100).toFixed(1), arraysBefore: grouped.length * 2, arraysAfter: 0 };
});
console.log(JSON.stringify({ inputRows: rows.length, iterations: 10_000, warmupRuns: 1, rounds: 9, results, synthetic: true }));
