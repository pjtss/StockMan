import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getCached: vi.fn(), load: vi.fn(), save: vi.fn(), snapshot: vi.fn() }));
vi.mock("@/lib/us-top-rising-universe", () => ({ getCachedUsTopRisingScopes: mocks.getCached, loadUsTopRisingScopes: mocks.load }));
vi.mock("@/lib/us-top-rising-snapshot", () => ({ saveUsTopRisingSnapshot: mocks.save }));
vi.mock("@/lib/intraday-memory-state", () => ({ intradayMemoryState: { snapshot: mocks.snapshot } }));
vi.mock("@/lib/instrument-eligibility", () => ({ filterActiveUsCommonStockRows: async (rows: unknown[]) => rows }));

import { GET } from "./route";

describe("GET /api/stock/us/top-rising-chart", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.snapshot.mockReturnValue({ current: [] });
    mocks.getCached.mockReturnValue({
      scopes: [{ market: "NAS", code: "AAA", name: "A Corp", rank: 1, changeRate: 5 }],
      universe: {
        ok: true,
        complete: false,
        collectedAt: new Date(Date.now() - 5_000).toISOString(),
        availableMarketCount: 1,
        completeMarketCount: 0,
      markets: [{ market: "NAS", status: 200, responseOk: true, sourceCount: 4, selectedCount: 2, eligibleCommonStockCount: 1, requestedCount: 100, sourceComplete: false, productExcluded: 1, invalidRows: 0, duplicateExcluded: 1, fallbackUsed: false, collectedAt: new Date(Date.now() - 5_000).toISOString(), error: "PARTIAL_RANKING_PAGE", kis: { rtCd: "0", msgCd: "MCA00000", msg1: "success" }, rawTextPreview: "must not be public" }],
        criteria: { topNPerExchange: 100 },
      },
    });
  });

  it("reports the upstream collection time and partial exchange coverage without exposing raw payloads", async () => {
    const response = await GET();
    const body = await response.json();

    expect(body.complete).toBe(false);
    expect(body.availableMarketCount).toBe(1);
    expect(body.completeMarketCount).toBe(0);
    expect(body.ageSeconds).toBeGreaterThanOrEqual(4);
    expect(body.markets[0]).toMatchObject({ market: "NAS", sourceCount: 4, requestedCount: 100, sourceComplete: false, eligibleCommonStockCount: 1, productExcluded: 1, invalidRows: 0, duplicateExcluded: 1, selectedCount: 2 });
    expect(body.markets[0]).not.toHaveProperty("rawTextPreview");
    expect(body.markets[0].kis).toEqual({ rtCd: "0", msgCd: "MCA00000", recordCount: null });
    expect(JSON.stringify(body)).not.toContain("success");
    expect(mocks.load).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("returns a unified change-rate ranked top 100 from the eligible exchange candidates", async () => {
    mocks.getCached.mockReturnValue({
      scopes: [
        { market: "NAS", code: "AAA", name: "A Corp", rank: 1, changeRate: 5 },
        { market: "NYS", code: "BBB", name: "B Corp", rank: 1, changeRate: 12 },
        { market: "AMS", code: "CCC", name: "C Corp", rank: 1, changeRate: 8 },
        { market: "NYS", code: "BBB", name: "B Corp", rank: 2, changeRate: 11 },
      ],
      universe: { ok: true, complete: true, collectedAt: new Date().toISOString(), availableMarketCount: 3, completeMarketCount: 3, markets: [], criteria: {} },
    });

    const response = await GET();
    const body = await response.json();

    expect(body.combinedTop100.map((item: { code: string; combinedRank: number }) => [item.code, item.combinedRank])).toEqual([["BBB", 1], ["CCC", 2], ["AAA", 3]]);
    expect(body.combinedTop100CandidateCount).toBe(4);
    expect(body.items).toHaveLength(4);
    expect(body.kisRankedTop100ByExchange.NYS.map((item: { code: string; kisRank: number }) => [item.code, item.kisRank])).toEqual([["BBB", 1], ["BBB", 2]]);
    expect(body.kisRankedTop100ByExchange.NAS.map((item: { code: string; kisRank: number }) => [item.code, item.kisRank])).toEqual([["AAA", 1]]);
  });

  it("preserves ranking rates when the process cache falls back to intraday memory", async () => {
    mocks.getCached.mockReturnValue(null);
    mocks.snapshot.mockReturnValue({ current: [
      { market: "NAS", code: "AAA", name: "A Corp", rank: 1, rate: 4 },
      { market: "NYS", code: "BBB", name: "B Corp", rank: 1, rate: 9 },
    ] });

    const response = await GET();
    const body = await response.json();

    expect(body.combinedTop100.map((item: { code: string; changeRate: number }) => [item.code, item.changeRate])).toEqual([["BBB", 9], ["AAA", 4]]);
  });

  it("returns a stable public error without exposing exception details", async () => {
    mocks.getCached.mockReturnValue(null);
    mocks.load.mockRejectedValue(new Error("postgres://dbuser:db-password@host/stockman token=secret-token"));

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(502);
    expect(body).toMatchObject({ ok: false, error: "US_TOP_RISING_UNAVAILABLE", errorCode: "INTEGRATION_ERROR" });
    expect(JSON.stringify(body)).not.toContain("db-password");
    expect(JSON.stringify(body)).not.toContain("secret-token");
  });
});
