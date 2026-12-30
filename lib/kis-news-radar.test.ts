import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ detailCalls: [] as Array<{ code: string; market: string }> }));

vi.mock("@/lib/db", () => ({ getPool: () => ({ query: async () => ({ rows: [{ market: "NYS", code: "ACME", realtime_symbol: null }] }) }) }));
vi.mock("@/lib/kis", () => ({ getAccessToken: vi.fn(async () => "test-token") }));
vi.mock("@/lib/kis-authorization", () => ({ buildKisAuthorization: (token: string) => `Bearer ${token}` }));
vi.mock("@/lib/kis-request-throttle", () => ({ withKisRequestThrottle: (operation: () => Promise<unknown>) => operation() }));
vi.mock("@/lib/kis-us-price-detail", () => ({
  fetchKisUsPriceDetail: vi.fn(async ({ code, market }: { code: string; market: string }) => {
    state.detailCalls.push({ code, market });
    return market === "NYS"
      ? { ok: true, status: 200, parsed: { rt_cd: "0", output: { rsym: `NYS:${code}`, last: "10", t_xrat: "1" } } }
      : { ok: false, status: 200, parsed: { rt_cd: "1", output: {} } };
  }),
  getKisUsPriceDetailOutput: (parsed: { output?: unknown }) => parsed.output ?? {},
}));

import { detectNewsCandidates } from "./kis-news-radar";

describe("US news radar market affinity", () => {
  beforeEach(() => {
    state.detailCalls = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("brknews-title")) {
        return Response.json({ rt_cd: "0", output: [
          { cntt_usiq_srno: "1", data_dt: "20261215", data_tm: "160000", hts_pbnt_titl_cntt: "FDA approval announced", iscd1: "ACME", kor_isnm1: "Acme" },
          { cntt_usiq_srno: "2", data_dt: "20261215", data_tm: "155000", hts_pbnt_titl_cntt: "Clinical phase 3 success", iscd1: "ACME", kor_isnm1: "Acme" },
          { cntt_usiq_srno: "3", data_dt: "20261215", data_tm: "150000", hts_pbnt_titl_cntt: "New acquisition agreement", iscd1: "ACME", kor_isnm1: "Acme" },
        ] });
      }
      return Response.json({ rt_cd: "0", outblock1: [{ news_key: url.searchParams.get("DATA_TM") || "verification", title: "verified", symb: "ACME", symb_name: "Acme" }] });
    }));
  });

  it("probes a ticker's discovered market first on later headlines with identical candidate output", async () => {
    const result = await detectNewsCandidates();

    expect(result.candidates).toHaveLength(3);
    expect(result.candidates.map((candidate) => ({ market: candidate.market, valid: candidate.valid, price: candidate.marketReaction.rate })))
      .toEqual(Array.from({ length: 3 }, () => ({ market: "NYS", valid: true, price: 1 })));
    // Without request-scoped affinity, each NYS ticker would probe NAS then NYS: 6 calls.
    // The first event uses two probes; each repeat uses one: 4 calls (33.3% fewer).
    expect(state.detailCalls).toEqual([
      { code: "ACME", market: "NAS" },
      { code: "ACME", market: "NYS" },
      { code: "ACME", market: "NYS" },
      { code: "ACME", market: "NYS" },
    ]);
    expect(result.debug.priceDetailAttemptCount).toBe(4);
    expect(result.debug.priceDetailSuccessCount).toBe(3);
  });
});
