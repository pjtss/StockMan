import { describe, expect, it } from "vitest";
import { calculateObvAdlSignal, type IndicatorCandle } from "./daily-obv-adl-filter";

describe("daily OBV/ADL signal filter", () => {
  it("calculates both signals and identifies sustained strength", () => {
    const candles = Array.from({ length: 24 }, (_, index) => ({
      date: `202608${String(index + 1).padStart(2, "0")}`,
      close: 100 + index * 2,
      high: 103 + index * 2,
      low: 90,
      volume: 1000 + index * 100,
    }));
    const result = calculateObvAdlSignal(candles, 9, 9);
    expect(result.ready).toBe(true);
    expect(result.obvAboveSignal).toBe(true);
    expect(result.adlAboveSignal).toBe(true);
    expect(result.obv).toBeGreaterThan(result.obvSignal);
    expect(result.adl).toBeGreaterThan(result.adlSignal);
  });

  it("does not mark a short series ready", () => {
    const result = calculateObvAdlSignal([{ date: "20260801", close: 100, high: 101, low: 99, volume: 1000 }], 9, 9);
    expect(result.ready).toBe(false);
    expect(result.obvAboveSignal).toBe(false);
    expect(result.adlAboveSignal).toBe(false);
  });
});

function ema(values: number[], period: number) {
  const alpha = 2 / (period + 1);
  return values.reduce<number[]>((out, value, index) => {
    out.push(index === 0 ? value : value * alpha + out[index - 1] * (1 - alpha));
    return out;
  }, []);
}

function referenceObvAdlSignal(candles: IndicatorCandle[], obvPeriod = 9, adlPeriod = 9) {
  const rows = [...candles].filter((row) => Number.isFinite(row.close) && row.close > 0).sort((a, b) => a.date.localeCompare(b.date));
  if (rows.length < Math.max(obvPeriod, adlPeriod) + 1) return { ready: false, obv: null, obvSignal: null, adl: null, adlSignal: null, obvAboveSignal: false, adlAboveSignal: false };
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
  const obvSignal = ema(obv, obvPeriod).at(-1) ?? 0;
  const adlSignal = ema(adl, adlPeriod).at(-1) ?? 0;
  return { ready: true, obv: obvLatest, obvSignal, adl: adlLatest, adlSignal, obvAboveSignal: obvLatest > obvSignal, adlAboveSignal: adlLatest > adlSignal };
}


it("matches the original calculation for varied and unsorted candles", () => {
  for (const size of [0, 1, 9, 10, 24, 250]) {
    const candles = Array.from({ length: size }, (_, i) => ({
      date: String(i).padStart(6, "0"),
      close: i % 19 === 0 ? NaN : 100 + Math.sin(i * 0.7) * 8,
      high: i % 7 ? 115 : undefined,
      low: i % 11 ? 90 : undefined,
      volume: i % 13 ? 1000 + i : undefined,
    })).reverse();
    const original = [...candles];
    for (const [obv, adl] of [[1, 1], [3, 9], [9, 9], [20, 5]]) {
      expect(calculateObvAdlSignal(candles, obv, adl)).toEqual(referenceObvAdlSignal(candles, obv, adl));
    }
    expect(candles).toEqual(original);
  }
});

it("preserves stable ordering for duplicate dates in descending and mixed input", () => {
  const duplicate = { date: "20261110", close: 110, high: 112, low: 108, volume: 50 };
  for (const candles of [
    [{ date: "20261112", close: 112 }, duplicate, { ...duplicate, close: 109 }, { date: "20261109", close: 109 }],
    [{ date: "20261112", close: 112 }, { ...duplicate }, { ...duplicate, close: 109 }, { date: "20261109", close: 109 }],
  ]) {
    expect(calculateObvAdlSignal(candles)).toEqual(referenceObvAdlSignal(candles));
  }
});
