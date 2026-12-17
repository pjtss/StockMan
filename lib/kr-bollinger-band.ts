import { bollingerWindowStatistics } from "@/lib/bollinger-window-statistics";
import { orderCandlesAscending } from "@/lib/candle-date-order";
import { performance } from "node:perf_hooks";
import { loadFeatureModuleSettings } from "@/lib/feature-module-settings";
import { loadStoredKrInstrumentScopes } from "@/lib/kr-instruments";
import {
  loadCachedKrDailyCandlesBulk,
} from "@/lib/kr-daily-price-cache";
import type { OHLCVCandle } from "@/lib/kis-chart";
import { calculateObvAdlSignal } from "@/lib/daily-obv-adl-filter";
import { findRecentLowerBandTouch } from "@/lib/bollinger-lower-touch";
import { getKisCacheSourceTimestamp } from "@/lib/kis-cache";
import { KR_MARKET_CAP_MAX_AGE_HOURS, loadKrMarketCapSnapshots, meetsKrMarketCapFloorKrw } from "@/lib/kr-market-cap";
const RESULT_CACHE_TTL_MS = Math.max(0, Number(process.env.BOLLINGER_RESULT_CACHE_TTL_MS ?? 30000) || 30000);
const resultCache = new Map<string, { expiresAt: number; value: any }>();

export type KrBollingerPolicy = {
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
export type KrBollingerResult = {
  market: string;
  code: string;
  name: string;
  status: "QUALIFIED_TOUCH" | "QUALIFIED_BELOW" | "QUALIFIED_RETOUCH" | "QUALIFIED_MIDDLE_TO_LOWER" | "NOT_TOUCHING" | "FILTERED" | "INSUFFICIENT_HISTORY" | "FAILED";
  qualifies: boolean;
  candleCount: number;
  latestCandleDate: string | null;
  latestCandleUpdatedAt: string | null;
  close: number | null;
  low: number | null;
  volume: number | null;
  marketCap: number | null;
  turnoverRatio: number | null;
  band: {
    date: string;
    close: number;
    low: number;
    middle: number;
    upper: number;
    lower: number;
    distanceToLowerPercent: number;
  } | null;
  filter: { minPrice: boolean; minVolume: boolean; minTurnoverRatio: boolean; marketCap?: boolean };
  error?: string;
  touchState: "TOUCH" | "BELOW" | "NONE";
  reasonCode?: string;
  obvAboveSignal?: boolean;
  adlAboveSignal?: boolean;
  reboundState?: "RETOUCH_AFTER_BREAKOUT" | "BREAKOUT_BELOW" | "NO_REBOUND";
  breakoutDate?: string | null;
  retestDistancePercent?: number | null;
};
const defaults: KrBollingerPolicy = {
  timeframe: "D",
  period: 20,
  stdDevMultiplier: 2,
  minPrice: 0,
  minVolume: 0,
  minTurnoverRatio: 0,
  zone: "LOWER_OR_BELOW",
};
export async function loadKrBollingerPolicy(moduleKey: "kr-bollinger-band" | "kr-bollinger-middle-lower" = "kr-bollinger-band") {
  const s = await loadFeatureModuleSettings(moduleKey);
  const p = (s.featureSettings?.krBollingerPolicy ??
    {}) as Partial<KrBollingerPolicy>;
  return {
    ...defaults,
    timeframe: p.timeframe === "W" || p.timeframe === "M" ? p.timeframe : "D",
    period: Math.max(2, Math.floor(Number(p.period ?? defaults.period))),
    stdDevMultiplier: Math.max(0.1, Number(p.stdDevMultiplier ?? 2)),
    minPrice: Math.max(0, Number(p.minPrice ?? 0)),
    minVolume: Math.max(0, Number(p.minVolume ?? 0)),
    minTurnoverRatio: Math.max(0, Number(p.minTurnoverRatio ?? 0)),
    zone: p.zone === "MIDDLE_TO_LOWER" ? "MIDDLE_TO_LOWER" : "LOWER_OR_BELOW",
    requireObvAdlSignal: p.requireObvAdlSignal !== false,
    obvSignalPeriod: Math.max(2, Math.floor(Number(p.obvSignalPeriod ?? 9))),
    adlSignalPeriod: Math.max(2, Math.floor(Number(p.adlSignalPeriod ?? 9))),
    reboundAfterBreakout: p.reboundAfterBreakout !== false,
    reboundLookback: Math.max(1, Math.floor(Number(p.reboundLookback ?? 3))),
    reboundTolerancePercent: Math.max(0, Number(p.reboundTolerancePercent ?? 0.5)),
  };
}
export function calculateKrBollingerBands(
  candles: OHLCVCandle[],
  period = 20,
  multiplier = 2,
) {
  const rows = orderCandlesAscending(candles.filter(
      (c) =>
        Number.isFinite(c.close) &&
        c.close > 0 &&
        Number.isFinite(c.low) &&
        c.low > 0,
    ));
  const points: any[] = [];
  for (let i = period - 1; i < rows.length; i++) {
    const { middle, variance } = bollingerWindowStatistics(rows, i, period);
    const dev = Math.sqrt(variance);
    const lower = middle - multiplier * dev;
    const upper = middle + multiplier * dev;
    const widthPercent = middle === 0 ? 0 : Number((((upper - lower) / Math.abs(middle)) * 100).toFixed(4));
    const previous = points.at(-1);
    points.push({
      date: rows[i].date,
      close: rows[i].close,
      low: rows[i].low,
      middle: Number(middle.toFixed(6)),
      upper: Number(upper.toFixed(6)),
      lower: Number(lower.toFixed(6)),
      distanceToLowerPercent:
        lower === 0
          ? 0
          : Number(
              (((rows[i].close - lower) / Math.abs(lower)) * 100).toFixed(4),
            ),
    });
    points[points.length - 1].widthPercent = widthPercent;
    points[points.length - 1].widthExpanding = previous ? widthPercent > previous.widthPercent : false;
  }
  return points;
}
export async function scanStoredKrBollingerBands(
  options: { policy?: Partial<KrBollingerPolicy>; moduleKey?: "kr-bollinger-band" | "kr-bollinger-middle-lower"; sourceCheckedAt?: string } = {},
) {
  const scanStartedAt = performance.now();
  const sourceCheckedAt = options.sourceCheckedAt ?? await getKisCacheSourceTimestamp();
  const moduleKey = options.moduleKey ?? "kr-bollinger-band";
  const loaded = await loadKrBollingerPolicy(moduleKey);
  const overrides = options.policy ?? {};
  const policy = {
    timeframe: overrides.timeframe === "W" || overrides.timeframe === "M"
      ? overrides.timeframe
      : loaded.timeframe,
    period: Math.max(2, Math.floor(Number(overrides.period ?? loaded.period))),
    stdDevMultiplier: Math.max(
      0.1,
      Number(overrides.stdDevMultiplier ?? loaded.stdDevMultiplier),
    ),
    minPrice: Math.max(0, Number(overrides.minPrice ?? loaded.minPrice)),
    minVolume: Math.max(0, Number(overrides.minVolume ?? loaded.minVolume)),
    minTurnoverRatio: Math.max(
      0,
      Number(overrides.minTurnoverRatio ?? loaded.minTurnoverRatio),
    ),
    zone: overrides.zone === "MIDDLE_TO_LOWER" || loaded.zone === "MIDDLE_TO_LOWER" ? "MIDDLE_TO_LOWER" : "LOWER_OR_BELOW",
    requireObvAdlSignal: overrides.requireObvAdlSignal ?? loaded.requireObvAdlSignal,
    obvSignalPeriod: Math.max(2, Math.floor(Number(overrides.obvSignalPeriod ?? loaded.obvSignalPeriod ?? 9))),
    adlSignalPeriod: Math.max(2, Math.floor(Number(overrides.adlSignalPeriod ?? loaded.adlSignalPeriod ?? 9))),
    reboundAfterBreakout: overrides.reboundAfterBreakout ?? loaded.reboundAfterBreakout,
    reboundLookback: Math.max(1, Math.floor(Number(overrides.reboundLookback ?? loaded.reboundLookback ?? 3))),
    reboundTolerancePercent: Math.max(0, Number(overrides.reboundTolerancePercent ?? loaded.reboundTolerancePercent ?? 0.5)),
  } as KrBollingerPolicy;
  const universe = await loadStoredKrInstrumentScopes();
  const marketCaps = await loadKrMarketCapSnapshots(universe.scopes);
  const timeframe = (policy.timeframe ?? "D") as "D" | "W" | "M";
  const universeAvailable = universe.universe.ok === true && universe.scopes.length > 0;
  const cacheKey = JSON.stringify({ policy, universe: universe.scopes.map((scope) => `${scope.market}:${scope.code}`).sort(), marketCaps: [...marketCaps.entries()].sort(([a], [b]) => a.localeCompare(b)) });
  if (universeAvailable && RESULT_CACHE_TTL_MS > 0) {
    const cached = resultCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && cached.value.ok === true && cached.value.universeAvailable === true) return { ...cached.value, cacheHit: true };
  }
  const candles = await loadCachedKrDailyCandlesBulk(
    universe.scopes,
    Math.max(100, policy.period + 1),
    timeframe,
  );
  // Candle-only filters remain authoritative for this scanner.
  // reusable; a positive turnover threshold intentionally yields FILTERED
  // until a replacement quote cache is configured.
  const metrics = new Map<string, { marketCap: number | null; turnoverRatio: number | null }>();
  const results: KrBollingerResult[] = [];
  let candleRowCount = 0;
  const calculationStartedAt = performance.now();
  for (const item of universe.scopes) {
    const key = `${item.market}:${item.code}`;
    try {
      const series = candles.get(key) ?? [];
      candleRowCount += series.length;
      const points = calculateKrBollingerBands(
        series,
        policy.period,
        policy.stdDevMultiplier,
      );
      const band = points.length > 0 ? points[points.length - 1] : null;
      const latest = band
        ? (series.find((c) => c.date === band.date) ?? null)
        : null;
    const metric = metrics.get(key) ?? { marketCap: marketCaps.get(`${item.market}:${item.code}`) ?? null, turnoverRatio: null };
      const pricePass =
        band !== null &&
        (policy.minPrice <= 0 || band.close >= policy.minPrice);
      const volumePass = true;
      const turnoverPass =
        policy.minTurnoverRatio <= 0 ||
        (metric?.turnoverRatio != null &&
          metric.turnoverRatio >= policy.minTurnoverRatio);
      const marketCapPass = meetsKrMarketCapFloorKrw(metric.marketCap);
      const passes = pricePass && volumePass && turnoverPass && marketCapPass;
      const touchState = !band ? "NONE" : band.close < band.lower ? "BELOW" : band.close <= band.lower ? "TOUCH" : "NONE";
      const inMiddleToLower = Boolean(band && band.close >= band.lower && band.close <= band.middle);
      const signal = calculateObvAdlSignal(series, policy.obvSignalPeriod, policy.adlSignalPeriod);
      const signalPass = true;
      const recentTouch = findRecentLowerBandTouch(points);
      const priceCondition = policy.zone === "MIDDLE_TO_LOWER" ? inMiddleToLower : recentTouch.qualifies;
      const qualifies = Boolean(band && passes && signalPass && priceCondition);
      results.push({
        market: item.market,
        code: item.code,
        name: item.name,
        status: !band
          ? "INSUFFICIENT_HISTORY"
          : !passes || !signalPass
            ? "FILTERED"
            : qualifies
              ? policy.zone === "MIDDLE_TO_LOWER" ? "QUALIFIED_MIDDLE_TO_LOWER" : recentTouch.isCurrent ? (touchState === "BELOW" ? "QUALIFIED_BELOW" : "QUALIFIED_TOUCH") : "QUALIFIED_RETOUCH"
              : "NOT_TOUCHING",
        qualifies,
        touchState,
        reasonCode: !band ? "INSUFFICIENT_HISTORY" : !marketCapPass ? "MARKET_CAP_BELOW_FLOOR_OR_UNKNOWN" : !signalPass ? "OBV_ADL_SIGNAL_REQUIRED" : policy.zone !== "MIDDLE_TO_LOWER" && !recentTouch.qualifies ? "NO_RECENT_LOWER_TOUCH" : undefined,
        candleCount: series.length,
        latestCandleDate: band?.date ?? null,
        latestCandleUpdatedAt: latest?.fetchedAt ?? null,
        close: band?.close ?? null,
        low: band?.low ?? null,
        volume: latest?.volume ?? null,
        marketCap: metric?.marketCap ?? null,
        turnoverRatio: metric?.turnoverRatio ?? null,
        band,
        obvAboveSignal: signal.obvAboveSignal,
        adlAboveSignal: signal.adlAboveSignal,
        reboundState: undefined,
        breakoutDate: null,
        retestDistancePercent: null,
        filter: {
          minPrice: pricePass,
          minVolume: volumePass,
          minTurnoverRatio: turnoverPass,
          marketCap: marketCapPass,
        },
        error: !band
          ? `insufficient valid candles (${series.length}/${policy.period})`
          : undefined,
      });
    } catch (e) {
      results.push({
        market: item.market,
        code: item.code,
        name: item.name,
        status: "FAILED",
        qualifies: false,
        touchState: "NONE",
        candleCount: 0,
        latestCandleDate: null,
        latestCandleUpdatedAt: null,
        close: null,
        low: null,
        volume: null,
        marketCap: null,
        turnoverRatio: null,
        band: null,
        filter: { minPrice: false, minVolume: false, minTurnoverRatio: false, marketCap: false },
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  const calculationDurationMs = Math.round(performance.now() - calculationStartedAt);
  const successCount = results.filter((r) => r.status !== "FAILED" && r.status !== "INSUFFICIENT_HISTORY").length;
  const failureCount = results.filter((r) => r.status === "FAILED" || r.status === "INSUFFICIENT_HISTORY").length;
  const complete = universeAvailable && successCount === universe.scopes.length && failureCount === 0;
  const status = !universeAvailable || (results.length > 0 && successCount === 0) ? "FAILED" : complete ? "COMPLETED" : "PARTIAL";
  const output = {
    ok: complete,
    status,
    checkedAt: new Date().toISOString(),
    sourceCheckedAt,
    universeAvailable,
    universe: universe.universe,
    policy,
    dataPolicy: {
      source: "kr_instrument_universe_candles",
      timeframe,
      marketCapFloorKrwExclusive: 30_000_000_000,
      unknownOrStaleMarketCap: "excluded",
      marketCapSnapshotMaxAgeHours: KR_MARKET_CAP_MAX_AGE_HOURS,
      zone: policy.zone,
      bandCalculation: "종가 기반",
      touchRule: policy.zone === "MIDDLE_TO_LOWER" ? "최근 저장 봉 종가가 하단선 이상·중단선 이하" : "최근 봉 또는 직전 거래일 종가가 해당 봉의 하단선 이하",
      indicatorFilter: "비활성화",
      currentDayExcluded: false,
    },
    instrumentCount: universe.scopes.length,
    scanMetrics: { candleRowCount, calculationDurationMs, totalDurationMs: 0 },
    successCount,
    failureCount,
    statistics: {
      qualifiedTouch: results.filter((r) => r.status === "QUALIFIED_TOUCH").length,
      qualifiedBelow: results.filter((r) => r.status === "QUALIFIED_BELOW").length,
      qualifiedMiddleToLower: results.filter((r) => r.status === "QUALIFIED_MIDDLE_TO_LOWER").length,
      filtered: results.filter((r) => r.status === "FILTERED").length,
      insufficientHistory: results.filter((r) => r.status === "INSUFFICIENT_HISTORY").length,
      failed: results.filter((r) => r.status === "FAILED").length,
    },
    filterExcludedCount: results.filter((r) => r.status === "FILTERED").length,
    qualified: results.filter((r) => r.qualifies),
    results,
    cacheHit: false,
  };
  output.scanMetrics.totalDurationMs = Math.round(performance.now() - scanStartedAt);
  if (complete && RESULT_CACHE_TTL_MS > 0) resultCache.set(cacheKey, { expiresAt: Date.now() + RESULT_CACHE_TTL_MS, value: output });
  return output;
}
