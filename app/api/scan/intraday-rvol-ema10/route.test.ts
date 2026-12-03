import { describe, expect, it } from "vitest";
import { calculateDailyRvol } from "@/lib/intraday-rvol-ema10";
import { aggregateSixtyMinuteBars, evaluateSixtyMinuteEma10 } from "@/lib/daytrade-60m-confirmation";

describe("daily RVOL and 60-minute EMA10 scan", () => {
  it("uses completed session-aligned sixty-minute bars and sums minute volume", () => {
    const observations = Array.from({ length: 120 }, (_, index) => ({ date: "20261202", localTime: `${String(9 + Math.floor(index / 60)).padStart(2, "0")}${String(index % 60).padStart(2, "0")}`, price: 100 + Math.floor(index / 60), volume: 2, updatedAt: "2026-12-02T06:00:00.000Z" }));
    const bars = aggregateSixtyMinuteBars({ market: "KR", observations, sessionDateNow: "20261203", localMinuteNow: 12 * 60 });
    expect(bars).toHaveLength(2);
    expect(bars.map((bar) => bar.volume)).toEqual([120, 120]);
    expect(bars.map((bar) => bar.time)).toEqual(["1000", "1100"]);
  });

  it("calculates daily RVOL against the prior twenty daily candles", () => {
    const candles = Array.from({ length: 21 }, (_, index) => ({ date: `202612${String(index + 1).padStart(2, "0")}`, volume: index === 20 ? 200 : 100, updatedAt: null }));
    const calculated = calculateDailyRvol(candles);
    expect(calculated?.averageVolume).toBe(100);
    expect(calculated?.rvol).toBe(2);
    expect(calculateDailyRvol(candles.slice(0, 20))).toBeNull();
  });

  it("applies EMA10 only to completed 60-minute closes with ten bars of history", () => {
    const bars = Array.from({ length: 10 }, (_, index) => ({ date: `202612${String(index + 1).padStart(2, "0")}`, time: "1000", close: 100, volume: 1, observationCount: 60, updatedAt: null }));
    expect(evaluateSixtyMinuteEma10(bars, 10)).toMatchObject({ qualifies: true, ema10: 100 });
    expect(evaluateSixtyMinuteEma10(bars.slice(0, 9), 10).qualifies).toBe(false);
    expect(evaluateSixtyMinuteEma10([...bars.slice(0, 9), { ...bars[9], close: 99 }], 10).qualifies).toBe(false);
  });

  it("fails closed when daily volume history or average is unusable", () => {
    const missingHistory = Array.from({ length: 21 }, (_, index) => ({ date: `202612${String(index + 1).padStart(2, "0")}`, volume: index === 3 ? Number.NaN : 10, updatedAt: null }));
    expect(calculateDailyRvol(missingHistory)).toBeNull();
    const zeroAverage = Array.from({ length: 21 }, (_, index) => ({ date: `202612${String(index + 1).padStart(2, "0")}`, volume: index === 20 ? 20 : 0, updatedAt: null }));
    expect(calculateDailyRvol(zeroAverage)).toBeNull();
  });
});
