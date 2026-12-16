import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { evaluateSixtyMinuteEma10, type HourCandle } from "../lib/daytrade-60m-confirmation";

const symbols = 4820;
const barsPerSymbol = 120;
const histories = Array.from({ length: symbols }, (_, symbol) => Array.from({ length: barsPerSymbol }, (_, index): HourCandle => ({
  date: `202612${String(Math.floor(index / 6) + 1).padStart(2, "0")}`,
  time: `${String(10 + index % 6).padStart(2, "0")}00`,
  close: 50 + symbol / 1000 + Math.sin(index / 5) * 4 + index / 20,
  observationCount: 60,
  updatedAt: "2026-12-16T21:00:00.000Z",
})));

function legacy(candles: HourCandle[]) {
  const ordered = candles.filter((bar) => Number.isFinite(bar.close) && bar.close > 0)
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  const latest = ordered.at(-1);
  const observationCount = latest?.observationCount ?? 0;
  if (ordered.length < 10) return { qualifies: false, status: "INSUFFICIENT_HISTORY" as const, close: latest?.close ?? null, ema10: null, signalDate: latest?.date ?? null, signalTime: latest?.time ?? null, dataUpdatedAt: latest?.updatedAt ?? null, candleCount: ordered.length, requiredCandleCount: 10, observationCount, usedBars: ordered };
  const usedBars = ordered.slice(-10);
  const values = ordered.map((bar) => bar.close);
  const k = 2 / 11;
  let ema10 = values[0];
  for (const close of values.slice(1)) ema10 = close * k + ema10 * (1 - k);
  const lastUsed = ordered.at(-1)!;
  const qualifies = lastUsed.close >= ema10;
  return { qualifies, status: qualifies ? "QUALIFIED" as const : "REJECTED" as const, close: lastUsed.close, ema10, signalDate: lastUsed.date, signalTime: lastUsed.time, dataUpdatedAt: lastUsed.updatedAt ?? null, candleCount: ordered.length, requiredCandleCount: 10, observationCount, usedBars };
}

const optimized = (candles: HourCandle[]) => evaluateSixtyMinuteEma10(candles, 10);
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const expected = digest(histories.map(legacy));
assert.equal(digest(histories.map(optimized)), expected, "full 60-minute confirmation output must match");

function measure(run: (candles: HourCandle[]) => unknown) {
  const started = performance.now();
  const results = histories.map(run);
  const elapsed = performance.now() - started;
  assert.equal(digest(results), expected);
  return elapsed;
}

measure(legacy);
measure(optimized);
const before: number[] = [], after: number[] = [];
for (let round = 0; round < 7; round++) {
  if (round % 2 === 0) {
    before.push(measure(legacy));
    after.push(measure(optimized));
  } else {
    after.push(measure(optimized));
    before.push(measure(legacy));
  }
}
const median = (samples: number[]) => samples.sort((left, right) => left - right)[3];
const legacyMs = median(before), fastPathMs = median(after);
console.log(JSON.stringify({
  node: process.version,
  symbols,
  barsPerSymbol,
  rounds: 7,
  legacyMs: Number(legacyMs.toFixed(2)),
  orderedFastPathMs: Number(fastPathMs.toFixed(2)),
  improvementPercent: Number(((1 - fastPathMs / legacyMs) * 100).toFixed(1)),
  sha256: expected,
  parity: true,
}, null, 2));
