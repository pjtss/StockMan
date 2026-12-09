import { describe, expect, it } from "vitest";
import { assessDailyResearchReadiness, assessIntradayResearchReadiness, calendarAgeDays, marketDateKey } from "./daytrade-data-quality-utils.mjs";

describe("day-trade research data readiness", () => {
  it("calculates strict calendar ages and rejects invalid or future dates", () => {
    expect(calendarAgeDays("20261027", "20261204")).toBe(38);
    expect(calendarAgeDays("2026-12-05", "20261204")).toBeNull();
    expect(calendarAgeDays("20260230", "20261204")).toBeNull();
    expect(calendarAgeDays(null, "20261204")).toBeNull();
  });

  it("uses each exchange's local date at a UTC boundary", () => {
    const at = new Date("2026-12-04T01:00:00.000Z");
    expect(marketDateKey(at, "Asia/Seoul")).toBe("20261204");
    expect(marketDateKey(at, "America/New_York")).toBe("20261203");
  });

  it("fails daily readiness closed for missing, short, or stale history", () => {
    expect(assessDailyResearchReadiness({ dates: 0, ageCalendarDays: null })).toBe("MISSING_DATA");
    expect(assessDailyResearchReadiness({ dates: 59, ageCalendarDays: 0 })).toBe("INSUFFICIENT_HISTORY");
    expect(assessDailyResearchReadiness({ dates: 60, ageCalendarDays: 8 })).toBe("STALE_DATA");
    expect(assessDailyResearchReadiness({ dates: 60, ageCalendarDays: 7 })).toBe("READY");
  });

  it("keeps intraday strategy promotion blocked until 20 sessions exist", () => {
    expect(assessIntradayResearchReadiness({ dates: 0 })).toBe("MISSING_DATA");
    expect(assessIntradayResearchReadiness({ dates: 3 })).toBe("INSUFFICIENT_INTRADAY_HISTORY");
    expect(assessIntradayResearchReadiness({ dates: 20 })).toBe("READY");
  });
});
