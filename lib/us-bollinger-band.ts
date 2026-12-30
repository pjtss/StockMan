import { bollingerWindowStatistics } from "@/lib/bollinger-window-statistics";
import { orderCandlesAscending } from "@/lib/candle-date-order";
import { performance } from "node:perf_hooks";
import { loadFeatureModuleSettings } from "@/lib/feature-module-settings";
import type { UsDailyCandle } from "@/lib/kis-us-daily-price";
import { createUsDailyScanContext, type UsDailyScanContext } from "@/lib/us-daily-scan-context";
import { loadStoredUsInstrumentScopes } from "@/lib/us-top-rising-universe";
import { calculateObvAdlSignal } from "@/lib/daily-obv-adl-filter";
import { findRecentLowerBandTouch } from "@/lib/bollinger-lower-touch";
import { getKisCacheSourceTimestamp } from "@/lib/kis-cache";

export const DEFAULT_BOLLINGER_PERIOD = 20;
export const DEFAULT_BOLLINGER_MULTIPLIER = 2;
const RESULT_CACHE_TTL_MS = Math.max(0, Number(process.env.BOLLINGER_RESULT_CACHE_TTL_MS ?? 30000) || 30000);
const resultCache = new Map<string, { expiresAt: number; value: any }>();

export type UsBollingerPolicy = {
  timeframe?: "D" | "W" | "M";
  period: number;
  stdDevMultiplier: number;
  minPrice: number;
  minVolume: number;
  minTurnoverRatio: number;
  zone?: "LOWER_OR_BELOW" | "MIDDLE_TO_LOWER";
  requireObvAdlSignal?: boolean;
  obvSignalPeriod?: number;
  adlSignalPeriod?: number;
  reboundAfterBreakout?: boolean;
  reboundLookback?: number;
  reboundTolerancePercent?: number;
};

export type BollingerPoint = {
  date: string;
  close: number;
  low: number;
  middle: number;
  upper: number;
  lower: number;
  distanceToLowerPercent: number;
  widthPercent: number;
  widthExpanding: boolean;
};

export type UsBollingerResult = {
  market: string;
  code: string;
  name: string;
  status: "QUALIFIED_TOUCH" | "QUALIFIED_BELOW" | "QUALIFIED_RETOUCH" | "QUALIFIED_MIDDLE_TO_LOWER" | "NOT_TOUCHING" | "FILTERED" | "INSUFFICIENT_HISTORY" | "FAILED";
  qualifies: boolean;
  candleCount: number;
  latestCandleDate: string | null;
  close: number | null;
  volume: number | null;
  marketCap: number | null;
  turnoverRatio: number | null;
  band: BollingerPoint | null;
  filter: { minPrice: boolean; minVolume: boolean; minTurnoverRatio: boolean; commonMarketCap: boolean; commonTurnoverRatio: boolean };
  error?: string;
  touchState: "TOUCH" | "BELOW" | "NONE";
  reasonCode?: string;
  obvAboveSignal?: boolean;
  adlAboveSignal?: boolean;
  reboundState?: "RETOUCH_AFTER_BREAKOUT" | "BREAKOUT_BELOW" | "NO_REBOUND";
  breakoutDate?: string | null;
  retestDistancePercent?: number | null;
};

export function calculateBollingerBands(candles: UsDailyCandle[], period = DEFAULT_BOLLINGER_PERIOD, stdDevMultiplier = DEFAULT_BOLLINGER_MULTIPLIER): BollingerPoint[] {
  if (!Number.isInteger(period) || period < 2) throw new Error("Bollinger period must be at least 2");
  if (!Number.isFinite(stdDevMultiplier) || stdDevMultiplier <= 0) throw new Error("Bollinger standard deviation multiplier must be positive");
  const rows = orderCandlesAscending(candles.filter((candle) => Number.isFinite(candle.close) && candle.close > 0));
  const points: BollingerPoint[] = [];
  for (let index = period - 1; index < rows.length; index += 1) {
    const { middle, variance } = bollingerWindowStatistics(rows, index, period);
    const deviation = Math.sqrt(variance);
    const lower = middle - stdDevMultiplier * deviation;
    const upper = middle + stdDevMultiplier * deviation;
    const close = rows[index].close;
    const widthPercent = middle === 0 ? 0 : Number(((upper - lower) / Math.abs(middle) * 100).toFixed(4));
    const previous = points.at(-1);
    points.push({
      date: rows[index].date,
      close,
      low: rows[index].low,
      middle: Number(middle.toFixed(6)),
      upper: Number(upper.toFixed(6)),
      lower: Number(lower.toFixed(6)),
      distanceToLowerPercent: lower === 0 ? 0 : Number(((close - lower) / Math.abs(lower) * 100).toFixed(4)),
      widthPercent,
      widthExpanding: previous ? widthPercent > previous.widthPercent : false,
    });
  }
  return points;
}

export async function loadUsBollingerPolicy(moduleKey: "us-bollinger-band" | "us-bollinger-middle-lower" = "us-bollinger-band"): Promise<UsBollingerPolicy> {
  const settings = await loadFeatureModuleSettings(moduleKey);
  const policy = settings.featureSettings?.bollingerPolicy as Partial<UsBollingerPolicy> | undefined;
  return {
    timeframe: policy?.timeframe === "W" || policy?.timeframe === "M" ? policy.timeframe : "D",
    period: Math.max(2, Math.floor(Number(policy?.period ?? DEFAULT_BOLLINGER_PERIOD))),
    stdDevMultiplier: Math.max(0.1, Number(policy?.stdDevMultiplier ?? DEFAULT_BOLLINGER_MULTIPLIER)),
    minPrice: Math.max(0, Number(policy?.minPrice ?? 0)),
    minVolume: Math.max(0, Number(policy?.minVolume ?? 0)),
    minTurnoverRatio: Math.max(0, Number(policy?.minTurnoverRatio ?? 0)),
    zone: policy?.zone === "MIDDLE_TO_LOWER" ? "MIDDLE_TO_LOWER" : "LOWER_OR_BELOW",
    requireObvAdlSignal: policy?.requireObvAdlSignal !== false,
    obvSignalPeriod: Math.max(2, Math.floor(Number(policy?.obvSignalPeriod ?? 9))),
    adlSignalPeriod: Math.max(2, Math.floor(Number(policy?.adlSignalPeriod ?? 9))),
    reboundAfterBreakout: policy?.reboundAfterBreakout !== false,
    reboundLookback: Math.max(1, Math.floor(Number(policy?.reboundLookback ?? 3))),
    reboundTolerancePercent: Math.max(0, Number(policy?.reboundTolerancePercent ?? 0.5)),
  };
}

export async function scanStoredUsBollingerBands(options: { policy?: Partial<UsBollingerPolicy>; concurrency?: number; context?: UsDailyScanContext; moduleKey?: "us-bollinger-band" | "us-bollinger-middle-lower"; sourceCheckedAt?: string } = {}) {
  const scanStartedAt = performance.now();
  const sourceCheckedAt = options.sourceCheckedAt ?? await getKisCacheSourceTimestamp();
  const moduleKey = options.moduleKey ?? "us-bollinger-band";
  const configured = options.policy ? { ...(await loadUsBollingerPolicy(moduleKey)), ...options.policy } : await loadUsBollingerPolicy(moduleKey);
  const policy: UsBollingerPolicy = {
    timeframe: configured.timeframe === "W" || configured.timeframe === "M" ? configured.timeframe : "D",
    period: Math.max(2, Math.floor(Number(configured.period))),
    stdDevMultiplier: Math.max(0.1, Number(configured.stdDevMultiplier)),
    minPrice: Math.max(0, Number(configured.minPrice)),
    minVolume: Math.max(0, Number(configured.minVolume)),
    minTurnoverRatio: Math.max(0, Number(configured.minTurnoverRatio)),
    zone: configured.zone === "MIDDLE_TO_LOWER" ? "MIDDLE_TO_LOWER" : "LOWER_OR_BELOW",
    requireObvAdlSignal: configured.requireObvAdlSignal !== false,
    obvSignalPeriod: Math.max(2, Math.floor(Number(configured.obvSignalPeriod ?? 9))),
    adlSignalPeriod: Math.max(2, Math.floor(Number(configured.adlSignalPeriod ?? 9))),
    reboundAfterBreakout: configured.reboundAfterBreakout !== false,
    reboundLookback: Math.max(1, Math.floor(Number(configured.reboundLookback ?? 3))),
    reboundTolerancePercent: Math.max(0, Number(configured.reboundTolerancePercent ?? 0.5)),
  };
  const timeframe = (policy.timeframe ?? "D") as "D" | "W" | "M";
  const currentUniverse = options.context?.universe ?? await loadStoredUsInstrumentScopes({ activeOnly: true });
  const currentUniverseAvailable = currentUniverse.universe.ok === true && currentUniverse.scopes.length > 0;
  const cacheKey = JSON.stringify({ policy, universe: currentUniverse.scopes.map((scope) => `${scope.market}:${scope.code}`).sort() });
  if (!options.context && currentUniverseAvailable && RESULT_CACHE_TTL_MS > 0) {
    const cached = resultCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && cached.value.ok === true && cached.value.universeAvailable === true) return { ...cached.value, cacheHit: true };
  }
  const context = options.context ?? await createUsDailyScanContext({ candleLimit: Math.max(35, policy.period + 1), timeframe });
  const instruments = context.universe.scopes;
  // Only current candle and market metrics are consulted. Optional
  // market-cap/turnover filters can only use fields supplied by the caller.
  const metrics = new Map<string, { marketCap: number | null; turnoverRatio: number | null }>();
  const results: UsBollingerResult[] = [];
  const startedAt = Date.now();
  const calculationStartedAt = performance.now();
  let candleRowCount = 0;
  let cursor = 0;
  const concurrency = Math.max(1, Math.min(Math.floor(options.concurrency ?? 4), 8));
  async function worker() {
    while (true) {
      const instrument = instruments[cursor++];
      if (!instrument) return;
      const key = `${instrument.market}:${instrument.code}`;
      try {
        const candles = context.candles.get(key) ?? [];
        candleRowCount += candles.length;
        const points = calculateBollingerBands(candles, policy.period, policy.stdDevMultiplier);
        const latest = points.at(-1);
        const latestCandle = candles.find((candle) => candle.date === latest?.date);
        const metric = metrics.get(key);
        const close = latest?.close ?? null;
        const volume = latestCandle?.volume ?? null;
        const pricePass = close !== null && (policy.minPrice <= 0 || close >= policy.minPrice);
        const volumePass = true;
        const turnoverPass = policy.minTurnoverRatio <= 0 || (metric?.turnoverRatio != null && metric.turnoverRatio >= policy.minTurnoverRatio);
        // Bollinger scans cover every COMMON_STOCK. Do not apply turnover
        // scanner market-cap/turnover thresholds (KIS metrics may be null).
        const commonMarketCapPass = true;
        const commonTurnoverPass = true;
        const passesFilters = pricePass && volumePass && turnoverPass;
        const touchState = !latest ? "NONE" : latest.close < latest.lower ? "BELOW" : latest.close <= latest.lower ? "TOUCH" : "NONE";
        const inMiddleToLower = Boolean(latest && latest.close >= latest.lower && latest.close <= latest.middle);
        const signal = calculateObvAdlSignal(candles, policy.obvSignalPeriod, policy.adlSignalPeriod);
        const signalPass = true;
        const recentTouch = findRecentLowerBandTouch(points);
        const priceCondition = policy.zone === "MIDDLE_TO_LOWER" ? inMiddleToLower : recentTouch.qualifies;
        const qualifies = Boolean(latest && passesFilters && signalPass && priceCondition);
        const status = !latest ? "INSUFFICIENT_HISTORY" : !passesFilters || !signalPass ? "FILTERED" : qualifies && policy.zone === "MIDDLE_TO_LOWER" ? "QUALIFIED_MIDDLE_TO_LOWER" : qualifies && recentTouch.isCurrent ? (touchState === "BELOW" ? "QUALIFIED_BELOW" : "QUALIFIED_TOUCH") : qualifies ? "QUALIFIED_RETOUCH" : "NOT_TOUCHING";
        results.push({ market: instrument.market, code: instrument.code, name: instrument.name ?? "", status, qualifies, touchState, reasonCode: !latest ? "INSUFFICIENT_HISTORY" : !signalPass ? "OBV_ADL_SIGNAL_REQUIRED" : policy.zone !== "MIDDLE_TO_LOWER" && !recentTouch.qualifies ? "NO_RECENT_LOWER_TOUCH" : undefined, candleCount: candles.length, latestCandleDate: latest?.date ?? null, close, volume, marketCap: metric?.marketCap ?? null, turnoverRatio: metric?.turnoverRatio ?? null, band: latest ?? null, obvAboveSignal: signal.obvAboveSignal, adlAboveSignal: signal.adlAboveSignal, reboundState: undefined, breakoutDate: null, retestDistancePercent: null, filter: { minPrice: pricePass, minVolume: volumePass, commonMarketCap: commonMarketCapPass, minTurnoverRatio: turnoverPass, commonTurnoverRatio: commonTurnoverPass }, error: !latest ? `insufficient valid candles (${candles.length}/${policy.period})` : undefined });
      } catch (error) {
        results.push({ market: instrument.market, code: instrument.code, name: instrument.name ?? "", status: "FAILED", qualifies: false, touchState: "NONE", candleCount: 0, latestCandleDate: null, close: null, volume: null, marketCap: null, turnoverRatio: null, band: null, filter: { minPrice: false, minVolume: false, minTurnoverRatio: false, commonMarketCap: false, commonTurnoverRatio: false }, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, instruments.length)) }, worker));
  const calculationDurationMs = Math.round(performance.now() - calculationStartedAt);
  results.sort((a, b) => Number(b.qualifies) - Number(a.qualifies) || a.market.localeCompare(b.market) || a.code.localeCompare(b.code));
  const successCount = results.filter((result) => result.status !== "FAILED" && result.status !== "INSUFFICIENT_HISTORY").length;
  const failureCount = results.filter((result) => result.status === "FAILED" || result.status === "INSUFFICIENT_HISTORY").length;
  const universeAvailable = Boolean((context.universe.universe as any).ok) && instruments.length > 0;
  const complete = universeAvailable && successCount === instruments.length && failureCount === 0;
  const status = !universeAvailable || (results.length > 0 && successCount === 0) ? "FAILED" : complete ? "COMPLETED" : "PARTIAL";
  const output = {
    ok: complete,
    status,
    checkedAt: new Date().toISOString(),
    sourceCheckedAt,
    durationMs: Date.now() - startedAt,
    scanMetrics: { candleRowCount, calculationDurationMs, totalDurationMs: 0 },
    universeAvailable,
    universe: context.universe.universe,
    policy,
    dataPolicy: { source: "us_instrument_universe_candles", timeframe, completedDailyCandleOnly: false, exclusionRule: "최신 저장 봉부터 사용", bandCalculation: "종가 기반", zone: policy.zone, touchRule: policy.zone === "MIDDLE_TO_LOWER" ? "최근 봉 종가가 하단선 이상·중단선 이하" : "최근 봉 또는 직전 거래일 종가가 해당 봉의 하단선 이하", indicatorFilter: "비활성화", commonFilter: { applied: false, reason: "COMMON_STOCK 전체 대상" } },
    instrumentCount: instruments.length,
    successCount,
    failureCount,
    statistics: { qualifiedTouch: results.filter((r) => r.status === "QUALIFIED_TOUCH").length, qualifiedBelow: results.filter((r) => r.status === "QUALIFIED_BELOW").length, qualifiedMiddleToLower: results.filter((r) => r.status === "QUALIFIED_MIDDLE_TO_LOWER").length, filtered: results.filter((r) => r.status === "FILTERED").length, insufficientHistory: results.filter((r) => r.status === "INSUFFICIENT_HISTORY").length, failed: results.filter((r) => r.status === "FAILED").length },
    filterExcludedCount: results.filter((result) => result.status === "FILTERED").length,
    qualified: results.filter((result) => result.qualifies),
    results,
    cacheHit: false,
  };
  output.scanMetrics.totalDurationMs = Math.round(performance.now() - scanStartedAt);
  if (complete && !options.context && RESULT_CACHE_TTL_MS > 0) resultCache.set(cacheKey, { expiresAt: Date.now() + RESULT_CACHE_TTL_MS, value: output });
  return output;
}
