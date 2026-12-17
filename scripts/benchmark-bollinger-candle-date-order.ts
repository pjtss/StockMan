import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { calculateKrBollingerBands } from "../lib/kr-bollinger-band";
import { calculateBollingerBands } from "../lib/us-bollinger-band";
import type { OHLCVCandle } from "../lib/kis-chart";
import type { UsDailyCandle } from "../lib/kis-us-daily-price";

const series = Array.from({ length: 300 }, (_, instrument) => Array.from({ length: 120 }, (_, index) => {
  const timestamp = Date.UTC(2026, 11, 17) - index * 86_400_000;
  const date = new Date(timestamp).toISOString().slice(0, 10).replace(/-/g, "");
  const close = 35 + instrument / 8 + index * 0.04 + Math.sin(index * 0.27 + instrument) * 2.5;
  const candle = { date, open: close, high: close + 1.1, low: close - 1.2, close, volume: 8_000 + ((instrument * 31 + index * 17) % 9_000), raw: null };
  return candle;
}));

function legacy(rows: Array<{ date: string; close: number; low: number }>, period = 20, multiplier = 2) {
  const sorted = [...rows].filter(row => Number.isFinite(row.close) && row.close > 0).sort((left, right) => left.date.localeCompare(right.date));
  const points: Array<{ date: string; close: number; low: number; middle: number; upper: number; lower: number; distanceToLowerPercent: number; widthPercent: number; widthExpanding: boolean }> = [];
  for (let index = period - 1; index < sorted.length; index += 1) {
    const window = sorted.slice(index - period + 1, index + 1).map(row => row.close);
    const middle = window.reduce((sum, value) => sum + value, 0) / period;
    const deviation = Math.sqrt(window.reduce((sum, value) => sum + (value - middle) ** 2, 0) / period);
    const lower = middle - multiplier * deviation;
    const upper = middle + multiplier * deviation;
    const widthPercent = middle === 0 ? 0 : Number(((upper - lower) / Math.abs(middle) * 100).toFixed(4));
    const previous = points.at(-1);
    points.push({ date: sorted[index].date, close: sorted[index].close, low: sorted[index].low,
      middle: Number(middle.toFixed(6)), upper: Number(upper.toFixed(6)), lower: Number(lower.toFixed(6)),
      distanceToLowerPercent: lower === 0 ? 0 : Number(((sorted[index].close - lower) / Math.abs(lower) * 100).toFixed(4)),
      widthPercent, widthExpanding: previous ? widthPercent > previous.widthPercent : false });
  }
  return points;
}

function measure(run: typeof calculateUsAndKr) {
  const started = performance.now();
  let checksum = 0;
  for (let iteration = 0; iteration < 6; iteration += 1) {
    for (const candles of series) {
      const output = run(candles);
      checksum += output.us.length + output.kr.length + (output.us.at(-1)?.middle ?? 0) + (output.kr.at(-1)?.lower ?? 0);
    }
  }
  return { durationMs: performance.now() - started, checksum };
}

function calculateUsAndKr(candles: typeof series[number]) {
  const us = calculateBollingerBands(candles as UsDailyCandle[], 20, 2);
  const kr = calculateKrBollingerBands(candles as OHLCVCandle[], 20, 2);
  return { us, kr };
}
function previous(candles: typeof series[number]) {
  return { us: legacy(candles, 20, 2), kr: legacy(candles.filter(row => row.low > 0), 20, 2) };
}

for (const candles of series) assert.deepEqual(calculateUsAndKr(candles), previous(candles));
measure(previous); measure(calculateUsAndKr);
const before: number[] = [], after: number[] = [];
for (let round = 0; round < 7; round += 1) {
  const order = round % 2 ? [calculateUsAndKr, previous] : [previous, calculateUsAndKr];
  const measured = order.map(fn => measure(fn));
  assert.equal(measured[0].checksum, measured[1].checksum);
  for (let index = 0; index < order.length; index += 1) (order[index] === previous ? before : after).push(measured[index].durationMs);
}
const median = (values: number[]) => [...values].sort((left, right) => left - right)[Math.floor(values.length / 2)];
const beforeMs = median(before), afterMs = median(after);
console.log(JSON.stringify({ instruments: series.length, candlesPerInstrument: series[0].length, iterations: 6, rounds: 7,
  previousMedianMs: +beforeMs.toFixed(2), currentMedianMs: +afterMs.toFixed(2),
  improvementPercent: +((beforeMs - afterMs) / beforeMs * 100).toFixed(1), resultParity: true, synthetic: true }));
