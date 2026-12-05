import { evaluateDayTradeSignal, type DayTradeCandle } from "@/lib/daytrade-signal";
import { calculateIntradayRvol } from "@/lib/intraday-rvol-ema10";
import { aggregateSixtyMinuteBars, evaluateSixtyMinuteEma10, type HourCandle, type IntradayPriceObservation } from "@/lib/daytrade-60m-confirmation";

export type PaperDailyCandle = DayTradeCandle & { updatedAt: string | null };
export type PaperCurrentPrice = { price: number; sourceAt: string | null; updatedAt: string | null; timestampBasis?: "SOURCE_CANDLE" | "REQUEST_RECEIVED"; volume?: number | null; cumulativeTradingValue?: number | null };
export type PaperDecisionStatus = "INSUFFICIENT_DATA" | "STALE_DATA" | "NO_TRADE" | "WAITING_FOR_CONFIRMATION" | "BUY_SETUP";
export type StoredPaperIntradayObservation = IntradayPriceObservation & { sourceAt: string };

/** Keep the newest observed price separate from complete-bar calculations. */
export function preparePaperIntradayData(input: { market: "KR" | "US"; observations: StoredPaperIntradayObservation[]; now: Date }) {
  const timeZone = input.market === "KR" ? "Asia/Seoul" : "America/New_York";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(input.now).reduce<Record<string, string>>((result, part) => { result[part.type] = part.value; return result; }, {});
  const sessionDateNow = `${parts.year}${parts.month}${parts.day}`;
  const localMinuteNow = Number(parts.hour) * 60 + Number(parts.minute);
  const observations = [...input.observations].sort((a, b) => `${a.date}${a.localTime}`.localeCompare(`${b.date}${b.localTime}`));
  const hourlyCandles = aggregateSixtyMinuteBars({ market: input.market, observations, sessionDateNow, localMinuteNow });
  const latest = observations.at(-1);
  const currentPrice = latest ? { price: latest.price, sourceAt: latest.sourceAt, updatedAt: latest.updatedAt, timestampBasis: "SOURCE_CANDLE" as const } : null;
  return { currentPrice, hourlyCandles, timeZone };
}

export function calculateDailyAtr(candles: DayTradeCandle[], period = 14): number | null {
  if (!Number.isInteger(period) || period < 2 || candles.length <= period) return null;
  const ordered = [...candles].sort((a, b) => a.date.localeCompare(b.date));
  const ranges = ordered.slice(1).map((candle, index) => Math.max(
    candle.high - candle.low,
    Math.abs(candle.high - ordered[index].close),
    Math.abs(candle.low - ordered[index].close),
  ));
  const recent = ranges.slice(-period);
  return recent.length === period && recent.every((range) => Number.isFinite(range) && range >= 0)
    ? recent.reduce((sum, range) => sum + range, 0) / period
    : null;
}

function isFresh(updatedAt: string | null | undefined, now: Date, maximumAgeMs: number) {
  if (!updatedAt) return false;
  const timestamp = Date.parse(updatedAt);
  const age = now.getTime() - timestamp;
  return Number.isFinite(timestamp) && age >= 0 && age <= maximumAgeMs;
}

/** Research-only judgment. This function never creates or submits an order. */
export function evaluatePaperTradingDecision(input: {
  dailyCandles: PaperDailyCandle[];
  hourlyCandles: HourCandle[];
  currentPrice: PaperCurrentPrice | null;
  now?: Date;
  stopAtrMultiplier?: number;
  rewardRisk?: number;
}) {
  const now = input.now ?? new Date();
  const stopAtrMultiplier = input.stopAtrMultiplier ?? 1;
  const rewardRisk = input.rewardRisk ?? 2;
  const daily = [...input.dailyCandles].sort((a, b) => a.date.localeCompare(b.date));
  const latestDaily = daily.at(-1) ?? null;
  const latestHourly = [...input.hourlyCandles].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)).at(-1) ?? null;
  const currentPrice = input.currentPrice && Number.isFinite(input.currentPrice.price) && input.currentPrice.price > 0 ? input.currentPrice : null;
  const dailySignal = evaluateDayTradeSignal(daily);
  const atr14 = calculateDailyAtr(daily);
  const rvol = calculateIntradayRvol(input.hourlyCandles);
  const hourlyConfirmation = evaluateSixtyMinuteEma10(input.hourlyCandles, 11);
  const currentPriceFresh = isFresh(currentPrice?.sourceAt, now, 15 * 60 * 1000);
  const dailyDataFresh = isFresh(latestDaily?.updatedAt, now, 7 * 24 * 60 * 60 * 1000);
  const hourlyDataFresh = isFresh(latestHourly?.sourceAt, now, 75 * 60 * 1000);

  let status: PaperDecisionStatus = "INSUFFICIENT_DATA";
  if (daily.length >= 35 && currentPrice && atr14 !== null) {
    if (!dailyDataFresh || !currentPriceFresh || !latestHourly || !hourlyDataFresh) status = "STALE_DATA";
    else if (!dailySignal.qualifies) status = "NO_TRADE";
    else if (!rvol || rvol.rvol < 2 || !hourlyConfirmation.qualifies) status = "WAITING_FOR_CONFIRMATION";
    else status = "BUY_SETUP";
  }

  const entryReference = currentPriceFresh && currentPrice ? currentPrice.price : null;
  const stopDistance = atr14 === null ? null : atr14 * stopAtrMultiplier;
  const riskPlan = entryReference !== null && stopDistance !== null && stopDistance > 0
    ? {
        basis: "RESEARCH_ONLY_ATR_SCENARIO",
        entryReference,
        stopPrice: Math.max(0, entryReference - stopDistance),
        targetPrice: entryReference + stopDistance * rewardRisk,
        stopAtrMultiplier,
        rewardRisk,
        riskPerShare: stopDistance,
        rewardPerShare: stopDistance * rewardRisk,
        validatedForProfitability: false as const,
      }
    : null;

  return {
    status,
    researchOnly: true as const,
    orderSubmissionEnabled: false as const,
    currentPrice: currentPrice ? { ...currentPrice, fresh: currentPriceFresh } : null,
    latestDaily: latestDaily ? { date: latestDaily.date, close: latestDaily.close, volume: latestDaily.volume, updatedAt: latestDaily.updatedAt, fresh: dailyDataFresh } : null,
    dailySignal,
    atr14,
    hourly: {
      rvol: rvol?.rvol ?? null,
      minimumRvol: 2,
      close: hourlyConfirmation.close,
      ema10: hourlyConfirmation.ema10,
      qualifies: Boolean(rvol && rvol.rvol >= 2 && hourlyConfirmation.qualifies && hourlyDataFresh),
      status: !hourlyDataFresh && latestHourly ? "STALE_DATA" : hourlyConfirmation.status,
      candleDate: latestHourly?.date ?? null,
      candleTime: latestHourly?.time ?? null,
      dataUpdatedAt: latestHourly?.updatedAt ?? null,
      sourceAt: latestHourly?.sourceAt ?? null,
      candleCount: input.hourlyCandles.length,
      latestVolume: rvol?.latest.volume ?? null,
      prior10AverageVolume: rvol?.averageVolume ?? null,
    },
    riskPlan,
    parameters: { dailyRvolMinimum: 1, hourlyRvolMinimum: 2, minimumHourlyCandles: 11, atrPeriod: 14, stopAtrMultiplier, rewardRisk, currentPriceMaximumAgeMinutes: 15, hourlyMaximumAgeMinutes: 75, dailyMaximumAgeDays: 7 },
    reasons: [
      ...dailySignal.reasons.map((reason) => `DAILY_${reason}`),
      ...(rvol && rvol.rvol >= 2 ? ["HOURLY_RVOL_CONFIRMED"] : ["HOURLY_RVOL_NOT_CONFIRMED"]),
      ...(hourlyConfirmation.qualifies ? ["HOURLY_CLOSE_ABOVE_EMA10"] : ["HOURLY_EMA10_NOT_CONFIRMED"]),
      ...(!currentPriceFresh ? ["CURRENT_PRICE_STALE_OR_MISSING"] : []),
      ...(!dailyDataFresh ? ["DAILY_CANDLE_STALE_OR_MISSING"] : []),
      ...(latestHourly && !hourlyDataFresh ? ["HOURLY_CANDLE_STALE"] : []),
    ],
  };
}

export function evaluatePaperPosition(input: { currentPrice: number; entryPrice: number; atr14: number; stopAtrMultiplier?: number; rewardRisk?: number }) {
  const { currentPrice, entryPrice, atr14 } = input;
  const stopAtrMultiplier = input.stopAtrMultiplier ?? 1;
  const rewardRisk = input.rewardRisk ?? 2;
  if (![currentPrice, entryPrice, atr14, stopAtrMultiplier, rewardRisk].every(Number.isFinite) || currentPrice <= 0 || entryPrice <= 0 || atr14 <= 0 || stopAtrMultiplier <= 0 || rewardRisk <= 0) return null;
  const riskPerShare = atr14 * stopAtrMultiplier;
  const stopPrice = Math.max(0, entryPrice - riskPerShare);
  const targetPrice = entryPrice + riskPerShare * rewardRisk;
  const status = currentPrice <= stopPrice ? "SIMULATED_STOP" : currentPrice >= targetPrice ? "SIMULATED_TARGET" : "SIMULATED_HOLD";
  return { status, entryPrice, currentPrice, stopPrice, targetPrice, riskPerShare, rewardPerShare: riskPerShare * rewardRisk, returnPct: currentPrice / entryPrice - 1 };
}
