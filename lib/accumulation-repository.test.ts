import { beforeEach, describe, expect, it, vi } from "vitest";
import { acquireAccumulationClient, groupAccumulationRows, loadAccumulationInstruments, type AccumulationDbRow } from "./accumulation-repository";
import type { Pool } from "pg";
const { query, release } = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn() }));
vi.mock("./db", () => ({ getPool: () => ({ connect: async () => ({ query, release }) }) }));
const row: AccumulationDbRow = { market: "NAS", code: "A", name: "A", market_cap: null, listed_shares: null, fundamental_updated_at: null,
  candles: [["20260903", null, "2026-09-04T00:00:00Z", 1, 2, 1, 2, 100]] };
beforeEach(() => { query.mockReset().mockResolvedValue({ rows: [] }); release.mockReset(); });
describe("accumulation repository", () => {
  it("maps aggregated candles and preserves nulls as invalid, not zero", () => {
    const groups = groupAccumulationRows([row, { ...row, market: "NYS", candles: [["20260903", null, null, null, 2, 1, 2, 100]] }, { ...row, code: "EMPTY", candles: null }]);
    expect(groups).toHaveLength(3);
    expect(groups[1].candles[0].open).toBeNaN();
    expect(groups[0].marketCap).toBeNull(); expect(groups[2].candles).toEqual([]);
  });
  it.each(["KR", "US"] as const)("uses one bounded read-only snapshot and active common-stock restrictions for %s", async region => {
    await loadAccumulationInstruments(region, new Date("2026-09-06T00:00:00Z"));
    expect(query.mock.calls.map(([arg]) => typeof arg === "string" ? arg : "SELECT")).toEqual([
      "BEGIN READ ONLY", "SET LOCAL statement_timeout = '30000ms'", "SELECT", "COMMIT",
    ]);
    const [statement] = query.mock.calls[2];
    const sql = statement.text;
    const params = statement.values;
    expect(sql).toContain("u.daily_active = true"); expect(sql).toContain("u.instrument_type = 'COMMON_STOCK'");
    expect(sql).toContain("json_agg(json_build_array(x.candle_date");
    expect(sql).toContain("WITH recent AS MATERIALIZED");
    expect(sql).toContain("c.market=e.market AND c.code=e.code AND c.timeframe='D' AND c.close IS NOT NULL AND c.candle_date <= $2");
    expect(sql).toContain("ORDER BY c.candle_date DESC LIMIT $3");
    expect(sql).toContain("LIMIT (SELECT greatest(0,$3::bigint-count(*)) FROM valid)");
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
  it("rolls back and releases the connection on query failure", async () => {
    query.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("timeout"));
    await expect(loadAccumulationInstruments("US", new Date())).rejects.toThrow("timeout");
    expect(query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(release).toHaveBeenCalledWith(false);
  });
  it("releases a connection acquired after the deadline", async () => {
    let complete!: (client: { release: typeof release }) => void;
    const pool = { connect: () => new Promise(resolve => { complete = resolve; }) } as unknown as Pool;
    await expect(acquireAccumulationClient(pool, 1)).rejects.toThrow("ACCUMULATION_POOL_TIMEOUT");
    complete({ release });
    await Promise.resolve();
    expect(release).toHaveBeenCalledOnce();
  });
});
