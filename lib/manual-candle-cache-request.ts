export type ManualCandleCacheRequest = {
  market: "KR" | "US";
  timeframe: "D" | "W" | "M";
};

/** Strict request contract used by the authenticated manual refresh endpoint. */
export function parseManualCandleCacheRequest(value: unknown): ManualCandleCacheRequest | null {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => key !== "market" && key !== "timeframe")) return null;
  if ((input.market !== "KR" && input.market !== "US") || (input.timeframe !== "D" && input.timeframe !== "W" && input.timeframe !== "M")) return null;
  return { market: input.market, timeframe: input.timeframe };
}
