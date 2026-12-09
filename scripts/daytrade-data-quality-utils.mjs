const DATE_KEY = /^(\d{4})-?(\d{2})-?(\d{2})$/;

function utcDay(value) {
  const match = DATE_KEY.exec(String(value ?? ""));
  if (!match) return null;
  const [, year, month, day] = match;
  const timestamp = Date.UTC(Number(year), Number(month) - 1, Number(day));
  const date = new Date(timestamp);
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return null;
  return timestamp;
}

export function calendarAgeDays(dateValue, asOfValue) {
  const date = utcDay(dateValue);
  const asOf = utcDay(asOfValue);
  if (date === null || asOf === null || date > asOf) return null;
  return Math.floor((asOf - date) / 86_400_000);
}

export function marketDateKey(at, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}${values.month}${values.day}`;
}

export function assessDailyResearchReadiness({ dates = 0, ageCalendarDays = null }, { minimumDates = 60, maximumAgeCalendarDays = 7 } = {}) {
  if (!Number.isFinite(Number(dates)) || Number(dates) < 1 || ageCalendarDays === null) return "MISSING_DATA";
  if (Number(dates) < minimumDates) return "INSUFFICIENT_HISTORY";
  if (ageCalendarDays < 0 || ageCalendarDays > maximumAgeCalendarDays) return "STALE_DATA";
  return "READY";
}

export function assessIntradayResearchReadiness({ dates = 0 }, minimumDates = 20) {
  if (!Number.isFinite(Number(dates)) || Number(dates) < 1) return "MISSING_DATA";
  return Number(dates) >= minimumDates ? "READY" : "INSUFFICIENT_INTRADAY_HISTORY";
}
