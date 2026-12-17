import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { calculateObvAdlSignal, type IndicatorCandle } from "../lib/daily-obv-adl-filter";

const series = Array.from({ length: 300 }, (_, instrument) => Array.from({ length: 120 }, (_, index) => {
  const day = new Date(Date.UTC(2026, 11, 17 - index)).toISOString().slice(0, 10).replace(/-/g, "");
  const close = 50 + instrument / 10 + index * 0.03 + Math.sin(index * 0.31 + instrument) * 2;
  return { date: day, close, high: close + 1 + (index % 4) / 10, low: close - 1 - (index % 3) / 10, volume: 10_000 + ((index * 37 + instrument * 13) % 5_000) };
}));

function ema(values: number[], period: number) {
  const alpha = 2 / (period + 1);
  return values.reduce<number[]>((out, value, index) => {
    out.push(index === 0 ? value : value * alpha + out[index - 1] * (1 - alpha));
    return out;
  }, []);
}

function previous(candles: IndicatorCandle[]) {
  const rows = candles.filter((row) => Number.isFinite(row.close) && row.close > 0).sort((left, right) => left.date.localeCompare(right.date));
  if (rows.length < 10) return { ready: false, obv: null, obvSignal: null, adl: null, adlSignal: null, obvAboveSignal: false, adlAboveSignal: false };
  let obvValue = 0;
  const obv = rows.map((row, index) => {
    if (index > 0) {
      const volume = Number.isFinite(row.volume) ? Number(row.volume) : 0;
      if (row.close > rows[index - 1].close) obvValue += volume;
      else if (row.close < rows[index - 1].close) obvValue -= volume;
    }
    return obvValue;
  });
  let adlValue = 0;
  const adl = rows.map((row) => {
    const high = Number.isFinite(row.high) ? Number(row.high) : row.close;
    const low = Number.isFinite(row.low) ? Number(row.low) : row.close;
    const volume = Number.isFinite(row.volume) ? Number(row.volume) : 0;
    const range = high - low;
    adlValue += (range === 0 ? 0 : ((row.close - low) - (high - row.close)) / range) * volume;
    return adlValue;
  });
  const obvLatest = obv.at(-1) ?? 0;
  const adlLatest = adl.at(-1) ?? 0;
  const obvSignal = ema(obv, 9).at(-1) ?? 0;
  const adlSignal = ema(adl, 9).at(-1) ?? 0;
  return { ready: true, obv: obvLatest, obvSignal, adl: adlLatest, adlSignal, obvAboveSignal: obvLatest > obvSignal, adlAboveSignal: adlLatest > adlSignal };
}

for (const candles of series) assert.deepEqual(calculateObvAdlSignal(candles), previous(candles));

function measure(run: (candles: IndicatorCandle[]) => ReturnType<typeof previous>) {
  const started = performance.now();
  let checksum = 0;
  for (let iteration = 0; iteration < 12; iteration++) {
    for (const candles of series) {
      const result = run(candles);
      checksum += Number(result.ready) + Number(result.obvAboveSignal) + Number(result.adlAboveSignal) + Number(result.obv ?? 0) / 1e9;
    }
  }
  return { durationMs: performance.now() - started, checksum };
}

measure(previous); measure(calculateObvAdlSignal);
const before: number[] = [], after: number[] = [];
for (let round = 0; round < 9; round++) {
  const order = round % 2 ? [calculateObvAdlSignal, previous] : [previous, calculateObvAdlSignal];
  const measured = order.map((fn) => measure(fn));
  assert.equal(measured[0].checksum, measured[1].checksum);
  for (let index = 0; index < order.length; index++) (order[index] === previous ? before : after).push(measured[index].durationMs);
}
const median = (values: number[]) => [...values].sort((left, right) => left - right)[4];
const beforeMs = median(before), afterMs = median(after);
console.log(JSON.stringify({ instruments: series.length, candlesPerInstrument: series[0].length, iterations: 12, rounds: 9, previousMedianMs: +beforeMs.toFixed(2), currentMedianMs: +afterMs.toFixed(2), improvementPercent: +((beforeMs - afterMs) / beforeMs * 100).toFixed(1), resultParity: true, synthetic: true }));
