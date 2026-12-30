import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ query: vi.fn(), list: vi.fn(), upsert: vi.fn() }));

vi.mock("@/lib/db", () => ({ getPool: () => ({ query: state.query }) }));
vi.mock("@/lib/market-rss-bullish-repository", () => ({ listMarketRssBullishArticles: state.list, upsertMarketRssBullishArticles: state.upsert }));

import { GET } from "./route";

describe("GET /api/bullish-rss active US tickers", () => {
  beforeEach(() => {
    state.query.mockResolvedValue({ rows: [{ market: "NAS", code: "AAPL", realtime_symbol: null }] });
    state.list.mockResolvedValue([
      { id: 1, ticker: "AAPL", direction: "POSITIVE" },
      { id: 2, ticker: "INACTIVE", direction: "POSITIVE" },
      { id: 3, ticker: "035420", direction: "POSITIVE" },
      { id: 4, ticker: null, direction: "POSITIVE" },
    ]);
  });

  it("removes inactive US tickers and preserves Korean and unlinked articles", async () => {
    const response = await GET(new Request("http://localhost/api/bullish-rss"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.articles.map((article: { id: number }) => article.id)).toEqual([1, 3, 4]);
    expect(body.count).toBe(3);
  });
});
