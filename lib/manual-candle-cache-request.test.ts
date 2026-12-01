import { describe, expect, it } from "vitest";
import { parseManualCandleCacheRequest } from "@/lib/manual-candle-cache-request";

describe("parseManualCandleCacheRequest", () => {
  it.each([
    [{ market: "US", timeframe: "D" }, { market: "US", timeframe: "D" }],
    [{ market: "KR", timeframe: "W" }, { market: "KR", timeframe: "W" }],
    [{ market: "KR", timeframe: "M" }, { market: "KR", timeframe: "M" }],
  ])("accepts a supported market and timeframe", (input, expected) => {
    expect(parseManualCandleCacheRequest(input)).toEqual(expected);
  });

  it.each([
    null,
    [],
    {},
    { market: "JP", timeframe: "D" },
    { market: "US", timeframe: "1m" },
    { market: "KR", timeframe: "M", force: true },
  ])("rejects invalid request %j", (input) => {
    expect(parseManualCandleCacheRequest(input)).toBeNull();
  });
});
