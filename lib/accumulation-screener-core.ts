import { parseCompactCalendarDate } from "./calendar-date-quality.mjs";

/** Pure, market-independent OHLCV heuristics. Scores are not probabilities. */
export const ACCUMULATION_POLICY = {
  version: "2.0.0", minimumBars: 41, historyBars: 120,
  defaultMinRvol: 2, defaultMinScore: 0,
  rvol: "volume[t] / SMA20(volume)[t-1]",
  volumeExpansion: "EMA5(volume)[t] / EMA20(volume)[t-5]",
  atr: "EMA20(true range) / close; not Wilder ATR",
  elevatedVolumeRatio: 1.1, sustainedVolumeDays: 3,
  absorptionCloseLocation: 0.6, absorptionRatio: 0.55, minimumDownDays: 2,
  atrContractionRatio: 0.8, maximumPriceRange: 0.35,
  isolatedSpikeRvol: 3, isolatedSpikePenalty: 15,
  weights: { obv: 15, adl: 15, rvol: 10, emaAligned: 10, goldenCross: 10,
    aboveEma9: 5, volumeBalance: 5, persistence: 15, absorption: 10, volatility: 5 },
} as const;

export type AccumulationCandle = {
  date: string; updatedAt: string | number; tradingAt: string | number | null;
  open: number; high: number; low: number; close: number; volume: number;
};
/** Convert packed database timestamps only when returning selected candles. */
export function candleTimestampIso(value: string | number): string {
  return typeof value === "number" ? new Date(value).toISOString() : value;
}
export type AccumulationFeatures = {
  obvChange20: number; adlChange20: number; rvol: number;
  ema9: number; ema20: number; emaAligned: boolean; recentGoldenCross: boolean;
  goldenCrossDate: string | null; closeAboveEma9: boolean;
  volumeBalance: number; volumeExpansion5: number; elevatedVolumeDays5: number;
  downVolumeRatio: number; downDays5: number; absorptionRatio5: number | null;
  priceRange20: number; atrPercent: number; atrContraction: number | null;
  turnoverEma5: number;
};
export type ScoreReason = { code: string; label: string; points: number; possiblePoints: number; passed: boolean };

export function calculateEma(values: number[], period: number): number[] {
  if (!Number.isInteger(period) || period < 1 || values.some(v => !Number.isFinite(v))) throw new Error("INVALID_EMA_INPUT");
  const alpha = 2 / (period + 1), out: number[] = [];
  for (const value of values) out.push(out.length ? value * alpha + out[out.length - 1] * (1 - alpha) : value);
  return out;
}

export function calculateSma(values: number[], period: number): number[] {
  if (!Number.isInteger(period) || period < 1 || values.some(v => !Number.isFinite(v))) throw new Error("INVALID_SMA_INPUT");
  return values.map((_, i) => {
    const window = values.slice(Math.max(0, i - period + 1), i + 1);
    return window.reduce((sum, value) => sum + value, 0) / window.length;
  });
}

// Calendar validity is independent of the scan instant. Bound the shared cache
// because callers can supply arbitrary dates.
const tradingDateValidity = new Map<string, boolean>();
const MAX_TRADING_DATE_CACHE = 4096;

export function validTradingDate(date: string): boolean {
  if (typeof date !== "string" || date.length !== 8) return false;
  const cached = tradingDateValidity.get(date);
  if (cached !== undefined) return cached;
  const parsed = parseCompactCalendarDate(date);
  const valid = parsed !== null && ![0, 6].includes(parsed.getUTCDay());
  if (tradingDateValidity.size >= MAX_TRADING_DATE_CACHE) tradingDateValidity.delete(tradingDateValidity.keys().next().value!);
  tradingDateValidity.set(date, valid);
  return valid;
}

export function validOhlcv(c: Pick<AccumulationCandle, "open" | "high" | "low" | "close" | "volume">): boolean {
  return [c.open, c.high, c.low, c.close, c.volume].every(v => typeof v === "number" && Number.isFinite(v))
    && Math.min(c.open, c.low, c.close) > 0 && c.volume >= 0
    && c.high >= Math.max(c.open, c.low, c.close) && c.low <= Math.min(c.open, c.close);
}

export function findRecentGoldenCross(fast: number[], slow: number[], window = 5): number | null {
  const end = fast.length - 1;
  if (fast.length !== slow.length || end < 1 || fast[end] <= slow[end]) return null;
  for (let i = end; i >= Math.max(1, end - window + 1); i--) {
    if (fast[i] > slow[i] && fast[i - 1] <= slow[i - 1]) return i;
  }
  return null;
}

/**
 * Check the required signals before computing the remaining indicators.
 * Return null for unusual numeric inputs so the full evaluator retains its error handling.
 * The caller must first validate candle ordering and OHLCV.
 */
export function requiredAccumulationSignal(candles: AccumulationCandle[], minRvol: number): boolean | null {
  if (candles.length < ACCUMULATION_POLICY.minimumBars || candles.length > 10000) return null;
  const last = candles.length - 1;
  let obv = 0, adl = 0, oldObv = 0, oldAdl = 0, baseline = 0;
  for (let i = 0; i <= last; i++) {
    const c = candles[i];
    // Keep extreme values on the full calculation path to preserve overflow errors.
    if (c.close < 1e-6 || c.high > 1e9 || c.volume > 1e15 || (c.volume > 0 && c.volume < 1e-12)
      || (c.high > c.low && c.high - c.low < 1e-12)) return null;
    if (i > 0) obv += Math.sign(c.close - candles[i - 1].close) * c.volume;
    adl += c.high === c.low ? 0 : (2 * c.close - c.low - c.high) / (c.high - c.low) * c.volume;
    if (i === last - 20) { oldObv = obv; oldAdl = adl; }
    if (i >= last - 20 && i < last) baseline += c.volume;
  }
  baseline /= 20;
  if (baseline <= 0) return null;
  return obv - oldObv > 0 && adl - oldAdl > 0 && candles[last].volume / baseline >= minRvol;
}

export function calculateAccumulationFeatures(candles: AccumulationCandle[]): AccumulationFeatures {
  if (candles.length < ACCUMULATION_POLICY.minimumBars || candles.some((c, i) => !validOhlcv(c)
    || !validTradingDate(c.date) || (i > 0 && candles[i - 1].date >= c.date))) throw new Error("INVALID_CANDLES");
  const last = candles.length - 1;
  // Only the five lagged volume windows used by RVOL and persistence are needed.
  // Preserve the original left-to-right sum for exact threshold behavior.
  const volumeBaselines = Array.from({ length: 5 }, (_, offset) => {
    const end = last - 5 + offset;
    let sum = 0;
    for (let i = end - 19; i <= end; i++) sum += candles[i].volume;
    return sum / 20;
  });
  const ema9Alpha = 2 / 10, ema9Complement = 1 - ema9Alpha;
  const ema20Alpha = 2 / 21, ema20Complement = 1 - ema20Alpha;
  const ema5Alpha = 2 / 6, ema5Complement = 1 - ema5Alpha;
  let ema9 = 0, ema20 = 0, volumeEma5 = 0, obv = 0, adl = 0;
  let atr20 = 0, atr5 = 0, atr20AtLastMinus5 = 0;
  let turnoverEma5 = 0, invalidTurnoverInput = false;
  let obvAtLastMinus20 = 0, adlAtLastMinus20 = 0;
  let goldenCrossDate: string | null = null;
  let recentHigh = -Infinity, recentLow = Infinity;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i], previous = candles[Math.max(0, i - 1)];
    const priorEma9 = ema9, priorEma20 = ema20;
    ema9 = i === 0 ? c.close : c.close * ema9Alpha + ema9 * ema9Complement;
    ema20 = i === 0 ? c.close : c.close * ema20Alpha + ema20 * ema20Complement;
    volumeEma5 = i === 0 ? c.volume : c.volume * ema5Alpha + volumeEma5 * ema5Complement;
    if (i >= Math.max(1, last - 4) && ema9 > ema20 && priorEma9 <= priorEma20) goldenCrossDate = c.date;
    const turnover = c.close * c.volume;
    if (!Number.isFinite(turnover)) invalidTurnoverInput = true;
    turnoverEma5 = i === 0 ? turnover : turnover * ema5Alpha + turnoverEma5 * ema5Complement;

    obv += i ? Math.sign(c.close - previous.close) * c.volume : 0;
    adl += c.high === c.low ? 0 : (2 * c.close - c.low - c.high) / (c.high - c.low) * c.volume;
    const range = Math.max(c.high - c.low, Math.abs(c.high - previous.close), Math.abs(c.low - previous.close));
    atr20 = i === 0 ? range : range * ema20Alpha + atr20 * ema20Complement;
    atr5 = i === 0 ? range : range * ema5Alpha + atr5 * ema5Complement;
    if (i === last - 20) { obvAtLastMinus20 = obv; adlAtLastMinus20 = adl; }
    if (i === last - 5) atr20AtLastMinus5 = atr20;
    if (i >= last - 19) { recentHigh = Math.max(recentHigh, c.high); recentLow = Math.min(recentLow, c.low); }
  }
  const current = candles[last];
  if (volumeBaselines[4] <= 0) throw new Error("ZERO_VOLUME_BASELINE");
  // Delay this error until after the baseline check to preserve the original
  // ZERO_VOLUME_BASELINE-before-INVALID_EMA_INPUT precedence.
  if (invalidTurnoverInput) throw new Error("INVALID_EMA_INPUT");
  let upVolume = 0, downVolume = 0, totalVolume = 0, absorbedVolume = 0, downDays = 0, elevatedDays = 0;
  for (let i = last - 4; i <= last; i++) {
    const c = candles[i];
    totalVolume += c.volume;
    // Up/down days refer to previous close, not candle colour (open vs close).
    if (c.close > candles[i - 1].close) upVolume += c.volume;
    if (c.close < candles[i - 1].close && c.volume > 0) {
      downVolume += c.volume; downDays++;
      if (c.high > c.low && (c.close - c.low) / (c.high - c.low) >= ACCUMULATION_POLICY.absorptionCloseLocation) absorbedVolume += c.volume;
    }
    if (volumeBaselines[i - (last - 4)] > 0 && c.volume / volumeBaselines[i - (last - 4)] >= ACCUMULATION_POLICY.elevatedVolumeRatio) elevatedDays++;
  }
  const recentGoldenCross = ema9 > ema20 ? goldenCrossDate : null;
  const features: AccumulationFeatures = {
    obvChange20: obv - obvAtLastMinus20, adlChange20: adl - adlAtLastMinus20,
    rvol: current.volume / volumeBaselines[4], ema9, ema20,
    emaAligned: ema9 > ema20, recentGoldenCross: recentGoldenCross !== null,
    goldenCrossDate: recentGoldenCross, closeAboveEma9: current.close > ema9,
    volumeBalance: upVolume + downVolume > 0 ? upVolume / (upVolume + downVolume) : 0,
    volumeExpansion5: volumeBaselines[0] > 0 ? volumeEma5 / volumeBaselines[0] : 0,
    elevatedVolumeDays5: elevatedDays, downVolumeRatio: totalVolume > 0 ? downVolume / totalVolume : 0,
    downDays5: downDays, absorptionRatio5: downVolume > 0 ? absorbedVolume / downVolume : null,
    priceRange20: (recentHigh - recentLow) / current.close,
    atrPercent: atr20 / current.close,
    atrContraction: atr20AtLastMinus5 > 0 ? atr5 / atr20AtLastMinus5 : null,
    turnoverEma5,
  };
  if (Object.values(features).some(v => typeof v === "number" && !Number.isFinite(v))) throw new Error("NON_FINITE_FEATURE");
  return features;
}

export function explainAccumulationScore(f: AccumulationFeatures, minRvol: number): ScoreReason[] {
  const p = ACCUMULATION_POLICY;
  const checks: [keyof typeof p.weights, string, boolean][] = [
    ["obv", "OBV 20봉 증가", f.obvChange20 > 0], ["adl", "ADL 20봉 증가", f.adlChange20 > 0],
    ["rvol", "전일 거래량 SMA20 대비 RVOL 통과", f.rvol >= minRvol],
    ["emaAligned", "EMA9 > EMA20", f.emaAligned], ["goldenCross", "최근 5봉 상향 교차 및 정배열 유지", f.recentGoldenCross],
    ["aboveEma9", "종가 > EMA9", f.closeAboveEma9], ["volumeBalance", "상승일 거래량 비중 ≥ 55%", f.volumeBalance >= 0.55],
    ["persistence", "최근 5봉 중 3봉 이상 거래량 확장", f.elevatedVolumeDays5 >= p.sustainedVolumeDays && f.volumeExpansion5 >= p.elevatedVolumeRatio],
    ["absorption", "하락일 2봉 이상 및 상단 종가 회복 거래량 ≥ 55%", f.downDays5 >= p.minimumDownDays && f.absorptionRatio5 !== null && f.absorptionRatio5 >= p.absorptionRatio],
    ["volatility", "EMA ATR 수축 및 제한된 가격범위", f.atrContraction !== null && f.atrContraction <= p.atrContractionRatio && f.priceRange20 <= p.maximumPriceRange],
  ];
  const reasons: ScoreReason[] = checks.map(([code, label, passed]) => ({ code, label, passed, points: passed ? p.weights[code] : 0, possiblePoints: p.weights[code] }));
  const isolated = f.rvol >= p.isolatedSpikeRvol && f.elevatedVolumeDays5 < 2;
  reasons.push({ code: "isolatedSpike", label: "단발 거래량 급증 감점", passed: isolated, points: isolated ? -p.isolatedSpikePenalty : 0, possiblePoints: -p.isolatedSpikePenalty });
  return reasons;
}

export function scoreAccumulation(features: AccumulationFeatures, minRvol: number): number {
  return explainAccumulationScore(features, minRvol).reduce((sum, reason) => sum + reason.points, 0);
}
