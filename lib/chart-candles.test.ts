import { describe, expect, it } from "vitest";
import { normalizeOHLCVCandles } from "./chart-candles";
import type { OHLCVCandle } from "./kis-chart";

const candle = (date: string, close = 10): OHLCVCandle => ({ date, open: close, high: close + 1, low: close - 1, close, volume: 20 });

describe("chart candle normalization", () => {
  it("copies ordered candles and preserves optional metadata", () => {
    const input = [{ ...candle("20260101"), tradingValue: 123 }, candle("20260102")];
    const result = normalizeOHLCVCandles(input);
    expect(result).toEqual(input);
    expect(result[0]).not.toBe(input[0]);
  });
  it("keeps the last valid duplicate and sorts mixed date lengths", () => {
    const input = [candle("20260102120000"), candle("20260101"), candle("20260101", 12),
      candle("20260101", NaN), candle("bad"), candle("20260102")];
    expect(normalizeOHLCVCandles(input).map(c => [c.date, c.close]))
      .toEqual([["20260101", 12], ["20260102", 10], ["20260102120000", 10]]);
    expect(input[0].date).toBe("20260102120000");
  });
  it("sorts fixed-width numeric timestamps by chronological code-unit order", () => {
    const input = [candle("20261217153000"), candle("20261217"), candle("20261217090000")];
    expect(normalizeOHLCVCandles(input).map(({ date }) => date))
      .toEqual(["20261217", "20261217090000", "20261217153000"]);
  });
  it("rejects invalid prices and accepts numeric input consistently", () => {
    const input = [candle("20260101", -1), { ...candle("20260102"), high: 1 },
      { ...candle("20260103"), volume: Infinity }, { ...candle("20260104"), close: "10" as unknown as number }];
    expect(normalizeOHLCVCandles(input)).toEqual([{ ...input[3], close: 10 }]);
  });
  it("matches date sorting and last-write semantics across mixed sequences", () => {
    let seed = 42;
    for (let round = 0; round < 100; round++) {
      const input = Array.from({ length: 100 }, (_, i) => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return candle(String(20260000 + seed % 40) + (i % 3 ? "" : "120000"), i + 2);
      });
      const expected = Array.from(new Map(input.map(c => [c.date, { ...c }])).values())
        .sort((a, b) => a.date.localeCompare(b.date));
      expect(normalizeOHLCVCandles(input)).toEqual(expected);
    }
  });
});
