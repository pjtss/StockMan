import type { UsDailyCandle } from "@/lib/kis-us-daily-price";
import { getZonedDateParts } from "@/lib/market-time";

/** KIS daily candles use the US market's calendar date, not the KST date. */
export function currentUsMarketDate(value = new Date()) {
  const parts = getZonedDateParts(value, "America/New_York");
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  // KIS has no Saturday/Sunday candle. Use Friday during the weekend.
  if (parts.weekday === "Sat") date.setUTCDate(date.getUTCDate() - 1);
  if (parts.weekday === "Sun") date.setUTCDate(date.getUTCDate() - 2);
  return date.toISOString().slice(0, 10).replaceAll("-", "");
}

export function dateKey(value: string) {
  return value.replace(/[^0-9]/g, "");
}

/** Historical indicators must not consume a partially formed current-session candle. */
export function excludeCurrentUsMarketCandle(candles: UsDailyCandle[], marketDate = currentUsMarketDate()) {
  return candles.filter((candle) => dateKey(candle.date) !== marketDate);
}
