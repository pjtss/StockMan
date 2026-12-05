import { describe, expect, it } from "vitest";
import { buildWalkForwardRanges, compareProfitableWinRateCandidates, isWalkForwardPromotable, wilsonLowerBound } from "./walkforward-daytrade-utils.mjs";

describe("walk-forward evaluation policy", () => {
  it("creates chronological train, validation, and final-test windows", () => {
    const dates = Array.from({ length: 100 }, (_, index) => String(index).padStart(8, "0"));
    const ranges = buildWalkForwardRanges(dates);
    expect(ranges.train.to).toBe(ranges.validation.from);
    expect(ranges.validation.to).toBe(ranges.finalTest.from);
    expect(ranges.train.from).toBe(dates[35]);
    expect(ranges.finalTest.to).toBeNull();
    expect(ranges.splitDates.finalTestThrough).toBe(dates.at(-1));
  });

  it("rejects an out-of-order dataset even when every date has the expected shape", () => {
    const dates = Array.from({ length: 40 }, (_, index) => new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10).replace(/-/g, ""));
    [dates[4], dates[5]] = [dates[5], dates[4]];
    expect(() => buildWalkForwardRanges(dates)).toThrow("INVALID_OR_UNSORTED_MARKET_DATES");
  });

  it("rejects too little history and never promotes stale or weak results", () => {
    expect(() => buildWalkForwardRanges(Array.from({ length: 39 }, (_, index) => String(index)))).toThrow("INSUFFICIENT_MARKET_HISTORY_FOR_TIME_SPLITS");
    expect(() => buildWalkForwardRanges([])).toThrow("INSUFFICIENT_MARKET_HISTORY_FOR_TIME_SPLITS");
    const sample = { signals: 200, wins: 130, averageReturn: 0.001 };
    expect(wilsonLowerBound(sample.wins, sample.signals)).toBeGreaterThan(0.51);
    const stressed = { ...sample, averageReturn: 0.0001 };
    expect(isWalkForwardPromotable(sample, "CURRENT_ENOUGH_FOR_RESEARCH", 100, 0.51, stressed)).toBe(true);
    expect(isWalkForwardPromotable(sample, "STALE_DATA")).toBe(false);
    expect(isWalkForwardPromotable(sample, "CURRENT_ENOUGH_FOR_RESEARCH")).toBe(false);
    expect(isWalkForwardPromotable(sample, "CURRENT_ENOUGH_FOR_RESEARCH", 100, 0.51, { ...stressed, averageReturn: 0 })).toBe(false);
    expect(isWalkForwardPromotable(sample, "CURRENT_ENOUGH_FOR_RESEARCH", 100, 0.51, { ...stressed, signals: 99 })).toBe(false);
    expect(isWalkForwardPromotable(sample, "CURRENT_ENOUGH_FOR_RESEARCH", 100, 0.51, { ...stressed, signals: 201 })).toBe(false);
    expect(isWalkForwardPromotable({ ...sample, wins: 201 }, "CURRENT_ENOUGH_FOR_RESEARCH", 100, 0.51, stressed)).toBe(false);
    expect(isWalkForwardPromotable({ ...sample, signals: 0, wins: 0 }, "CURRENT_ENOUGH_FOR_RESEARCH", 0, 0, { signals: 0, wins: 0, averageReturn: 1 })).toBe(false);
    expect(isWalkForwardPromotable({ ...sample, averageReturn: 0 }, "CURRENT_ENOUGH_FOR_RESEARCH", 100, 0.51, stressed)).toBe(false);
  });

  it("ranks profitable candidates by conservative win-rate evidence before expectancy", () => {
    const highWinRate = { signals: 100, wins: 70, averageReturn: 0.0001 };
    const lowerWinRate = { signals: 100, wins: 65, averageReturn: 0.01 };
    expect(compareProfitableWinRateCandidates(highWinRate, lowerWinRate)).toBeLessThan(0);
    expect(compareProfitableWinRateCandidates(
      { signals: 100, wins: 65, averageReturn: 0.002 },
      { signals: 100, wins: 65, averageReturn: 0.001 },
    )).toBeLessThan(0);
  });
});
