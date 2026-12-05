import { describe, expect, it } from "vitest";
import { evaluatePaperPosition, evaluatePaperTradingDecision, preparePaperIntradayData } from "./paper-trading-decision";
import type { PaperDailyCandle } from "./paper-trading-decision";
import type { HourCandle } from "./daytrade-60m-confirmation";

const now = new Date("2026-12-03T12:00:00.000Z");
const fresh = now.toISOString();
function dailyRows(): PaperDailyCandle[] {
  return Array.from({ length: 45 }, (_, index) => {
    const close = 100 + index;
    return { date: `2026${String(Math.floor(index / 28) + 1).padStart(2, "0")}${String(index % 28 + 1).padStart(2, "0")}`, open: close - 1, high: close + 1, low: close - 2, close, volume: index === 44 ? 2000 : 1000, updatedAt: fresh };
  });
}
function hourlyRows(): HourCandle[] {
  return Array.from({ length: 11 }, (_, index) => ({ date: `2026120${Math.floor(index / 6) + 1}`, time: `${String(10 + index % 6).padStart(2, "0")}00`, close: 100 + index, observationCount: 60, volume: index === 10 ? 2000 : 1000, sourceAt: fresh, updatedAt: fresh }));
}

describe("paper trading judgment", () => {
  it("requires fresh daily, current-price, and complete hourly data before a setup", () => {
    const daily = dailyRows().map((bar, index, rows) => index === rows.length - 1 ? { ...bar, open: bar.close - 5, volume: 5000 } : bar);
    const result = evaluatePaperTradingDecision({ dailyCandles: daily, hourlyCandles: hourlyRows(), currentPrice: { price: 150, sourceAt: fresh, updatedAt: fresh }, now });
    expect(result.status).toBe("BUY_SETUP");
    expect(result.orderSubmissionEnabled).toBe(false);
    expect(result.riskPlan?.validatedForProfitability).toBe(false);
  });

  it("fails closed when the current price or completed hourly bar is stale", () => {
    expect(evaluatePaperTradingDecision({ dailyCandles: dailyRows(), hourlyCandles: hourlyRows(), currentPrice: { price: 150, sourceAt: "2026-12-03T11:00:00.000Z", updatedAt: fresh }, now }).status).toBe("STALE_DATA");
    expect(evaluatePaperTradingDecision({ dailyCandles: dailyRows(), hourlyCandles: hourlyRows(), currentPrice: { price: 150, sourceAt: null, updatedAt: fresh }, now }).status).toBe("STALE_DATA");
    expect(evaluatePaperTradingDecision({ dailyCandles: dailyRows(), hourlyCandles: hourlyRows(), currentPrice: { price: 150, sourceAt: "2026-12-03T11:00:00.000Z", updatedAt: fresh }, now }).status).toBe("STALE_DATA");
    const staleBars = hourlyRows().map((bar, index) => index === 10 ? { ...bar, sourceAt: "2026-12-03T10:00:00.000Z", updatedAt: fresh } : bar);
    expect(evaluatePaperTradingDecision({ dailyCandles: dailyRows(), hourlyCandles: staleBars, currentPrice: { price: 150, sourceAt: fresh, updatedAt: fresh }, now }).status).toBe("STALE_DATA");
    const delayedBars = hourlyRows().map((bar, index) => index === 10 ? { ...bar, sourceAt: "2026-12-03T10:00:00.000Z", updatedAt: fresh } : bar);
    expect(evaluatePaperTradingDecision({ dailyCandles: dailyRows(), hourlyCandles: delayedBars, currentPrice: { price: 150, sourceAt: fresh, updatedAt: fresh }, now }).status).toBe("STALE_DATA");
    const missingSourceTimeBars = hourlyRows().map((bar, index) => index === 10 ? { ...bar, sourceAt: null } : bar);
    expect(evaluatePaperTradingDecision({ dailyCandles: dailyRows(), hourlyCandles: missingSourceTimeBars, currentPrice: { price: 150, sourceAt: fresh, updatedAt: fresh }, now }).status).toBe("STALE_DATA");
  });

  it("requires enough hourly observations and volume confirmation", () => {
    const daily = dailyRows().map((bar, index, rows) => index === rows.length - 1 ? { ...bar, open: bar.close - 5, volume: 5000 } : bar);
    expect(evaluatePaperTradingDecision({ dailyCandles: daily, hourlyCandles: hourlyRows().slice(0, 10), currentPrice: { price: 150, sourceAt: fresh, updatedAt: fresh }, now }).status).toBe("WAITING_FOR_CONFIRMATION");
    const lowRvol = hourlyRows().map((bar) => ({ ...bar, volume: 1000 }));
    expect(evaluatePaperTradingDecision({ dailyCandles: daily, hourlyCandles: lowRvol, currentPrice: { price: 150, sourceAt: fresh, updatedAt: fresh }, now }).status).toBe("WAITING_FOR_CONFIRMATION");
  });

  it("keeps a fresh partial-hour price while excluding its volume from completed bars", () => {
    const marketNow = new Date("2026-12-03T01:30:00.000Z");
    const storedAt = marketNow.toISOString();
    const observations = Array.from({ length: 90 }, (_, index) => {
      const minute = 9 * 60 + index;
      const hour = String(Math.floor(minute / 60)).padStart(2, "0");
      const minutePart = String(minute % 60).padStart(2, "0");
      return { date: "20261203", localTime: `${hour}${minutePart}`, price: 100 + index, volume: 10, sourceAt: new Date(Date.UTC(2026, 11, 3, 0, index)).toISOString(), updatedAt: storedAt };
    });
    const data = preparePaperIntradayData({ market: "KR", observations, now: marketNow });
    expect(data.currentPrice).toMatchObject({ price: 189, sourceAt: "2026-12-03T01:29:00.000Z", updatedAt: storedAt });
    expect(data.hourlyCandles).toHaveLength(1);
    expect(data.hourlyCandles[0]).toMatchObject({ time: "1000", close: 159, volume: 600, sourceAt: "2026-12-03T00:59:00.000Z", updatedAt: storedAt });
  });

  it("uses source observation time, not a recent database write time, for current-price freshness", () => {
    const decision = evaluatePaperTradingDecision({ dailyCandles: dailyRows(), hourlyCandles: hourlyRows(), currentPrice: { price: 150, sourceAt: "2026-12-03T10:00:00.000Z", updatedAt: fresh }, now });
    expect(decision.status).toBe("STALE_DATA");
    expect(decision.currentPrice?.fresh).toBe(false);
  });

  it("computes manual simulated stop and target outcomes without storing a position", () => {
    expect(evaluatePaperPosition({ entryPrice: 100, currentPrice: 89, atr14: 10 })?.status).toBe("SIMULATED_STOP");
    expect(evaluatePaperPosition({ entryPrice: 100, currentPrice: 120, atr14: 10 })?.status).toBe("SIMULATED_TARGET");
    expect(evaluatePaperPosition({ entryPrice: 100, currentPrice: 105, atr14: 10 })?.status).toBe("SIMULATED_HOLD");
    expect(evaluatePaperPosition({ entryPrice: 100, currentPrice: 105, atr14: 0 })).toBeNull();
  });
});
