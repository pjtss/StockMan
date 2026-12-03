import { describe, expect, it } from "vitest";
import { buildUsWarmEligibilitySql } from "./us-daily-price-cache-warm";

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
});
