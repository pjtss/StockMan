import { describe, expect, it } from "vitest";
import { normalizeCandleFetchedAt } from "./multi-timeframe-candle-metadata";

describe("multi-timeframe candle metadata", () => {
  it("preserves the existing ISO conversion for selected Date and string values", () => {
    const values = [new Date("2026-12-16T01:23:45.678Z"), "2026-12-16T10:23:45.678+09:00"];
    for (const value of values) expect(normalizeCandleFetchedAt(value)).toBe(new Date(value instanceof Date ? value.getTime() : value).toISOString());
  });

  it("keeps nullable fetched-at metadata nullable", () => {
    expect(normalizeCandleFetchedAt(null)).toBeNull();
  });
});
