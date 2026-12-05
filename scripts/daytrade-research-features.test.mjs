import { describe, expect, it } from "vitest";
import { calculateDaytradeFeatures, DAYTRADE_FEATURE_PROFILES, matchesDaytradeFeatureProfile, resolveDaytradeRiskFractions } from "./daytrade-research-features.mjs";

describe("day-trade research feature preparation", () => {
  it("uses full-history EMA and the previous 20 volumes for RVOL", () => {
    const rows = Array.from({ length: 40 }, (_, index) => ({
      open: 99 + index, high: 101 + index, low: 98 + index, close: 100 + index, volume: index === 39 ? 200 : 100,
    }));
    const features = calculateDaytradeFeatures(rows);
    expect(features).toHaveLength(40);
    expect(features[38].rvol).toBe(1);
    expect(features[39].rvol).toBe(2);
    expect(features[34].qualifies).toBe(false);
    expect(features[39].ema9).toBeGreaterThan(features[39].ema20);
  });

  it("does not qualify a feature when the current candle is not bullish", () => {
    const rows = Array.from({ length: 40 }, (_, index) => ({ open: 99 + index, high: 101 + index, low: 98 + index, close: 100 + index, volume: 100 }));
    rows[39].open = rows[39].close;
    expect(calculateDaytradeFeatures(rows)[39].qualifies).toBe(false);
  });

  it("keeps feature components available for walk-forward ablation profiles", () => {
    const rows = Array.from({ length: 40 }, (_, index) => ({ open: 99 + index, high: 101 + index, low: 98 + index, close: 100 + index, volume: 100 }));
    rows[39].open = rows[39].close;
    const feature = calculateDaytradeFeatures(rows)[39];
    const trendProfile = DAYTRADE_FEATURE_PROFILES.find((profile) => profile.id === "ema_trend");
    const bullishProfile = DAYTRADE_FEATURE_PROFILES.find((profile) => profile.id === "ema_trend_bullish");
    expect(feature.emaTrend).toBe(true);
    expect(feature.bullish).toBe(false);
    expect(matchesDaytradeFeatureProfile(feature, trendProfile)).toBe(true);
    expect(matchesDaytradeFeatureProfile(feature, bullishProfile)).toBe(false);
  });

  it("does not let later candles change an earlier feature value", () => {
    const rows = Array.from({ length: 42 }, (_, index) => ({ open: 99 + index, high: 101 + index, low: 98 + index, close: 100 + index, volume: 100 }));
    const prefix = calculateDaytradeFeatures(rows.slice(0, 40));
    const extended = calculateDaytradeFeatures(rows);
    expect(extended[39]).toEqual(prefix[39]);
  });

  it("computes RSI and ATR14 causally and exposes pullback and breakout triggers", () => {
    const rows = Array.from({ length: 42 }, (_, index) => ({
      open: 100 + index,
      high: 102 + index,
      low: 99 + index,
      close: 101 + index,
      volume: 100,
    }));
    rows[40] = { open: 138, high: 141, low: 137, close: 140, volume: 100 };
    rows[41] = { open: 140, high: 150, low: 140, close: 149, volume: 200 };
    const prefix = calculateDaytradeFeatures(rows.slice(0, 41));
    const all = calculateDaytradeFeatures(rows);
    expect(prefix[40].rsi).toBe(100);
    expect(prefix[40].atr14).toBeGreaterThan(0);
    expect(all[40]).toEqual(prefix[40]);
    expect(all[41].rangeBreakout).toBe(true);
    expect(all[41].emaTrendBreakout).toBe(true);
    expect(matchesDaytradeFeatureProfile(all[41], DAYTRADE_FEATURE_PROFILES.find((profile) => profile.id === "range_breakout"))).toBe(true);
  });

  it("does not mark a pullback reclaim when the prior candle was not in an EMA trend", () => {
    const rows = Array.from({ length: 42 }, (_, index) => ({ open: 100 + index, high: 102 + index, low: 99 + index, close: 101 + index, volume: 100 }));
    rows[39] = { open: 140, high: 141, low: 130, close: 131, volume: 100 };
    rows[40] = { open: 131, high: 142, low: 130, close: 141, volume: 100 };
    expect(calculateDaytradeFeatures(rows)[40].pullbackReclaim).toBe(false);
  });

  it("converts fixed percentage points to fractions and ATR multiples to price-normalized risk", () => {
    expect(resolveDaytradeRiskFractions({ riskMode: "PCT", stop: 1, target: 0.75, atr14: 3, entryPrice: 100 }))
      .toEqual({ stop: 0.01, target: 0.0075 });
    expect(resolveDaytradeRiskFractions({ riskMode: "ATR", stop: 1, target: 2, atr14: 3, entryPrice: 100 }))
      .toEqual({ stop: 0.03, target: 0.06 });
    expect(resolveDaytradeRiskFractions({ riskMode: "ATR", stop: 1, target: 2, atr14: null, entryPrice: 100 }))
      .toBeNull();
  });
});
