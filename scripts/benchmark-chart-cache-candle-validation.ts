import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { normalizeOHLCVCandles } from "../lib/chart-candles";
import type { OHLCVCandle } from "../lib/kis-chart";
import { isValidCompactCalendarDate } from "../lib/calendar-date-quality.mjs";

type Input = Record<string, unknown>;
const rows: Input[] = Array.from({ length: 120 }, (_, index) => ({
  date: `20261217${String(9 + Math.floor(index / 60)).padStart(2, "0")}${String(index % 60).padStart(2, "0")}00`,
  open: index % 12 === 0 ? "100" : 100,
  high: 105,
  low: 98,
  close: 102,
  volume: index % 11 === 0 ? "50" : 50,
  ...(index % 17 === 0 ? { invalid: true } : {}),
}));

function readFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "" || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) return null;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function previous(input: Input[]) {
  const projected = input.flatMap((candle): OHLCVCandle[] => {
    if (typeof candle.date !== "string") return [];
    const date = candle.date;
    if (/^\d{8}$/.test(date)) {
      if (!isValidCompactCalendarDate(date)) return [];
    } else if (/^\d{14}$/.test(date) && isValidCompactCalendarDate(date.slice(0, 8))) {
      const time = date.slice(8);
      if (Number(time.slice(0, 2)) > 23 || Number(time.slice(2, 4)) > 59 || Number(time.slice(4, 6)) > 59) return [];
    } else return [];
    const open = readFiniteNumber(candle.open), high = readFiniteNumber(candle.high), low = readFiniteNumber(candle.low);
    const close = readFiniteNumber(candle.close), volume = readFiniteNumber(candle.volume);
    if (open === null || high === null || low === null || close === null || volume === null
      || open <= 0 || high <= 0 || low <= 0 || close <= 0 || volume < 0
      || high < Math.max(open, low, close) || low > Math.min(open, high, close)) return [];
    return [{ ...candle, date, open, high, low, close, volume } as OHLCVCandle];
  });
  return normalizeOHLCVCandles(projected);
}

function singlePass(input: Input[]) {
  const projected: OHLCVCandle[] = [];
  for (const candle of input) {
    if (typeof candle.date !== "string") continue;
    const date = candle.date;
    if (/^\d{8}$/.test(date)) {
      if (!isValidCompactCalendarDate(date)) continue;
    } else if (/^\d{14}$/.test(date) && isValidCompactCalendarDate(date.slice(0, 8))) {
      const time = date.slice(8);
      if (Number(time.slice(0, 2)) > 23 || Number(time.slice(2, 4)) > 59 || Number(time.slice(4, 6)) > 59) continue;
    } else continue;
    const open = readFiniteNumber(candle.open), high = readFiniteNumber(candle.high), low = readFiniteNumber(candle.low);
    const close = readFiniteNumber(candle.close), volume = readFiniteNumber(candle.volume);
    if (open === null || high === null || low === null || close === null || volume === null
      || open <= 0 || high <= 0 || low <= 0 || close <= 0 || volume < 0
      || high < Math.max(open, low, close) || low > Math.min(open, high, close)) continue;
    projected.push({ ...candle, date, open, high, low, close, volume } as OHLCVCandle);
  }
  return normalizeOHLCVCandles(projected);
}

assert.deepEqual(singlePass(rows), previous(rows));
function measure(fn: (input: Input[]) => OHLCVCandle[]) {
  const started = performance.now();
  let checksum = 0;
  for (let iteration = 0; iteration < 5_000; iteration++) checksum += fn(rows).length;
  return { durationMs: performance.now() - started, checksum };
}
const before: number[] = [], after: number[] = [];
for (let round = 0; round < 9; round++) {
  const order = round % 2 ? [singlePass, previous] : [previous, singlePass];
  const measured = order.map(measure);
  assert.equal(measured[0].checksum, measured[1].checksum);
  for (let index = 0; index < order.length; index++) (order[index] === previous ? before : after).push(measured[index].durationMs);
}
const median = (values: number[]) => [...values].sort((left, right) => left - right)[4];
const beforeMs = median(before), afterMs = median(after);
console.log(JSON.stringify({ rows: rows.length, iterations: 5_000, rounds: 9, flatMapMedianMs: +beforeMs.toFixed(2), loopMedianMs: +afterMs.toFixed(2), improvementPercent: +((beforeMs - afterMs) / beforeMs * 100).toFixed(1), arraysAllocated: "~121 per batch -> 1", outputParity: true, synthetic: true }));
