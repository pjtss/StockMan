import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ execute: vi.fn(), query: vi.fn() }));
vi.mock("@/lib/db", () => ({ getDb: () => ({ execute: mocks.execute }), getPool: () => ({ query: mocks.query }) }));

import { commonStockEligibilitySql, filterActiveKrCommonStockRows, filterActiveUsCommonStockRows, isEligibleKrCommonStock, isEligibleUsCommonStock } from "./instrument-eligibility";

describe("instrument eligibility", () => {
  beforeEach(() => vi.clearAllMocks());
  it("rejects official domestic suspended, liquidation, and managed flags", () => {
    expect(isEligibleKrCommonStock({ instrumentType: "COMMON_STOCK", tradingHaltCode: "Y" })).toBe(false);
    expect(isEligibleKrCommonStock({ instrumentType: "COMMON_STOCK", liquidationCode: "1" })).toBe(false);
    expect(isEligibleKrCommonStock({ instrumentType: "COMMON_STOCK", managedIssueCode: "Y" })).toBe(false);
    expect(isEligibleKrCommonStock({ instrumentType: "COMMON_STOCK", isEtp: true })).toBe(false);
    expect(isEligibleKrCommonStock({ instrumentType: "COMMON_STOCK", isWarrant: true })).toBe(false);
    expect(isEligibleKrCommonStock({ instrumentType: "COMMON_STOCK", isPreferred: true })).toBe(false);
    expect(isEligibleKrCommonStock({ instrumentType: "COMMON_STOCK" })).toBe(true);
  });
  it("rejects overseas products using persisted official classification flags", () => {
    expect(isEligibleUsCommonStock({ instrumentType: "ETF", isEtf: true })).toBe(false);
    expect(isEligibleUsCommonStock({ instrumentType: "COMMON_STOCK", isWarrant: true })).toBe(false);
    expect(isEligibleUsCommonStock({ instrumentType: "COMMON_STOCK" })).toBe(true);
  });
  it("keeps SQL predicates aligned with the runtime policy", () => {
    expect(commonStockEligibilitySql("KR")).toContain("trading_halt_code");
    expect(commonStockEligibilitySql("KR")).toContain("is_preferred");
    expect(commonStockEligibilitySql("KR")).toContain("is_etp");
    expect(commonStockEligibilitySql("US")).toContain("is_etf");
    expect(commonStockEligibilitySql("KR", "u")).toContain("u.is_preferred");
    expect(commonStockEligibilitySql("KR", "u")).toContain("u.managed_issue_code");
    expect(commonStockEligibilitySql("US", "u")).toContain("u.is_inverse");
    expect(commonStockEligibilitySql("KR", "u", { requireDailyActive: false })).not.toContain("u.daily_active");
    const eventEligibility = commonStockEligibilitySql("US", "u", { requireDailyActive: false });
    expect(eventEligibility).toContain("u.is_etf");
    expect(eventEligibility).toContain("u.is_warrant");
    expect(eventEligibility).toContain("u.is_derivative");
    expect(eventEligibility).toContain("u.is_dr");
    expect(eventEligibility).toContain("u.is_leveraged");
    expect(eventEligibility).toContain("u.is_inverse");
    expect(eventEligibility).not.toContain("u.daily_active");
  });
  it("filters provider rows to codes found in the active official KR common-stock query", async () => {
    mocks.execute.mockResolvedValue({ rows: [{ code: "005930" }] });
    const rows = await filterActiveKrCommonStockRows([{ code: "005930" }, { code: "000002" }, { code: "" }]);
    expect(rows).toEqual([{ code: "005930" }]);
    expect(String(mocks.execute.mock.calls[0][0].queryChunks?.map((chunk: any) => chunk.value?.join("") ?? "").join("") ?? mocks.execute.mock.calls[0][0])).toContain("instrument_type = 'COMMON_STOCK'");
  });
  it("filters provider rows by active US common stock and exchange, including canonical aliases", async () => {
    mocks.query.mockResolvedValue({ rows: [{ market: "NAS", code: "AAPL", realtime_symbol: "DAAPL" }, { market: "NYS", code: "MSFT", realtime_symbol: null }] });
    const rows = await filterActiveUsCommonStockRows([
      { symb: "AAPL", market: "NASDAQ" },
      { ticker: "NYS:MSFT" },
      { code: "INACTIVE", exchange: "NAS" },
      { code: "AAPL", market: "NYS" },
      { code: "MSFT" },
    ]);
    expect(rows).toEqual([{ symb: "AAPL", market: "NASDAQ" }, { ticker: "NYS:MSFT" }, { code: "MSFT" }]);
    expect(mocks.query.mock.calls[0][0]).toContain("u.daily_active = true");
    expect(mocks.query.mock.calls[0][1]).toEqual([["NAS", "NYS"], ["AAPL", "MSFT", "INACTIVE"]]);
  });
  it("fails closed when the active US universe cannot be read", async () => {
    mocks.query.mockRejectedValue(new Error("database unavailable"));
    await expect(filterActiveUsCommonStockRows([{ code: "AAPL", market: "NAS" }])).rejects.toThrow("database unavailable");
  });
  it("fails closed without retrying a weaker eligibility query when classification schema is unavailable", async () => {
    mocks.execute.mockRejectedValue(new Error("column is_etf does not exist"));
    await expect(filterActiveKrCommonStockRows([{ code: "005930" }])).rejects.toThrow("full official eligibility query failed");
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });
});
