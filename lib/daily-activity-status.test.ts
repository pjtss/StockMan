import { beforeEach, describe, expect, it, vi } from "vitest";

const { getPool } = vi.hoisted(() => ({ getPool: vi.fn() }));
vi.mock("@/lib/db", () => ({ getPool }));

import { syncDailyActivityStatus, syncDailyActivityStatusBestEffort } from "./daily-activity-status";

describe("syncDailyActivityStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("applies candle quality filters before updating a requested market", async () => {
    const query = vi.fn().mockResolvedValue({ rowCount: 2 });
    const result = await syncDailyActivityStatus("KR", { query });

    expect(result).toEqual({ kr_common_stock_universe: 2 });
    expect(query).toHaveBeenCalledOnce();
    const [text, values] = query.mock.calls[0];
    expect(values).toEqual([["KOSPI", "KOSDAQ"]]);
    expect(text).toContain("c.market=e.market AND c.code=e.code");
    expect(text).toContain("u.enabled=true AND u.instrument_type='COMMON_STOCK'");
    expect(text).toContain("COALESCE(u.trading_halt_code,'') NOT IN ('Y','1')");
    expect(text).toContain("COALESCE(u.is_preferred,false)=false");
    expect(text).toContain("COALESCE(u.is_etp,false)=false");
    expect(text).not.toContain("u.daily_active=true");
    expect(text).toContain("FROM kr_latest_daily_candles s");
    expect(text).toContain("FROM kr_latest_daily_candles c");
    expect(text).not.toContain("kr_instrument_universe_candles");
    expect(text).toContain("c.high >= GREATEST(c.open, c.low, c.close)");
    expect(text).toContain("UPDATE kr_common_stock_universe");
    expect(text).toContain("c.volume > 0");
  });

  it("checks all recent US daily candles instead of only each symbol's latest candle", async () => {
    const query = vi.fn().mockResolvedValue({ rowCount: 0 });
    await expect(syncDailyActivityStatus("US", { query })).resolves.toEqual({ us_common_stock_universe: 0 });
    const text = query.mock.calls[0][0] as string;
    expect(text).toContain("FROM us_latest_daily_candles s");
    expect(text).toContain("FROM us_instrument_universe_candles c");
    expect(text).toContain("c.timeframe='D'");
    expect(text).toContain("EXISTS (");
    expect(text).toContain("c.candle_date >= to_char(to_date(ml.candle_date,'YYYYMMDD') - interval '7 days','YYYYMMDD')");
    expect(text).not.toContain("SELECT DISTINCT c.market,c.code");
    expect(text).toContain("COALESCE(u.is_etf,false)=false");
    expect(text).toContain("COALESCE(u.is_warrant,false)=false");
    expect(text).toContain("COALESCE(u.is_leveraged,false)=false");
    expect(text).not.toContain("u.daily_active=true");
    expect(text).toContain("c.volume > 0");
  });

  it("propagates database failures without caching a false success", async () => {
    const query = vi.fn().mockRejectedValueOnce(new Error("db unavailable")).mockResolvedValue({ rowCount: 0 });
    await expect(syncDailyActivityStatus(undefined, { query })).rejects.toThrow("db unavailable");

    const healthyQuery = vi.fn().mockResolvedValue({ rowCount: 0 });
    await expect(syncDailyActivityStatus(undefined, { query: healthyQuery })).resolves.toEqual({ kr_common_stock_universe: 0, us_common_stock_universe: 0 });
    expect(healthyQuery).toHaveBeenCalledTimes(2);
  });

  it("records only a safe error code when the optional daily-status follow-up fails", async () => {
    const failure = Object.assign(new Error("sensitive driver details"), { code: "42P01" });
    await expect(syncDailyActivityStatusBestEffort("KR", async () => { throw failure; }))
      .resolves.toEqual({ status: "FAILED", errorCode: "42P01" });
    await expect(syncDailyActivityStatusBestEffort("US", async () => { throw new Error("sensitive details"); }))
      .resolves.toEqual({ status: "FAILED", errorCode: "UNKNOWN" });
  });

  it("forces a fresh reconciliation after a candle refresh instead of reusing the short-lived cache", async () => {
    const firstQuery = vi.fn().mockResolvedValue({ rowCount: 0 });
    const secondQuery = vi.fn().mockResolvedValue({ rowCount: 1 });
    getPool.mockReturnValueOnce({ query: firstQuery }).mockReturnValueOnce({ query: secondQuery });

    await syncDailyActivityStatus("KR");
    await expect(syncDailyActivityStatus("KR", undefined, { force: true }))
      .resolves.toEqual({ kr_common_stock_universe: 1 });

    expect(firstQuery).toHaveBeenCalledOnce();
    expect(secondQuery).toHaveBeenCalledOnce();
  });
});
