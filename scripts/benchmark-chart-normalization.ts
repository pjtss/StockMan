import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { normalizeOHLCVCandles } from "../lib/chart-candles";
import type { OHLCVCandle } from "../lib/kis-chart";

// Previous implementation, retained for a reproducible comparison.
function baseline(candles: OHLCVCandle[]) {
  return Array.from(new Map(candles.filter(c =>
    /^\d{8}(?:\d{6})?$/.test(c.date) &&
    [c.open, c.high, c.low, c.close, c.volume].every(v => Number.isFinite(Number(v))) &&
    Number(c.open) >= 0 && Number(c.high) >= 0 && Number(c.low) >= 0 && Number(c.close) >= 0 && Number(c.volume) >= 0 &&
    Number(c.high) >= Math.max(Number(c.open), Number(c.close), Number(c.low)) &&
    Number(c.low) <= Math.min(Number(c.open), Number(c.close), Number(c.high))
  ).map(c => [c.date, { ...c, open: Number(c.open), high: Number(c.high), low: Number(c.low), close: Number(c.close), volume: Number(c.volume) }] as const)).values())
    .sort((a, b) => a.date.localeCompare(b.date));
}
const candles = Array.from({ length: 5000 }, (_, i) => ({
  date: String(20000000 + i), open: 10, high: 12, low: 9, close: 11, volume: 100,
}));
for (const sample of [candles, [...candles].reverse(), [...candles, candles[0]]]) {
  assert.deepEqual(normalizeOHLCVCandles(sample), baseline(sample));
}
function measure(fn: typeof baseline) {
  const start = performance.now();
  let checksum = 0;
  for (let i = 0; i < 300; i++) {
    const result = fn(candles);
    checksum += result.length + result.at(-1)!.close;
  }
  return { ms: Math.round(performance.now() - start), checksum };
}
measure(baseline); measure(normalizeOHLCVCandles);
const before: number[] = [], after: number[] = [];
for (let i = 0; i < 5; i++) {
  const first = measure(i % 2 ? normalizeOHLCVCandles : baseline);
  const second = measure(i % 2 ? baseline : normalizeOHLCVCandles);
  assert.equal(first.checksum, second.checksum);
  before.push((i % 2 ? second : first).ms);
  after.push((i % 2 ? first : second).ms);
}
const median = (values: number[]) => values.sort((a, b) => a - b)[2];
console.log(JSON.stringify({ baselineMs: median(before), optimizedMs: median(after), candles: 5000, iterations: 300, rounds: 5 }));
