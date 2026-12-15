import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { featureModuleSettings } from "@/lib/schema";
import { getFeatureModule, type FeatureModuleKey, type FeatureSpecificSettings } from "@/lib/feature-modules";
import { MARKET_RSS_SOURCES } from "@/lib/market-rss-sources";

export type CommonModuleSettings = {
  enabled: boolean;
  startTime: string;
  endTime: string;
  scheduleMode?: "daily-window" | "weekly-range";
  /** Optional weekly-range schedule. */
  startDay?: number;
  endDay?: number;
  cooldownSeconds: number;
  intervalSeconds?: number;
  activeDays: number[];
  updatedAt?: string;
  featureSettings?: FeatureSpecificSettings;
};

const defaultsByModule: Record<FeatureModuleKey, CommonModuleSettings> = {
  "db-retention": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, activeDays: [0, 1, 2, 3, 4, 5, 6], featureSettings: { discordFormat: {} } },
  "instrument-fundamentals": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 86_400, activeDays: [1, 2, 3, 4, 5, 6, 0] },
  "dart-realtime": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, activeDays: [1, 2, 3, 4, 5] },
  "sec-realtime": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, activeDays: [1, 2, 3, 4, 5] },
  "sec-company-facts": { enabled: true, startTime: "08:00", endTime: "08:10", cooldownSeconds: 0, intervalSeconds: 86_400, activeDays: [1, 2, 3, 4, 5, 6, 0], featureSettings: { secCompanyFacts: { ciks: [] } } },
  "sec-smallcap-share-facts": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 0, intervalSeconds: 86_400, activeDays: [1, 2, 3, 4, 5, 6, 0] },
  "sec-edgar": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, activeDays: [1, 2, 3, 4, 5, 6, 0] },
  "market-rss": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 60, activeDays: [1, 2, 3, 4, 5, 6, 0], featureSettings: { marketRss: { enabledSources: [...MARKET_RSS_SOURCES] } } },
  "us-scanners": { enabled: true, startTime: "17:00", endTime: "02:00", cooldownSeconds: 60, intervalSeconds: 30, activeDays: [1, 2, 3, 4, 5] },
  "domestic-trade-intensity": { enabled: true, startTime: "08:00", endTime: "15:30", cooldownSeconds: 60, activeDays: [1, 2, 3, 4, 5] },
  "intraday-mvp": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 60, activeDays: [1, 2, 3, 4, 5], featureSettings: { intradayMvpPolicy: { windowMinutes: 1, thresholdPercent: 1 } } },
  "price-detection": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 60, activeDays: [1, 2, 3, 4, 5], featureSettings: { discordFormat: {} } },
  "us-bollinger-band": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 600, activeDays: [1, 2, 3, 4, 5], featureSettings: { bollingerPolicy: { period: 20, stdDevMultiplier: 2, minPrice: 0, minVolume: 0, minTurnoverRatio: 0, zone: "LOWER_OR_BELOW", requireObvAdlSignal: false, obvSignalPeriod: 9, adlSignalPeriod: 9 } } },
  "us-golden-cross": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 86400, activeDays: [1, 2, 3, 4, 5, 6], featureSettings: { goldenCrossPolicy: { shortPeriod: 9, longPeriod: 20, recentCrossLookback: 5, approachingProximityPercent: 0.5, requireObvAboveSignal: true, requireAdlAboveSignal: true, obvSignalPeriod: 9, adlSignalPeriod: 9 } } },
  "us-bollinger-middle-lower": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 600, activeDays: [1, 2, 3, 4, 5], featureSettings: { bollingerPolicy: { period: 20, stdDevMultiplier: 2, minPrice: 0, minVolume: 0, minTurnoverRatio: 0, zone: "MIDDLE_TO_LOWER", requireObvAdlSignal: false, obvSignalPeriod: 9, adlSignalPeriod: 9 } } },
  "us-minute-bollinger-band": { enabled: true, startTime: "17:00", endTime: "02:00", cooldownSeconds: 120, intervalSeconds: 60, activeDays: [1, 2, 3, 4, 5], featureSettings: { minuteBollingerPolicy: { topN: 30, period: 20, stdDevMultiplier: 2, minChangeRate: 0 } } },
  "us-minute-obv-adl": { enabled: true, startTime: "17:00", endTime: "02:00", cooldownSeconds: 120, intervalSeconds: 60, activeDays: [1, 2, 3, 4, 5], featureSettings: { minuteObvAdlPolicy: { topN: 100, obvSignalPeriod: 9, adlSignalPeriod: 9, requireRisingSignals: true, minChangeRate: 0 } } },
  "kr-bollinger-band": { enabled: true, startTime: "08:00", endTime: "15:30", cooldownSeconds: 60, intervalSeconds: 600, activeDays: [1, 2, 3, 4, 5], featureSettings: { krBollingerPolicy: { period: 20, stdDevMultiplier: 2, minPrice: 0, minVolume: 0, minTurnoverRatio: 0, zone: "LOWER_OR_BELOW", requireObvAdlSignal: false, obvSignalPeriod: 9, adlSignalPeriod: 9 } } },
  "kr-golden-cross": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 86400, activeDays: [1, 2, 3, 4, 5, 6], featureSettings: { goldenCrossPolicy: { shortPeriod: 9, longPeriod: 20, recentCrossLookback: 5, approachingProximityPercent: 0.5, requireObvAboveSignal: true, requireAdlAboveSignal: true, obvSignalPeriod: 9, adlSignalPeriod: 9 } } },
  "kr-bollinger-middle-lower": { enabled: true, startTime: "08:00", endTime: "15:30", cooldownSeconds: 60, intervalSeconds: 600, activeDays: [1, 2, 3, 4, 5], featureSettings: { krBollingerPolicy: { period: 20, stdDevMultiplier: 2, minPrice: 0, minVolume: 0, minTurnoverRatio: 0, zone: "MIDDLE_TO_LOWER", requireObvAdlSignal: false, obvSignalPeriod: 9, adlSignalPeriod: 9 } } },
  "kr-daily-cache": { enabled: true, startTime: "08:00", endTime: "15:30", cooldownSeconds: 60, intervalSeconds: 3_600, activeDays: [1, 2, 3, 4, 5] },
  "us-breaking-news-forwarder": { enabled: true, startTime: "17:00", endTime: "02:00", cooldownSeconds: 60, activeDays: [1, 2, 3, 4, 5] },
  "us-news-radar": { enabled: true, startTime: "17:00", endTime: "02:00", cooldownSeconds: 60, activeDays: [1, 2, 3, 4, 5], featureSettings: { newsLookup: { defaultPeriod: "today" } } },
  "us-daily-indicators": { enabled: false, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 600, activeDays: [1, 2, 3, 4, 5, 6], featureSettings: { evaluation: { mfiThreshold: 30, obvSignalPeriod: 9, obvSignalAboveDays: 3, obvSignalCrossLookback: 5, trendMinScore: 70, trendMinRvol: 1.5, trendMinMfi: 50, trendMaxMfi: 85, trendRequirePriceTrend: true, trendRequireDailyBreakout: true } } },
  "us-obv": { enabled: false, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 60, activeDays: [1, 2, 3, 4, 5, 6] },
  "us-daily-cache": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 3_600, activeDays: [1, 2, 3, 4, 5] },
  "us-obv-divergence-snapshot": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 0, intervalSeconds: 1_800, activeDays: [1, 2, 3, 4, 5, 6, 0] },
  "us-daily-open-cache": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 3_600, activeDays: [1, 2, 3, 4, 5] },
  "us-daily-breakout": { enabled: true, startTime: "09:01", endTime: "09:02", cooldownSeconds: 60, intervalSeconds: 60, activeDays: [1, 2, 3, 4, 5] },
  "discord-delivery-retry": { enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, activeDays: [1, 2, 3, 4, 5, 6, 0] },
};

export async function loadFeatureModuleSettings(key: FeatureModuleKey): Promise<CommonModuleSettings> {
  if (!getFeatureModule(key)) throw new Error("FEATURE_MODULE_NOT_FOUND");
  const db = getDb();
  const rows = await db.select().from(featureModuleSettings).where(eq(featureModuleSettings.moduleKey, key)).limit(1);
  const settings = { ...defaultsByModule[key], ...((rows[0]?.settings || {}) as Partial<CommonModuleSettings>) };
  return { ...settings, scheduleMode: settings.scheduleMode ?? "daily-window", updatedAt: rows[0]?.updatedAt?.toISOString() };
}

export async function saveFeatureModuleSettings(key: FeatureModuleKey, settings: CommonModuleSettings) {
  if (!getFeatureModule(key)) throw new Error("FEATURE_MODULE_NOT_FOUND");
  const validTime = (value: string) => {
    if (!/^\d{2}:\d{2}$/.test(value)) return false;
    const [hours, minutes] = value.split(":").map(Number);
    return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
  };
  if (!validTime(settings.startTime) || !validTime(settings.endTime)) throw new Error("INVALID_SCHEDULE");
  if (settings.scheduleMode !== undefined && settings.scheduleMode !== "daily-window" && settings.scheduleMode !== "weekly-range") throw new Error("INVALID_SCHEDULE_MODE");
  const hasStartDay = settings.startDay !== undefined;
  const hasEndDay = settings.endDay !== undefined;
  if (settings.scheduleMode === "weekly-range" && (!hasStartDay || !hasEndDay)) throw new Error("INVALID_SCHEDULE_DAYS");
  if (hasStartDay !== hasEndDay || (hasStartDay && (!Number.isInteger(settings.startDay) || !Number.isInteger(settings.endDay) || (settings.startDay as number) < 0 || (settings.startDay as number) > 6 || (settings.endDay as number) < 0 || (settings.endDay as number) > 6))) throw new Error("INVALID_SCHEDULE_DAYS");
  if (hasStartDay && settings.startDay === settings.endDay && settings.startTime === settings.endTime) throw new Error("INVALID_SCHEDULE_RANGE");
  if (!Number.isInteger(settings.cooldownSeconds) || settings.cooldownSeconds < 0) throw new Error("INVALID_COOLDOWN");
  const minuteScheduledModules: FeatureModuleKey[] = ["us-daily-indicators", "us-obv", "us-daily-cache", "us-daily-open-cache", "us-daily-breakout", "us-bollinger-band", "us-bollinger-middle-lower", "kr-bollinger-band", "kr-bollinger-middle-lower", "kr-daily-cache"];
  const minimumIntervalSeconds = minuteScheduledModules.includes(key) ? 60 : 5;
  if (settings.intervalSeconds !== undefined && (!Number.isInteger(settings.intervalSeconds) || settings.intervalSeconds < minimumIntervalSeconds)) throw new Error("INVALID_INTERVAL");
  if (key === "instrument-fundamentals" && settings.intervalSeconds !== undefined && settings.intervalSeconds !== 86_400) throw new Error("INVALID_INTERVAL");
  if (key === "us-daily-indicators") {
    const evaluation = settings.featureSettings?.evaluation;
    const validateInteger = (name: string, value: unknown, min: number, max: number) => {
      if (value === undefined) return;
      if (!Number.isInteger(Number(value)) || Number(value) < min || Number(value) > max) throw new Error(`INVALID_${name.toUpperCase()}`);
    };
    validateInteger("obv_signal_period", evaluation?.obvSignalPeriod, 2, 100);
    validateInteger("obv_signal_above_days", evaluation?.obvSignalAboveDays, 1, 20);
    validateInteger("obv_signal_cross_lookback", evaluation?.obvSignalCrossLookback, 1, 30);
    const validateTrend = (name: string, value: unknown, min: number, max?: number) => {
      if (value === undefined) return;
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < min || (max !== undefined && parsed > max)) throw new Error(`INVALID_${name.toUpperCase()}`);
    };
    validateTrend("trend_min_score", evaluation?.trendMinScore, 0, 100);
    validateTrend("trend_min_rvol", evaluation?.trendMinRvol, 0);
    validateTrend("trend_min_mfi", evaluation?.trendMinMfi, 0, 100);
    validateTrend("trend_max_mfi", evaluation?.trendMaxMfi, 0, 100);
    if (evaluation?.trendMinMfi !== undefined && evaluation?.trendMaxMfi !== undefined && Number(evaluation.trendMinMfi) > Number(evaluation.trendMaxMfi)) throw new Error("INVALID_TREND_MFI_RANGE");
    if (evaluation?.trendRequirePriceTrend !== undefined && typeof evaluation.trendRequirePriceTrend !== "boolean") throw new Error("INVALID_TREND_PRICE_POLICY");
    if (evaluation?.trendRequireDailyBreakout !== undefined && typeof evaluation.trendRequireDailyBreakout !== "boolean") throw new Error("INVALID_TREND_BREAKOUT_POLICY");
  }
  if (key === "us-golden-cross" || key === "kr-golden-cross") {
    const policy = settings.featureSettings?.goldenCrossPolicy as any;
    const validate = (name: string, value: unknown, min: number, max?: number) => { if (value === undefined) return; const parsed = Number(value); if (!Number.isInteger(parsed) || parsed < min || (max !== undefined && parsed > max)) throw new Error(`INVALID_GOLDEN_CROSS_${name.toUpperCase()}`); };
    validate("short_period", policy?.shortPeriod, 2, 100); validate("long_period", policy?.longPeriod, 3, 200); validate("recent_cross_lookback", policy?.recentCrossLookback, 1, 30); validate("obv_signal_period", policy?.obvSignalPeriod, 2, 100); validate("adl_signal_period", policy?.adlSignalPeriod, 2, 100);
    if (policy?.approachingProximityPercent !== undefined && (!Number.isFinite(Number(policy.approachingProximityPercent)) || Number(policy.approachingProximityPercent) < 0 || Number(policy.approachingProximityPercent) > 20)) throw new Error("INVALID_GOLDEN_CROSS_PROXIMITY");
    for (const keyName of ["requireObvAboveSignal", "requireAdlAboveSignal"]) if (policy?.[keyName] !== undefined && typeof policy[keyName] !== "boolean") throw new Error(`INVALID_GOLDEN_CROSS_${keyName.toUpperCase()}`);
    if (policy?.shortPeriod !== undefined && policy?.longPeriod !== undefined && Number(policy.shortPeriod) >= Number(policy.longPeriod)) throw new Error("INVALID_GOLDEN_CROSS_PERIOD_ORDER");
  }
  if (key === "us-bollinger-band" || key === "us-bollinger-middle-lower") {
    const policy = settings.featureSettings?.bollingerPolicy as any;
    if (policy?.timeframe !== undefined && !["D", "W", "M"].includes(String(policy.timeframe))) throw new Error("INVALID_BOLLINGER_TIMEFRAME");
    const validateNumber = (name: string, value: unknown, min: number, max?: number) => {
      if (value === undefined) return;
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < min || (max !== undefined && parsed > max)) throw new Error(`INVALID_${name.toUpperCase()}`);
    };
    validateNumber("bollinger_period", policy?.period, 2, 200);
    validateNumber("bollinger_multiplier", policy?.stdDevMultiplier, 0.1, 10);
    validateNumber("bollinger_min_price", policy?.minPrice, 0);
    validateNumber("bollinger_min_volume", policy?.minVolume, 0);
    validateNumber("bollinger_min_turnover_ratio", policy?.minTurnoverRatio, 0);
    for (const name of ["obvSignalPeriod", "adlSignalPeriod"]) { if (policy?.[name] !== undefined && (!Number.isInteger(Number(policy[name])) || Number(policy[name]) < 2 || Number(policy[name]) > 100)) throw new Error(`INVALID_BOLLINGER_${name.toUpperCase()}`); }
    if (policy?.requireObvAdlSignal !== undefined && typeof policy.requireObvAdlSignal !== "boolean") throw new Error("INVALID_BOLLINGER_OBV_ADL_POLICY");
    if (policy?.reboundAfterBreakout !== undefined && typeof policy.reboundAfterBreakout !== "boolean") throw new Error("INVALID_BOLLINGER_REBOUND_POLICY");
    if (policy?.reboundLookback !== undefined && (!Number.isInteger(Number(policy.reboundLookback)) || Number(policy.reboundLookback) < 1 || Number(policy.reboundLookback) > 30)) throw new Error("INVALID_BOLLINGER_REBOUND_LOOKBACK");
    if (policy?.reboundTolerancePercent !== undefined && (!Number.isFinite(Number(policy.reboundTolerancePercent)) || Number(policy.reboundTolerancePercent) < 0 || Number(policy.reboundTolerancePercent) > 10)) throw new Error("INVALID_BOLLINGER_REBOUND_TOLERANCE");
    if (policy?.zone !== undefined && !["LOWER_OR_BELOW", "MIDDLE_TO_LOWER"].includes(String(policy.zone))) throw new Error("INVALID_BOLLINGER_ZONE");
  }
  if (key === "kr-bollinger-band" || key === "kr-bollinger-middle-lower") {
    const policy = settings.featureSettings?.krBollingerPolicy as any;
    if (policy?.timeframe !== undefined && !["D", "W", "M"].includes(String(policy.timeframe))) throw new Error("INVALID_KR_BOLLINGER_TIMEFRAME");
    for (const [name, value, min, max] of [["period", policy?.period, 2, 200], ["multiplier", policy?.stdDevMultiplier, 0.1, 10], ["min_price", policy?.minPrice, 0, undefined], ["min_volume", policy?.minVolume, 0, undefined], ["min_turnover_ratio", policy?.minTurnoverRatio, 0, undefined]] as const) {
      if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < min || (max !== undefined && Number(value) > max))) throw new Error(`INVALID_KR_BOLLINGER_${name.toUpperCase()}`);
    }
    if (policy?.zone !== undefined && !["LOWER_OR_BELOW", "MIDDLE_TO_LOWER"].includes(String(policy.zone))) throw new Error("INVALID_KR_BOLLINGER_ZONE");
    for (const name of ["obvSignalPeriod", "adlSignalPeriod"]) { if (policy?.[name] !== undefined && (!Number.isInteger(Number(policy[name])) || Number(policy[name]) < 2 || Number(policy[name]) > 100)) throw new Error(`INVALID_KR_BOLLINGER_${name.toUpperCase()}`); }
    if (policy?.requireObvAdlSignal !== undefined && typeof policy.requireObvAdlSignal !== "boolean") throw new Error("INVALID_KR_BOLLINGER_OBV_ADL_POLICY");
    if (policy?.reboundAfterBreakout !== undefined && typeof policy.reboundAfterBreakout !== "boolean") throw new Error("INVALID_KR_BOLLINGER_REBOUND_POLICY");
    if (policy?.reboundLookback !== undefined && (!Number.isInteger(Number(policy.reboundLookback)) || Number(policy.reboundLookback) < 1 || Number(policy.reboundLookback) > 30)) throw new Error("INVALID_KR_BOLLINGER_REBOUND_LOOKBACK");
    if (policy?.reboundTolerancePercent !== undefined && (!Number.isFinite(Number(policy.reboundTolerancePercent)) || Number(policy.reboundTolerancePercent) < 0 || Number(policy.reboundTolerancePercent) > 10)) throw new Error("INVALID_KR_BOLLINGER_REBOUND_TOLERANCE");
  }
  if (key === "us-news-radar") {
    const period = settings.featureSettings?.newsLookup?.defaultPeriod;
    if (period !== undefined && !["today", "3d", "7d", "1m"].includes(period)) throw new Error("INVALID_NEWS_DEFAULT_PERIOD");
  }
  if (key === "us-minute-bollinger-band") {
    const policy = settings.featureSettings?.minuteBollingerPolicy;
    if (policy?.topN !== undefined && (!Number.isInteger(Number(policy.topN)) || Number(policy.topN) < 1 || Number(policy.topN) > 100)) throw new Error("INVALID_MINUTE_BOLLINGER_TOP_N");
    if (policy?.period !== undefined && (!Number.isInteger(Number(policy.period)) || Number(policy.period) < 2 || Number(policy.period) > 120)) throw new Error("INVALID_MINUTE_BOLLINGER_PERIOD");
    if (policy?.stdDevMultiplier !== undefined && (!Number.isFinite(Number(policy.stdDevMultiplier)) || Number(policy.stdDevMultiplier) <= 0)) throw new Error("INVALID_MINUTE_BOLLINGER_MULTIPLIER");
    if (policy?.minChangeRate !== undefined && !Number.isFinite(Number(policy.minChangeRate))) throw new Error("INVALID_MINUTE_BOLLINGER_RATE");
  }
  if (key === "us-minute-obv-adl") {
    const policy = settings.featureSettings?.minuteObvAdlPolicy as any;
    if (policy?.topN !== undefined && (!Number.isInteger(Number(policy.topN)) || Number(policy.topN) < 1 || Number(policy.topN) > 100)) throw new Error("INVALID_MINUTE_OBV_ADL_TOP_N");
    for (const name of ["obvSignalPeriod", "adlSignalPeriod"]) if (policy?.[name] !== undefined && (!Number.isInteger(Number(policy[name])) || Number(policy[name]) < 2 || Number(policy[name]) > 100)) throw new Error(`INVALID_MINUTE_OBV_ADL_${name.toUpperCase()}`);
    if (policy?.requireRisingSignals !== undefined && typeof policy.requireRisingSignals !== "boolean") throw new Error("INVALID_MINUTE_OBV_ADL_RISING");
    if (policy?.minChangeRate !== undefined && !Number.isFinite(Number(policy.minChangeRate))) throw new Error("INVALID_MINUTE_OBV_ADL_RATE");
  }
  if (key === "intraday-mvp") {
    const policy = settings.featureSettings?.intradayMvpPolicy;
    if (policy?.windowMinutes !== undefined && ![1, 5].includes(Number(policy.windowMinutes))) throw new Error("INVALID_INTRADAY_WINDOW_MINUTES");
    if (policy?.thresholdPercent !== undefined && (!Number.isFinite(Number(policy.thresholdPercent)) || Number(policy.thresholdPercent) <= 0 || Number(policy.thresholdPercent) > 100)) throw new Error("INVALID_INTRADAY_THRESHOLD_PERCENT");
  }
  if (!Array.isArray(settings.activeDays) || settings.activeDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw new Error("INVALID_ACTIVE_DAYS");
  const db = getDb();
  const updatedAt = new Date();
  const existing = await db.select().from(featureModuleSettings).where(eq(featureModuleSettings.moduleKey, key)).limit(1);
  const merged = { ...(existing[0]?.settings || {}), ...settings };
  await db.insert(featureModuleSettings).values({ moduleKey: key, settings: merged, updatedAt }).onConflictDoUpdate({ target: featureModuleSettings.moduleKey, set: { settings: merged, updatedAt } });
  return { ...settings, updatedAt: updatedAt.toISOString() };
}
