import { describe, expect, it } from "vitest";
import { calculateIntradayRvol } from "@/lib/intraday-rvol-ema10";
import { aggregateSixtyMinuteBars, evaluateSixtyMinuteEma10 } from "@/lib/daytrade-60m-confirmation";

describe("intraday RVOL EMA10 scan", () => {
  it("uses completed session-aligned sixty-minute bars and sums minute volume", () => {
    const observations = Array.from({ length: 120 }, (_, index) => ({ date: "20261202", localTime: `${String(9 + Math.floor(index / 60)).padStart(2, "0")}${String(index % 60).padStart(2, "0")}`, price: 100 + Math.floor(index / 60), volume: 2, updatedAt: "2026-12-02T06:00:00.000Z" }));
    const bars = aggregateSixtyMinuteBars({ market: "KR", observations, sessionDateNow: "20261203", localMinuteNow: 12 * 60 });
    expect(bars).toHaveLength(2);
    expect(bars.map((bar) => bar.volume)).toEqual([120, 120]);
    expect(bars.map((bar) => bar.time)).toEqual(["1000", "1100"]);
  });

  it("requires eleven complete bars and calculates RVOL against the prior ten", () => {
    const bars = Array.from({ length: 11 }, (_, index) => ({ date: `202612${String(index + 1).padStart(2, "0")}`, time: "1000", close: 100, volume: index === 10 ? 20 : 10, observationCount: 60, updatedAt: "2026-12-03T00:00:00.000Z" }));
    const calculated = calculateIntradayRvol(bars);
    expect(calculated?.averageVolume).toBe(10);
    expect(calculated?.rvol).toBe(2);
    expect(evaluateSixtyMinuteEma10(bars, 11)).toMatchObject({ qualifies: true, ema10: 100 });
    expect(calculateIntradayRvol(bars.slice(0, 10))).toBeNull();
  });

  it("fails closed when volume is missing or the prior volume average is zero", () => {
    const missing = Array.from({ length: 11 }, (_, index) => ({ date: `202612${String(index + 1).padStart(2, "0")}`, time: "1000", close: 100, volume: index === 3 ? null : 10, observationCount: 60, updatedAt: null }));
    expect(calculateIntradayRvol(missing)).toBeNull();
    const zeroAverage = Array.from({ length: 11 }, (_, index) => ({ date: `202612${String(index + 1).padStart(2, "0")}`, time: "1000", close: 100, volume: index === 10 ? 20 : 0, observationCount: 60, updatedAt: null }));
    expect(calculateIntradayRvol(zeroAverage)).toBeNull();
  });
});
