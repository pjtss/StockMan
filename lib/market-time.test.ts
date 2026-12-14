import { describe, expect, it } from "vitest";
import { getZonedDateParts, isDaylightSavingTime, isMarketOpenAt, marketSessionDate } from "./market-time";

describe("market-time", () => {
  it("uses New York DST rules for seasonal US market-time conversion", () => {
    const winterOpen = new Date("2026-01-15T14:30:00.000Z");
    const summerOpen = new Date("2026-07-15T13:30:00.000Z");
    expect(isDaylightSavingTime(winterOpen)).toBe(false);
    expect(isDaylightSavingTime(summerOpen)).toBe(true);
    expect(getZonedDateParts(winterOpen, "America/New_York")).toMatchObject({ hour: 9, minute: 30 });
    expect(getZonedDateParts(summerOpen, "America/New_York")).toMatchObject({ hour: 9, minute: 30 });
  });

  it("detects regular sessions by exchange-local weekday and time", () => {
    expect(isMarketOpenAt(new Date("2026-07-15T13:30:00Z"), "America/New_York")).toBe(true);
    expect(isMarketOpenAt(new Date("2026-07-15T20:00:00Z"), "America/New_York")).toBe(false);
    expect(isMarketOpenAt(new Date("2026-07-18T15:00:00Z"), "America/New_York")).toBe(false);
  });

  it("returns stable exchange-local session dates", () => {
    expect(marketSessionDate(new Date("2026-07-15T02:00:00Z"), "America/New_York")).toBe("2026-07-14");
  });
});
