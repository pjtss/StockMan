import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { commonStockEligibilitySql } from "./instrument-eligibility.mjs";
import { commonStockEligibilitySql as typescriptEligibilitySql } from "../lib/instrument-eligibility.ts";

const require = createRequire(import.meta.url);
const { commonStockEligibilitySql: commonJsEligibilitySql } = require("./instrument-eligibility.cjs");

describe("standalone analysis instrument eligibility", () => {
  it("excludes Korean preferred shares, ETPs, warrants, and inactive instruments", () => {
    const sql = commonStockEligibilitySql("KR", "u");
    for (const flag of ["daily_active", "is_etp", "is_warrant", "is_preferred", "is_suspended", "trading_halt_code", "liquidation_code", "managed_issue_code"]) {
      expect(sql).toContain(`u.${flag}`);
    }
  });

  it("excludes US ETF, warrants, derivatives, depositary receipts, and leveraged products", () => {
    const sql = commonStockEligibilitySql("US", "u");
    for (const flag of ["daily_active", "is_etf", "is_warrant", "is_derivative", "is_dr", "is_leveraged", "is_inverse"]) {
      expect(sql).toContain(`u.${flag}`);
    }
  });

  it("rejects unknown markets rather than defaulting to a product policy", () => {
    expect(() => commonStockEligibilitySql("OTHER")).toThrow("Unsupported market");
  });

  it("matches the application predicate exactly for both markets and freshness modes", () => {
    for (const market of ["KR", "US"]) {
      for (const requireDailyActive of [true, false]) {
        const options = { requireDailyActive };
        expect(commonStockEligibilitySql(market, "u", options)).toBe(typescriptEligibilitySql(market, "u", options));
      }
    }
  });

  it("matches the application predicate for legacy CommonJS analysis scripts", () => {
    for (const market of ["KR", "US"]) {
      for (const requireDailyActive of [true, false]) {
        const options = { requireDailyActive };
        expect(commonJsEligibilitySql(market, "u", options)).toBe(typescriptEligibilitySql(market, "u", options));
      }
    }
  });
});
