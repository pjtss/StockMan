import { describe, expect, it } from "vitest";
import { getPublicDailyExportEligibilitySql } from "./public-daily-export";

describe("public daily export eligibility", () => {
  it("requires active common stocks in the compressed US daily export", () => {
    const sql = getPublicDailyExportEligibilitySql("US");
    expect(sql).toContain("u.daily_active=true");
    expect(sql).toContain("u.instrument_type='COMMON_STOCK'");
  });

  it("keeps domestic daily export eligibility unchanged", () => {
    expect(getPublicDailyExportEligibilitySql("KR")).not.toContain("daily_active");
  });
});
