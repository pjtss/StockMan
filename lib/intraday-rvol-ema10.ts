import type { HourCandle } from "@/lib/daytrade-60m-confirmation";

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
