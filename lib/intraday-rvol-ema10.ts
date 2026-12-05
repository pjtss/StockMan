import type { HourCandle } from "@/lib/daytrade-60m-confirmation";

export type DailyVolumeCandle = { date: string; volume: number; updatedAt: string | null };

/** Daily RVOL follows evaluateDayTradeSignal: latest daily volume / prior 20 daily bars. */
export function calculateDailyRvol(candles: DailyVolumeCandle[]) {
  const ordered = [...candles].filter((candle) => /^\d{8}$/.test(candle.date) && Number.isFinite(candle.volume) && candle.volume >= 0).sort((a, b) => a.date.localeCompare(b.date));
  if (ordered.length < 21) return null;
  const latest = ordered.at(-1)!;
  const prior = ordered.slice(-21, -1);
  const averageVolume = prior.reduce((sum, candle) => sum + candle.volume, 0) / prior.length;
  if (!(averageVolume > 0)) return null;
  return { latest, averageVolume, rvol: latest.volume / averageVolume };
}

/** Latest completed 60-minute volume relative to the previous 10 complete hours. */
export function calculateIntradayRvol(bars: HourCandle[]) {
  const ordered = [...bars].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  if (ordered.length < 11) return null;
  const latest = ordered.at(-1)!;
  const prior = ordered.slice(-11, -1);
  if (latest.volume == null || prior.some((bar) => bar.volume == null)) return null;
  const averageVolume = prior.reduce((sum, bar) => sum + Number(bar.volume), 0) / prior.length;
  if (!(averageVolume > 0)) return null;
  return { latest, averageVolume, rvol: Number(latest.volume) / averageVolume };
}
