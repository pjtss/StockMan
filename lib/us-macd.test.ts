import { describe, expect, it } from "vitest";
import { calculateMacd, latestMacd } from "./us-macd";

describe("daily MACD", () => {
  it("calculates MACD and signal for enough candles", () => {
    const candles = Array.from({ length: 40 }, (_, i) => ({ date: `20260${String(i + 1).padStart(2, "0")}`, close: 10 + i }));
    const points = calculateMacd(candles);
    expect(points).toHaveLength(40);
    expect(latestMacd(candles)?.bullish).toBe(true);
    expect(points.at(-1)!.histogram).toBeGreaterThan(0);
  });
  it("requires fast period to be lower than slow period", () => expect(() => calculateMacd([{ date: "1", close: 1 }], 26, 12, 9)).toThrow());
});

it("matches full-series MACD and cross flags for varied histories", () => {
  for (const count of [0, 1, 2, 25, 26, 40, 140]) {
    const rows = Array.from({ length: count }, (_, i) => ({
      date: String(i).padStart(5, "0"), close: i % 19 ? 100 + Math.sin(i * 0.7) * 10 : 0,
    })).reverse();
    for (const [fast, slow, signal] of [[1, 2, 1], [3, 7, 4], [12, 26, 9]]) {
      const points = calculateMacd(rows, fast, slow, signal);
      const current = points.at(-1), previous = points.at(-2);
      const expected = current ? {
        ...current,
        goldenCross: Boolean(previous && previous.macd <= previous.signal && current.macd > current.signal),
        deathCross: Boolean(previous && previous.macd >= previous.signal && current.macd < current.signal),
        histogramIncreasing: Boolean(previous && current.histogram > previous.histogram),
        bullish: current.macd > current.signal,
      } : null;
      expect(latestMacd(rows, fast, slow, signal)).toEqual(expected);
    }
  }
  expect(() => latestMacd([], 26, 12)).toThrow();
});
