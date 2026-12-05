import { describe, expect, it } from "vitest";
import { evaluateDayTradeSignal } from "./daytrade-signal";

const makeCandles = (closes: number[], volumes: number[] = []) => closes.map((close, index) => ({ date: `202609${String(index + 1).padStart(2, "0")}`, open: close - 0.5, high: close + 0.5, low: close - 1, close, volume: volumes[index] ?? 100 }));

describe("daytrade signal", () => {
  it("requires a complete daily confirmation set", () => {
    const result = evaluateDayTradeSignal(makeCandles(Array.from({ length: 40 }, (_, index) => 100 + index), Array.from({ length: 39 }, () => 100).concat(250)));
    expect(result.qualifies).toBe(true);
    expect(result.entryReference).toBeNull();
    expect(result.warnings).toContain("NEXT_SESSION_OPEN_REQUIRED");
    expect(result.reasons).toEqual(expect.arrayContaining(["CLOSE_ABOVE_EMA9", "EMA9_ABOVE_EMA20", "RVOL_CONFIRMED", "OBV_RISING", "ADL_RISING"]));
  });
  it("applies the scalp RVOL floor at exactly two times prior twenty-day volume", () => {
    const rows = makeCandles(Array.from({ length: 40 }, (_, index) => 100 + index), Array.from({ length: 39 }, () => 100).concat(200));
    const atThreshold = evaluateDayTradeSignal(rows, { minRvol: 2 });
    const belowThreshold = evaluateDayTradeSignal(rows.map((row, index) => index === 39 ? { ...row, volume: 199 } : row), { minRvol: 2 });
    expect(atThreshold.indicators.rvol).toBe(2);
    expect(atThreshold.qualifies).toBe(true);
    expect(belowThreshold.indicators.rvol).toBeCloseTo(1.99);
    expect(belowThreshold.qualifies).toBe(false);
    expect(belowThreshold.warnings).toContain("RVOL_BELOW_THRESHOLD");
  });
  it("allows the daytrade extraction gate to use RVOL alone while retaining other indicators as diagnostics", () => {
    const rows = makeCandles(Array.from({ length: 40 }, (_, index) => 100 + index), Array.from({ length: 39 }, () => 100).concat(200));
    rows.at(-1)!.open = 140;
    rows.at(-1)!.close = 139;
    rows.at(-1)!.high = 141;
    rows.at(-1)!.low = 138;

    const result = evaluateDayTradeSignal(rows, { minRvol: 2, qualificationMode: "rvol-only" });

    expect(result.indicators.rvol).toBe(2);
    expect(result.qualifies).toBe(true);
    expect(result.state).toBe("QUALIFIED");
    expect(result.warnings).toContain("NOT_BULLISH_CLOSE");
    expect(result.warnings).toContain("NEXT_SESSION_OPEN_REQUIRED");
  });
  it("does not manufacture a signal without enough history", () => expect(evaluateDayTradeSignal(makeCandles([100, 101, 102])).state).toBe("INSUFFICIENT_HISTORY"));
  it("rejects a low-volume bearish close", () => { const rows = makeCandles(Array.from({ length: 39 }, (_, index) => 100 + index).concat(138)); rows.at(-1)!.open = 139; rows.at(-1)!.volume = 50; const result = evaluateDayTradeSignal(rows); expect(result.qualifies).toBe(false); expect(result.warnings).toEqual(expect.arrayContaining(["RVOL_BELOW_THRESHOLD", "NOT_BULLISH_CLOSE"])); });
  it("applies the turnover ratio when the gate is explicitly enabled", () => {
    const rows = makeCandles(Array.from({ length: 40 }, (_, index) => 100 + index), Array.from({ length: 39 }, () => 100).concat(250));
    const result = evaluateDayTradeSignal(rows, { marketCap: 1_000_000, tradingValue: 5_000, minTurnoverRatio: 0.01 });
    expect(result.qualifies).toBe(false);
    expect(result.warnings).toContain("TURNOVER_BELOW_THRESHOLD");
  });
});
