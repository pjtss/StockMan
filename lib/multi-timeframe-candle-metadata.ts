export type RawFetchedAt = Date | string | null;

/** Normalize only the candle timestamps that are included in scan output. */
export function normalizeCandleFetchedAt(value: RawFetchedAt): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
