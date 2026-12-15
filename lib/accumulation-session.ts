import { validTradingDate } from "./accumulation-screener-core";

export type AccumulationRegion = "KR" | "US";
const formatters = {
  KR: new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  US: new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
};
function localClock(region: AccumulationRegion, timestamp: Date): string {
  return formatters[region].format(timestamp).replace(/[- :]/g, "");
}
export function cacheDateCutoff(region: AccumulationRegion, asOf: Date): string {
  const clock = localClock(region, asOf), date = clock.slice(0, 8);
  if (clock.slice(8) >= (region === "KR" ? "1530" : "1600")) return date;
  const previous = new Date(date.slice(0, 4) + "-" + date.slice(4, 6) + "-" + date.slice(6) + "T00:00:00Z");
  previous.setUTCDate(previous.getUTCDate() - 1);
  return previous.toISOString().slice(0, 10).replaceAll("-", "");
}

/** Conservative regular-close check. No inferred early closes or holiday calendar. */
export function createClosedCandleCheck(region: AccumulationRegion, asOf: Date) {
  const clocks = new Map<string | number, { fetchedMs: number; clock: string }>();
  let lastFetchedAt: string | number | undefined;
  let lastFetchedMs = NaN;
  const tradingDates = new Map<string, boolean>();
  const closeInstants = new Map<string, number | null>();
  // Interpret a formatted local minute as UTC solely to calculate the zone offset.
  const clockAsUtc = (clock: string) => Date.parse(clock.slice(0, 4) + "-" + clock.slice(4, 6) + "-"
    + clock.slice(6, 8) + "T" + clock.slice(8, 10) + ":" + clock.slice(10, 12) + ":00Z");
  const closeInstant = (date: string): number | null => {
    const cached = closeInstants.get(date);
    if (cached !== undefined) return cached;
    let result: number | null = null;
    // Unusual historical dates or offset transitions retain the original clock comparison.
    if (/^(20[0-9]{2})[0-9]{4}$/.test(date)) {
      const targetClock = date + (region === "KR" ? "1530" : "1600");
      const target = clockAsUtc(targetClock);
      let candidate = target + (region === "KR" ? -9 : 5) * 3600000;
      candidate += target - clockAsUtc(localClock(region, new Date(candidate)));
      const offset = target - candidate;
      const margin = 36 * 3600000;
      if (Number.isFinite(candidate) && localClock(region, new Date(candidate)) === targetClock
        && clockAsUtc(localClock(region, new Date(candidate - margin))) - (candidate - margin) === offset
        && clockAsUtc(localClock(region, new Date(candidate + margin))) - (candidate + margin) === offset) result = candidate;
    }
    if (closeInstants.size >= 4096) closeInstants.delete(closeInstants.keys().next().value!);
    closeInstants.set(date, result);
    return result;
  };
  return (date: string, updatedAt: string | number): boolean => {
    let valid = tradingDates.get(date);
    if (valid === undefined) {
      valid = validTradingDate(date);
      if (tradingDates.size >= 4096) tradingDates.delete(tradingDates.keys().next().value!);
      tradingDates.set(date, valid);
    }
    if (!valid) return false;
    const close = closeInstant(date);
    if (close !== null) {
      // Consecutive bars often share a fetch timestamp. A single-entry cache
      // avoids allocation and eviction costs when every bar has a unique one.
      if (updatedAt !== lastFetchedAt) {
        lastFetchedMs = typeof updatedAt === "number" ? updatedAt : Date.parse(updatedAt);
        lastFetchedAt = updatedAt;
      }
      const fetchedMs = lastFetchedMs;
      return Number.isFinite(fetchedMs) && fetchedMs <= asOf.getTime() && fetchedMs >= close;
    }
    let entry = clocks.get(updatedAt);
    if (!entry) {
      const fetched = new Date(updatedAt);
      const fetchedMs = fetched.getTime();
      if (!Number.isFinite(fetchedMs)) return false;
      entry = { fetchedMs, clock: localClock(region, fetched) };
      if (clocks.size >= 4096) clocks.delete(clocks.keys().next().value!);
      clocks.set(updatedAt, entry);
    }
    return entry.fetchedMs <= asOf.getTime() && entry.clock >= date + (region === "KR" ? "1530" : "1600");
  };
}
