import { describe, expect, it } from "vitest";
import { aggregateSixtyMinuteBars, evaluateSixtyMinuteEma10 } from "./daytrade-60m-confirmation";

const hourly = (closes: number[]) => closes.map((close, index) => ({ date: `2026120${Math.floor(index / 6) + 1}`, time: `${String(10 + index % 6).padStart(2, "0")}00`, close, observationCount: 60, updatedAt: "2026-12-03T01:00:00.000Z" }));

describe("day-trade 60-minute EMA(10) confirmation", () => {
  it("qualifies a latest completed 60-minute close at or above EMA(10)", () => {
    expect(evaluateSixtyMinuteEma10(hourly([10, 10, 10, 10, 10, 10, 10, 10, 10, 10.5]))).toMatchObject({ qualifies: true, status: "QUALIFIED", candleCount: 10 });
  });

  it("fails closed when fewer than ten hourly bars are available", () => {
    expect(evaluateSixtyMinuteEma10(hourly([10, 10, 10, 10, 10, 10, 10, 10, 10]))).toMatchObject({ qualifies: false, status: "INSUFFICIENT_HISTORY", candleCount: 9 });
  });

  it("rejects a latest hourly close below EMA(10)", () => {
    expect(evaluateSixtyMinuteEma10(hourly([12, 12, 12, 12, 12, 12, 12, 12, 12, 10]))).toMatchObject({ qualifies: false, status: "REJECTED", candleCount: 10 });
  });

  it("warms EMA(10) with all available completed bars while exposing the latest ten", () => {
    const candles = Array.from({ length: 20 }, (_, index) => ({
      date: `202612${String(index + 1).padStart(2, "0")}`,
      time: "1000",
      close: index < 10 ? 100 : 120,
      observationCount: 60,
      updatedAt: null,
    }));
    const result = evaluateSixtyMinuteEma10(candles);

    expect(result.candleCount).toBe(20);
    expect(result.usedBars).toHaveLength(10);
    expect(result.ema10).toBeGreaterThan(100);
    expect(result.close).toBe(120);
  });

  it("forms fully observed KRX hours and excludes the partial closing segment", () => {
    const observations = [] as Array<{ date: string; localTime: string; price: number; updatedAt: string }>;
    for (const date of ["20261201", "20261202"]) {
      for (let minute = 9 * 60; minute < 15 * 60 + 30; minute += 1) {
        observations.push({ date, localTime: `${String(Math.floor(minute / 60)).padStart(2, "0")}${String(minute % 60).padStart(2, "0")}`, price: 100 + minute / 1000, updatedAt: "2026-12-02T06:00:00.000Z" });
      }
    }
    const bars = aggregateSixtyMinuteBars({ market: "KR", observations, sessionDateNow: "20261203", localMinuteNow: 12 * 60 });
    expect(bars).toHaveLength(12);
    expect(bars.every((bar) => bar.observationCount === 60)).toBe(true);
    expect(bars.at(-1)?.time).toBe("1500");
  });

  it("ignores a still-forming current-session hour", () => {
    const observations = Array.from({ length: 60 }, (_, index) => ({ date: "20261203", localTime: `${String(10 + Math.floor(index / 60)).padStart(2, "0")}${String(index % 60).padStart(2, "0")}`, price: 100, updatedAt: "2026-12-03T02:00:00.000Z" }));
    const bars = aggregateSixtyMinuteBars({ market: "KR", observations, sessionDateNow: "20261203", localMinuteNow: 10 * 60 + 30 });
    expect(bars).toHaveLength(0);
  });
});
