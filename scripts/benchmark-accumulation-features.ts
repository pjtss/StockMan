import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { accumulationCandles } from "../lib/accumulation-test-fixtures";
import { ACCUMULATION_POLICY, calculateAccumulationFeatures, calculateEma, findRecentGoldenCross, validOhlcv, validTradingDate, type AccumulationCandle } from "../lib/accumulation-screener-core";

const symbols = 4820;
const template = accumulationCandles(120);
const histories = Array.from({ length: symbols }, (_, symbol) => template.map((candle, index) => {
  const shift = symbol / 1000;
  const close = candle.close + shift + (index % 7) / 100;
  return { ...candle, close, open: candle.open + shift, high: candle.high + shift + (index % 5) / 100, low: candle.low + shift, volume: candle.volume + (symbol % 31) * 3 + index % 11 };
}));

// Previous array-based implementation retained as a local parity baseline.
function legacy(candles: AccumulationCandle[]) {
  if (candles.length < ACCUMULATION_POLICY.minimumBars || candles.some((c, i) => !validOhlcv(c)
    || !validTradingDate(c.date) || (i > 0 && candles[i - 1].date >= c.date))) throw new Error("INVALID_CANDLES");
  const closes = candles.map(c => c.close), volumes = candles.map(c => c.volume);
  const ema9 = calculateEma(closes, 9), ema20 = calculateEma(closes, 20);
  const last = candles.length - 1;
  const volumeBaselines = Array.from({ length: 5 }, (_, offset) => {
    const end = last - 5 + offset;
    return volumes.slice(end - 19, end + 1).reduce((sum, value) => sum + value, 0) / 20;
  });
  const volume5 = calculateEma(volumes, 5);
  const obv: number[] = [], adl: number[] = [], ranges: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i], previous = candles[Math.max(0, i - 1)];
    obv.push((obv[i - 1] ?? 0) + (i ? Math.sign(c.close - previous.close) * c.volume : 0));
    adl.push((adl[i - 1] ?? 0) + (c.high === c.low ? 0 : (2 * c.close - c.low - c.high) / (c.high - c.low) * c.volume));
    ranges.push(Math.max(c.high - c.low, Math.abs(c.high - previous.close), Math.abs(c.low - previous.close)));
  }
  const current = candles[last];
  if (volumeBaselines[4] <= 0) throw new Error("ZERO_VOLUME_BASELINE");
  const atr20 = calculateEma(ranges, 20), atr5 = calculateEma(ranges, 5);
  let upVolume = 0, downVolume = 0, totalVolume = 0, absorbedVolume = 0, downDays = 0, elevatedDays = 0;
  for (let i = last - 4; i <= last; i++) {
    const c = candles[i];
    totalVolume += c.volume;
    if (c.close > candles[i - 1].close) upVolume += c.volume;
    if (c.close < candles[i - 1].close && c.volume > 0) {
      downVolume += c.volume; downDays++;
      if (c.high > c.low && (c.close - c.low) / (c.high - c.low) >= ACCUMULATION_POLICY.absorptionCloseLocation) absorbedVolume += c.volume;
    }
    if (volumeBaselines[i - (last - 4)] > 0 && c.volume / volumeBaselines[i - (last - 4)] >= ACCUMULATION_POLICY.elevatedVolumeRatio) elevatedDays++;
  }
  const cross = findRecentGoldenCross(ema9, ema20), recent20 = candles.slice(-20);
  const features = {
    obvChange20: obv[last] - obv[last - 20], adlChange20: adl[last] - adl[last - 20],
    rvol: current.volume / volumeBaselines[4], ema9: ema9[last], ema20: ema20[last],
    emaAligned: ema9[last] > ema20[last], recentGoldenCross: cross !== null,
    goldenCrossDate: cross === null ? null : candles[cross].date, closeAboveEma9: current.close > ema9[last],
    volumeBalance: upVolume + downVolume > 0 ? upVolume / (upVolume + downVolume) : 0,
    volumeExpansion5: volumeBaselines[0] > 0 ? volume5[last] / volumeBaselines[0] : 0,
    elevatedVolumeDays5: elevatedDays, downVolumeRatio: totalVolume > 0 ? downVolume / totalVolume : 0,
    downDays5: downDays, absorptionRatio5: downVolume > 0 ? absorbedVolume / downVolume : null,
    priceRange20: (Math.max(...recent20.map(c => c.high)) - Math.min(...recent20.map(c => c.low))) / current.close,
    atrPercent: atr20[last] / current.close,
    atrContraction: atr20[last - 5] > 0 ? atr5[last] / atr20[last - 5] : null,
    turnoverEma5: calculateEma(candles.map(c => c.close * c.volume), 5)[last],
  };
  if (Object.values(features).some(v => typeof v === "number" && !Number.isFinite(v))) throw new Error("NON_FINITE_FEATURE");
  return features;
}

const optimized = (candles: AccumulationCandle[]) => calculateAccumulationFeatures(candles);
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const expected = digest(histories.map(legacy));
assert.equal(digest(histories.map(optimized)), expected, "full accumulation feature output must match");

function measure(run: typeof legacy) {
  const started = performance.now();
  const result = histories.map(run);
  const elapsed = performance.now() - started;
  assert.equal(digest(result), expected);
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
const legacyMs = median(before), streamingMs = median(after);
console.log(JSON.stringify({
  node: process.version,
  symbols,
  barsPerSymbol: template.length,
  rounds: 7,
  legacyMs: Number(legacyMs.toFixed(2)),
  streamingMs: Number(streamingMs.toFixed(2)),
  improvementPercent: Number(((1 - streamingMs / legacyMs) * 100).toFixed(1)),
  sha256: expected,
  parity: true,
}, null, 2));
