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
assert.deepEqual(buildDailyCandleBulkItems(codes, fixture()), baseline(codes, fixture()));
function measure(fn: typeof baseline) {
  const data = fixture(), start = performance.now();
  let count = 0;
  for (let i = 0; i < 30; i++) count += fn(codes, data).length;
  assert.equal(count, 9000);
  return Math.round(performance.now() - start);
}
const before: number[] = [], after: number[] = [];
for (let i = 0; i < 5; i++) {
  if (i % 2) { after.push(measure(buildDailyCandleBulkItems)); before.push(measure(baseline)); }
  else { before.push(measure(baseline)); after.push(measure(buildDailyCandleBulkItems)); }
}
const median = (values: number[]) => values.sort((a, b) => a - b)[2];
console.log(JSON.stringify({ baselineMs: median(before), indexedMs: median(after), codes: 100, groups: 300, candlesPerGroup: 120, iterations: 30, rounds: 5 }));
