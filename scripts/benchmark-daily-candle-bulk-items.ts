import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { buildDailyCandleBulkItems, type DailyBulkItem } from "../lib/daily-candle-bulk-items";

const codes = Array.from({ length: 100 }, (_, i) => "C" + i);
function fixture() {
  const grouped = new Map<string, DailyBulkItem>();
  for (const market of ["NAS", "NYS", "AMS"]) for (const code of codes) {
    grouped.set(market + ":" + code, { market, code, name: code, candles: Array.from({ length: 120 }, (_, i) => ({
      date: String(20260000 + i), open: 10, high: 12, low: 9, close: 11, volume: 20, tradingValue: 220,
      fetchedAt: "2026-12-16T00:00:00.000Z",
    })) });
  }
  return grouped;
}
function baseline(requested: string[], grouped: Map<string, DailyBulkItem>) {
  return requested.flatMap(code => [...grouped.values()].filter(item => item.code === code).map(item => {
    const candles = item.candles.reverse();
    return { market: item.market, code, name: item.name, candles, metadata: {
      latestCandleDate: candles.at(-1)?.date ?? null,
      dataUpdatedAt: candles.reduce<string | null>((latest, candle) => !latest || candle.fetchedAt > latest ? candle.fetchedAt : latest, null),
      returnedCount: candles.length,
    } };
  }));
}
function indexedReduce(requested: string[], grouped: Map<string, DailyBulkItem>) {
  const byCode = new Map<string, DailyBulkItem[]>();
  for (const item of grouped.values()) {
    const matches = byCode.get(item.code);
    if (matches) matches.push(item);
    else byCode.set(item.code, [item]);
  }
  return requested.flatMap(code => (byCode.get(code) ?? []).map(item => {
    const candles = item.candles.reverse();
    return { market: item.market, code, name: item.name, candles, metadata: {
      latestCandleDate: candles.at(-1)?.date ?? null,
      dataUpdatedAt: candles.reduce<string | null>((latest, candle) => !latest || candle.fetchedAt > latest ? candle.fetchedAt : latest, null),
      returnedCount: candles.length,
    } };
  }));
}
assert.deepEqual(buildDailyCandleBulkItems(codes, fixture()), baseline(codes, fixture()));
assert.deepEqual(buildDailyCandleBulkItems(codes, fixture()), indexedReduce(codes, fixture()));
function measure(fn: typeof baseline) {
  const data = fixture(), start = performance.now();
  let count = 0;
  for (let i = 0; i < 30; i++) count += fn(codes, data).length;
  assert.equal(count, 9000);
  return Math.round(performance.now() - start);
}
const before: number[] = [], after: number[] = [], reduce: number[] = [];
for (let i = 0; i < 5; i++) {
  const order = i % 3 === 0 ? [baseline, indexedReduce, buildDailyCandleBulkItems]
    : i % 3 === 1 ? [buildDailyCandleBulkItems, baseline, indexedReduce]
      : [indexedReduce, buildDailyCandleBulkItems, baseline];
  for (const fn of order) {
    const elapsed = measure(fn);
    if (fn === baseline) before.push(elapsed);
    else if (fn === indexedReduce) reduce.push(elapsed);
    else after.push(elapsed);
  }
}
const median = (values: number[]) => values.sort((a, b) => a - b)[2];
console.log(JSON.stringify({ scanBaselineMs: median(before), indexedReduceMs: median(reduce), indexedLoopMs: median(after), codes: 100, groups: 300, candlesPerGroup: 120, iterations: 30, rounds: 5 }));
