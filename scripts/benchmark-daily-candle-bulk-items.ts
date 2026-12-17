import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { buildDailyCandleBulkItems, type DailyBulkItem } from "../lib/daily-candle-bulk-items";

const codes = Array.from({ length: 100 }, (_, i) => "C" + i);
function fixture() {
  const grouped = new Map<string, DailyBulkItem>();
  for (const market of ["NAS", "NYS", "AMS"]) for (const code of codes) {
    grouped.set(market + ":" + code, { market, code, name: code, candles: Array.from({ length: 120 }, (_, i) => ({
      date: String(20260000 + i), open: 10, high: 12, low: 9, close: 11, volume: 20, tradingValue: 220,
      fetchedAt: `2026-12-${String(1 + (i % 16)).padStart(2, "0")}T00:00:00.000Z`,
    })) });
  }
  return grouped;
}
function twoPassReference(requested: string[], grouped: Map<string, DailyBulkItem>) {
  const byCode = new Map<string, DailyBulkItem[]>();
  for (const item of grouped.values()) {
    const matches = byCode.get(item.code);
    if (matches) matches.push(item);
    else byCode.set(item.code, [item]);
  }
  return requested.flatMap(code => (byCode.get(code) ?? []).map(item => {
    const candles = [...item.candles].reverse();
    let dataUpdatedAt: string | null = null;
    for (const candle of candles) {
      if (dataUpdatedAt === null || candle.fetchedAt > dataUpdatedAt) dataUpdatedAt = candle.fetchedAt;
    }
    return { market: item.market, code, name: item.name, candles, metadata: {
      latestCandleDate: candles.at(-1)?.date ?? null,
      dataUpdatedAt,
      returnedCount: candles.length,
    } };
  }));
}
const expectedGrouped = fixture();
const actualGrouped = fixture();
const snapshot = (grouped: Map<string, DailyBulkItem>) => [...grouped].map(([key, item]) => [key, item.candles.map(candle => candle.date)]);
const expectedInput = snapshot(expectedGrouped);
const actualInput = snapshot(actualGrouped);
assert.deepEqual(buildDailyCandleBulkItems(codes, actualGrouped), twoPassReference(codes, expectedGrouped));
assert.deepEqual(snapshot(expectedGrouped), expectedInput);
assert.deepEqual(snapshot(actualGrouped), actualInput);

function measure(fn: typeof twoPassReference) {
  const data = fixture(), start = performance.now();
  let count = 0;
  for (let i = 0; i < 30; i++) count += fn(codes, data).length;
  assert.equal(count, 9000);
  return performance.now() - start;
}
const reference: number[] = [], fused: number[] = [];
for (let i = 0; i < 9; i++) {
  const order = i % 2 === 0 ? [twoPassReference, buildDailyCandleBulkItems] : [buildDailyCandleBulkItems, twoPassReference];
  for (const fn of order) (fn === twoPassReference ? reference : fused).push(measure(fn));
}
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const referenceMedianMs = median(reference), fusedMedianMs = median(fused);
console.log(JSON.stringify({ referenceTwoPassMedianMs: +referenceMedianMs.toFixed(2), fusedOnePassMedianMs: +fusedMedianMs.toFixed(2), improvementPercent: +((referenceMedianMs - fusedMedianMs) / referenceMedianMs * 100).toFixed(1), codes: 100, groups: 300, candlesPerGroup: 120, iterations: 30, rounds: 9, synthetic: true }));
