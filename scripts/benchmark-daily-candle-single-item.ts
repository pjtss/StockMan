import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";

type Row = { candle_date: string; open: number; high: number; low: number; close: number; volume: number; trading_value: number | null; fetched_at: string | null };
type Candle = { date: string; open: number; high: number; low: number; close: number; volume: number; tradingValue: number; fetchedAt: string | null };
function fixture(): Row[] {
  return Array.from({ length: 300 }, (_, index) => ({
    candle_date: `2026${String(12 - Math.floor(index / 28)).padStart(2, "0")}${String(28 - (index % 28)).padStart(2, "0")}`,
    open: 10, high: index % 20 === 0 ? 10.5 : 12, low: 9, close: 11, volume: 100,
    trading_value: null,
    fetched_at: index % 37 === 0 ? null : `2026-12-${String(1 + (index % 16)).padStart(2, "0")}T00:00:00.000Z`,
  }));
}
function valid(candle: Candle) {
  return /^\d{8}$/.test(candle.date)
    && [candle.open, candle.high, candle.low, candle.close, candle.volume, candle.tradingValue].every(Number.isFinite)
    && Math.min(candle.open, candle.high, candle.low, candle.close) > 0
    && candle.volume >= 0
    && candle.high >= Math.max(candle.open, candle.low, candle.close)
    && candle.low <= Math.min(candle.open, candle.high, candle.close);
}
function twoPass(rows: Row[]) {
  const candles = rows.map(row => ({ date: String(row.candle_date), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume), tradingValue: Number(row.trading_value ?? Number(row.close) * Number(row.volume)), fetchedAt: row.fetched_at ? new Date(row.fetched_at).toISOString() : null })).filter(valid).reverse();
  const fetchedAt = rows.reduce<string | null>((latest, row) => {
    if (!row.fetched_at) return latest;
    const value = new Date(row.fetched_at).toISOString();
    return !latest || value > latest ? value : latest;
  }, null);
  return { candles, fetchedAt };
}
function fused(rows: Row[]) {
  const candles: Candle[] = [];
  let fetchedAt: string | null = null;
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index];
    const rowFetchedAt = row.fetched_at ? new Date(row.fetched_at).toISOString() : null;
    if (rowFetchedAt !== null && (fetchedAt === null || rowFetchedAt > fetchedAt)) fetchedAt = rowFetchedAt;
    const candle = { date: String(row.candle_date), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume), tradingValue: Number(row.trading_value ?? Number(row.close) * Number(row.volume)), fetchedAt: rowFetchedAt };
    if (valid(candle)) candles.push(candle);
  }
  return { candles, fetchedAt };
}
assert.deepEqual(fused(fixture()), twoPass(fixture()));
function measure(fn: (rows: Row[]) => unknown) {
  const rows = fixture();
  const started = performance.now();
  for (let i = 0; i < 300; i++) fn(rows);
  return performance.now() - started;
}
const baseline: number[] = [], onePass: number[] = [];
for (let round = 0; round < 9; round++) {
  const order = round % 2 === 0 ? [twoPass, fused] : [fused, twoPass];
  for (const fn of order) (fn === twoPass ? baseline : onePass).push(measure(fn));
}
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const baselineMs = median(baseline), onePassMs = median(onePass);
console.log(JSON.stringify({ twoPassMedianMs: +baselineMs.toFixed(2), fusedOnePassMedianMs: +onePassMs.toFixed(2), improvementPercent: +((baselineMs - onePassMs) / baselineMs * 100).toFixed(1), rows: 300, validRows: twoPass(fixture()).candles.length, iterations: 300, rounds: 9, synthetic: true }));
