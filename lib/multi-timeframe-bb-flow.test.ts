import { describe, expect, it } from "vitest";
import { calculateLatestFlowEmaSignals, type FlowSignalCandle } from "./multi-timeframe-bb-flow";

function legacy(rows: FlowSignalCandle[], period = 9) {
  let obv = 0;
  const obvRows = rows.map((row, index) => {
    if (index) obv += row.close > rows[index - 1].close ? row.volume : row.close < rows[index - 1].close ? -row.volume : 0;
    return obv;
  });
  let adl = 0;
  const adlRows = rows.map(row => {
    const range = row.high - row.low;
    adl += range > 0 ? (((row.close - row.low) - (row.high - row.close)) / range) * row.volume : 0;
    return adl;
  });
  const ema = (values: number[]) => {
    const alpha = 2 / (period + 1);
    return values.reduce<number[]>((result, value, index) => {
      result.push(index ? value * alpha + result[index - 1] * (1 - alpha) : value);
      return result;
    }, []);
  };
  const obvSignal = ema(obvRows), adlSignal = ema(adlRows);
  return {
    obvSignal: obvSignal.at(-1), previousObvSignal: obvSignal.at(-2),
    adlSignal: adlSignal.at(-1), previousAdlSignal: adlSignal.at(-2),
  };
}

describe("streaming latest OBV/ADL EMA", () => {
  it("matches the existing full-array calculation across short and long histories", () => {
    for (let length = 0; length <= 500; length++) {
      const rows = Array.from({ length }, (_, index) => {
        const close = 80 + Math.sin(index / 5) * 8 + index / 17;
        return {
          close: index % 13 === 0 ? close - 0.5 : close,
          high: close + 1 + index % 4,
          low: index % 17 === 0 ? close : close - 2 - index % 3,
          volume: 100 + index * 7,
        };
      });
      expect(calculateLatestFlowEmaSignals(rows)).toEqual(legacy(rows));
    }
  });

  it("preserves the existing zero range and flat close behavior", () => {
    const rows: FlowSignalCandle[] = [
      { close: 10, high: 10, low: 10, volume: 100 },
      { close: 10, high: 12, low: 9, volume: 200 },
      { close: 11, high: 12, low: 9, volume: 300 },
    ];
    expect(calculateLatestFlowEmaSignals(rows)).toEqual(legacy(rows));
  });
});
