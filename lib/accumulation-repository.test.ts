import { beforeEach, describe, expect, it, vi } from "vitest";
import { groupAccumulationRows, loadAccumulationInstruments, type AccumulationDbRow } from "./accumulation-repository";
const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("./db", () => ({ getPool: () => ({ query }) }));
const row: AccumulationDbRow = { market: "NAS", code: "A", name: "A", market_cap: null, listed_shares: null, fundamental_updated_at: null,
  candle_date: "20260903", candle_time: null, fetched_at: "2026-09-04T00:00:00Z", open: 1, high: 2, low: 1, close: 2, volume: 100 };
beforeEach(() => { query.mockReset().mockResolvedValue({ rows: [] }); });
describe("accumulation repository", () => {
  it("groups by market+code and preserves nulls as invalid, not zero", () => {
    const groups = groupAccumulationRows([row, { ...row, market: "NYS", open: null }, { ...row, code: "EMPTY", candle_date: null }]);
    expect(groups).toHaveLength(3);
    expect(groups[1].candles[0].open).toBeNaN();
    expect(groups[0].marketCap).toBeNull(); expect(groups[2].candles).toEqual([]);
  });
  it.each(["KR", "US"] as const)("uses one bounded read-only snapshot and active common-stock restrictions for %s", async region => {
    await loadAccumulationInstruments(region, new Date("2026-09-06T00:00:00Z"));
    expect(query).toHaveBeenCalledTimes(1);
    const [statement] = query.mock.calls[0];
    const sql = statement.text;
    const params = statement.values;
    expect(sql).toContain("u.daily_active = true"); expect(sql).toContain("u.instrument_type = 'COMMON_STOCK'");
    expect(sql).toContain("LEFT JOIN LATERAL (SELECT c.candle_date");
    expect(sql).toContain("c.market=e.market AND c.code=e.code AND c.timeframe='D' AND c.candle_date <= $2");
    expect(sql).toContain("ORDER BY c.candle_date DESC LIMIT $3) c ON true");
    expect(sql).not.toContain("ROW_NUMBER()");
    expect(sql).toContain("c.high >= GREATEST(c.open, c.low, c.close)");
    expect(sql).not.toContain("c.volume>0"); expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
    expect(params[2]).toBe(120);
    if (region === "KR") {
      expect(sql).toContain("u.is_etp"); expect(sql).toContain("u.is_warrant"); expect(sql).toContain("u.is_preferred");
      expect(sql).toContain("u.trading_halt_code"); expect(sql).toContain("u.managed_issue_code");
      expect(sql).toContain("f.market_cap > 30000000000");
      expect(sql).toContain("f.currency = 'KRW'");
      expect(sql).toContain("f.fetched_at >= (to_date($2, 'YYYYMMDD') + INTERVAL '1 day' - INTERVAL '24 hours')");
      expect(sql).toContain("f.fetched_at < (to_date($2, 'YYYYMMDD') + INTERVAL '1 day')");
    }
    else { expect(sql).not.toContain("f.market_cap >"); for (const flag of ["is_etf", "is_warrant", "is_derivative", "is_dr", "is_leveraged", "is_inverse"]) expect(sql).toContain(`u.${flag}`); }
  });
});
