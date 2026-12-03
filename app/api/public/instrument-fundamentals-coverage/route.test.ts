import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@/lib/db", () => ({ getPool: () => ({ query: queryMock }) }));

import { GET } from "./route";

const get = (query: string) => GET(new Request(`https://example.test/api/public/instrument-fundamentals-coverage?${query}`));

describe("GET /api/public/instrument-fundamentals-coverage", () => {
  beforeEach(() => {
    queryMock.mockReset().mockResolvedValue({ rows: [
      { market: "KOSPI", eligible_count: "100", snapshot_count: "98", missing_count: "2", fresh_count: "20", stale_count: "78", invalid_market_cap_count: "3", invalid_listed_shares_count: "4", oldest_fetched_at: "2026-11-30T01:00:00.000Z", latest_fetched_at: "2026-12-02T01:00:00.000Z" },
      { market: "KOSDAQ", eligible_count: "200", snapshot_count: "200", missing_count: "0", fresh_count: "40", stale_count: "160", invalid_market_cap_count: "0", invalid_listed_shares_count: "1", oldest_fetched_at: "2026-11-29T01:00:00.000Z", latest_fetched_at: "2026-12-03T01:00:00.000Z" },
    ] });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("returns no-store aggregate coverage for the official eligible universe without exposing instruments", async () => {
    const response = await get("market=KR");
    const body = await response.json();
    const [query, values] = queryMock.mock.calls[0] as [string, unknown[]];

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(values).toEqual([["KOSPI", "KOSDAQ"], 72]);
    expect(query).toContain("common_stock_universe");
    expect(query).toContain("instrument_fundamental_snapshots");
    expect(query).toContain("u.managed_issue_code");
    expect(query).toContain("f.market_cap < 'Infinity'::double precision");
    expect(query).toContain("f.listed_shares < 'Infinity'::double precision");
    expect(body).toMatchObject({
      ok: true,
      source: "OPERATING_OFFICIAL_COMMON_STOCK_UNIVERSE",
      market: "KR",
      freshnessHours: 72,
      total: { eligibleCount: 300, snapshotCount: 298, missingCount: 2, freshCount: 60, staleCount: 238, invalidMarketCapCount: 3, invalidListedSharesCount: 5 },
      byMarket: [{ market: "KOSPI", eligibleCount: 100 }, { market: "KOSDAQ", eligibleCount: 200 }],
    });
    expect(body.byMarket[0]).not.toHaveProperty("code");
    expect(body.byMarket[0]).not.toHaveProperty("name");
  });

  it.each(["", "XX", "market=KR&freshnessHours=0", "market=KR&freshnessHours=721", "market=KR&freshnessHours=1.5", "market=US&freshnessHours=1e2"])("rejects invalid query %s before database access", async (query) => {
    const response = await get(query);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "INVALID_QUERY" });
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("uses the US official common-stock filters and freshness threshold", async () => {
    const response = await get("market=US&freshnessHours=24");
    const [query, values] = queryMock.mock.calls[0] as [string, unknown[]];
    expect(response.status).toBe(200);
    expect(values).toEqual([["NAS", "NYS", "AMS"], 24]);
    expect(query).toContain("us_common_stock_universe");
    expect(query).toContain("u.is_etf");
    expect(query).toContain("u.is_dr");
    expect(query).toContain("u.is_inverse");
  });

  it("fails closed when an official market has no eligible instruments", async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });
    const response = await get("market=KR");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, error: "FUNDAMENTALS_COVERAGE_UNAVAILABLE" });
  });

  it("returns a stable unavailable response without database details", async () => {
    queryMock.mockRejectedValueOnce(new Error("private database connection detail"));
    const response = await get("market=KR");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, error: "FUNDAMENTALS_COVERAGE_UNAVAILABLE" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
