import { describe, expect, it } from "vitest";
import { buildUsWarmEligibilitySql, durationPercentile, resolveUsDailyWarmConcurrency } from "./us-daily-price-cache-warm";

describe("US daily cache warm eligibility", () => {
  it("uses full product classification while allowing stale daily-active rows to be recached", () => {
    const sql = buildUsWarmEligibilitySql();
    for (const flag of ["enabled", "instrument_type", "is_etf", "is_warrant", "is_derivative", "is_dr", "is_leveraged", "is_inverse"]) {
      expect(sql).toContain(`u.${flag}`);
    }
    expect(sql).not.toContain("daily_active");
  });

  it("requires daily activity for live cache coverage", () => {
    expect(buildUsWarmEligibilitySql("u", true)).toContain("u.daily_active = true");
  });

  it("defaults to the baseline four workers and keeps the configured ceiling at eight", () => {
    expect(resolveUsDailyWarmConcurrency()).toBe(4);
    expect(resolveUsDailyWarmConcurrency(10)).toBe(8);
    expect(resolveUsDailyWarmConcurrency(0)).toBe(1);
  });

  it("reports bounded latency percentiles for stage timing diagnostics", () => {
    expect(durationPercentile([], 0.95)).toBeNull();
    expect(durationPercentile([9, 1, 4, 7, 2], 0.5)).toBe(4);
    expect(durationPercentile([9, 1, 4, 7, 2], 0.95)).toBe(9);
  });
});
