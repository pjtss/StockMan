/** One-pass, full-history feature calculation shared by day-trade research runners. */
export const DAYTRADE_FEATURE_PROFILES = Object.freeze([
  { id: "ema_trend_bullish_flow", emaTrend: true, bullish: true, obvRising: true, adlRising: true },
  { id: "ema_trend_bullish", emaTrend: true, bullish: true },
  { id: "ema_trend_flow", emaTrend: true, obvRising: true, adlRising: true },
  { id: "ema_trend", emaTrend: true },
  { id: "ema20_bullish", aboveEma20: true, bullish: true },
  { id: "ema20", aboveEma20: true },
  { id: "ema9_bullish", aboveEma9: true, bullish: true },
  { id: "bullish", bullish: true },
  { id: "obv_adl_flow", obvRising: true, adlRising: true },
  { id: "ema_pullback_reclaim", pullbackReclaim: true },
  { id: "ema20_pullback_reclaim", ema20PullbackReclaim: true },
  { id: "range_breakout", rangeBreakout: true },
  { id: "ema_trend_breakout", emaTrendBreakout: true },
  { id: "rsi_recovery", rsiRecovery: true },
]);

export function matchesDaytradeFeatureProfile(feature, profile) {
  if (!feature || !profile) return false;
  return (!profile.emaTrend || feature.emaTrend)
    && (!profile.aboveEma20 || feature.aboveEma20)
    && (!profile.aboveEma9 || feature.aboveEma9)
    && (!profile.bullish || feature.bullish)
    && (!profile.obvRising || feature.obvRising)
    && (!profile.adlRising || feature.adlRising)
    && (!profile.pullbackReclaim || feature.pullbackReclaim)
    && (!profile.ema20PullbackReclaim || feature.ema20PullbackReclaim)
    && (!profile.rangeBreakout || feature.rangeBreakout)
    && (!profile.emaTrendBreakout || feature.emaTrendBreakout)
    && (!profile.rsiRecovery || feature.rsiRecovery);
}

export function resolveDaytradeRiskFractions({ riskMode, stop, target, atr14, entryPrice }) {
  if (!Number.isFinite(stop) || !Number.isFinite(target) || stop <= 0 || target <= 0) return null;
  if (riskMode === "ATR") {
    if (!Number.isFinite(atr14) || atr14 <= 0 || !Number.isFinite(entryPrice) || entryPrice <= 0) return null;
    return {
      stop: Math.max(0.005, Math.min(0.06, atr14 * stop / entryPrice)),
      target: Math.max(0.0075, Math.min(0.12, atr14 * target / entryPrice)),
    };
  }
  return { stop: stop / 100, target: target / 100 };
}

export function calculateDaytradeFeatures(rows) {
  if (!rows.length) return [];
  const alpha9 = 2 / 10, alpha20 = 2 / 21;
  let ema9 = rows[0].close, ema20 = rows[0].close, obv = 0, adl = 0, volumeSum = 0;
  let averageGain = 0, averageLoss = 0, atr14 = 0;
  const recentVolumes = [], obvHistory = [0], adlHistory = [];
  const gainWindow = [], lossWindow = [], trWindow = [];
  const features = [];

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (index > 0) {
      const previous = rows[index - 1];
      const change = row.close - previous.close;
      gainWindow.push(Math.max(0, change));
      lossWindow.push(Math.max(0, -change));
      const trueRange = Math.max(row.high - row.low, Math.abs(row.high - previous.close), Math.abs(row.low - previous.close));
      trWindow.push(trueRange);
      if (index === 14) {
        averageGain = gainWindow.reduce((sum, value) => sum + value, 0) / 14;
        averageLoss = lossWindow.reduce((sum, value) => sum + value, 0) / 14;
        atr14 = trWindow.reduce((sum, value) => sum + value, 0) / 14;
      } else if (index > 14) {
        averageGain = (averageGain * 13 + gainWindow.at(-1)) / 14;
        averageLoss = (averageLoss * 13 + lossWindow.at(-1)) / 14;
        atr14 = (atr14 * 13 + trueRange) / 14;
      }
      ema9 = row.close * alpha9 + ema9 * (1 - alpha9);
      ema20 = row.close * alpha20 + ema20 * (1 - alpha20);
      obv += row.volume * Math.sign(change);
      const range = row.high - row.low;
      adl += range > 0 ? row.volume * ((row.close - row.low) - (row.high - row.close)) / range : 0;
      obvHistory.push(obv);
      adlHistory.push(adl);
    }

    const averageVolume = recentVolumes.length === 20 ? volumeSum / 20 : null;
    const rvol = averageVolume > 0 ? row.volume / averageVolume : null;
    const emaTrend = row.close > ema9 && ema9 > ema20;
    const aboveEma20 = row.close > ema20;
    const aboveEma9 = row.close > ema9;
    const bullish = row.close > row.open;
    const obvRising = obv > obvHistory[index - 2];
    const adlRising = adl > adlHistory[index - 2];
    const rsi = index >= 14 ? (averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss)) : null;
    const prior = rows[index - 1], priorFeature = features[index - 1];
    const pullbackReclaim = Boolean(prior && priorFeature?.emaTrend && prior.low <= priorFeature.ema9 && row.close > ema9 && bullish);
    const ema20PullbackReclaim = Boolean(prior && priorFeature?.aboveEma20 && prior.low <= priorFeature.ema20 && row.close > ema20 && bullish);
    const priorHigh = index >= 20 ? Math.max(...rows.slice(index - 20, index).map((item) => item.high)) : null;
    const rangeBreakout = priorHigh != null && row.close > priorHigh;
    const emaTrendBreakout = emaTrend && rangeBreakout;
    const rsiRecovery = rsi != null && rsi >= 40 && rsi <= 65 && priorFeature?.rsi != null && priorFeature.rsi < 40 && bullish;
    features.push({
      ema9, ema20, rvol, emaTrend, aboveEma20, aboveEma9, bullish, obvRising, adlRising,
      rsi, atr14: index >= 14 ? atr14 : null,
      pullbackReclaim, ema20PullbackReclaim, rangeBreakout, emaTrendBreakout, rsiRecovery,
      qualifies: index >= 35 && rvol !== null && emaTrend && bullish && obvRising && adlRising,
    });

    recentVolumes.push(row.volume);
    volumeSum += row.volume;
    if (recentVolumes.length > 20) volumeSum -= recentVolumes.shift();
  }
  return features;
}
