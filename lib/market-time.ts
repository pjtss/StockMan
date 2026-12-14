/** Shared exchange-time helpers. IANA time zones carry the applicable DST rules. */
export function getZonedDateParts(date: Date | number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(date));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    year: Number(values.year), month: Number(values.month), day: Number(values.day),
    hour: Number(values.hour), minute: Number(values.minute), second: Number(values.second),
    weekday: values.weekday,
  };
}

function offsetMinutes(date: Date, timeZone: string) {
  const p = getZonedDateParts(date, timeZone);
  const representedAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return (representedAsUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000;
}

/** Returns true when the zone's current UTC offset differs from its standard (winter) offset. */
export function isDaylightSavingTime(date: Date | number = new Date(), timeZone = "America/New_York") {
  const instant = new Date(date);
  const year = getZonedDateParts(instant, timeZone).year;
  const january = offsetMinutes(new Date(Date.UTC(year, 0, 15, 12)), timeZone);
  const july = offsetMinutes(new Date(Date.UTC(year, 6, 15, 12)), timeZone);
  const standardOffset = Math.min(january, july);
  return offsetMinutes(instant, timeZone) !== standardOffset;
}

export function isMarketOpenAt(date: Date | number, timeZone: string, open = "09:30", close = "16:00") {
  const p = getZonedDateParts(date, timeZone);
  if (p.weekday === "Sat" || p.weekday === "Sun") return false;
  const minute = p.hour * 60 + p.minute;
  const [openHour, openMinute] = open.split(":").map(Number);
  const [closeHour, closeMinute] = close.split(":").map(Number);
  return minute >= openHour * 60 + openMinute && minute < closeHour * 60 + closeMinute;
}

export function marketSessionDate(date: Date | number, timeZone: string) {
  const p = getZonedDateParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}
