import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gunzipSync } from "node:zlib";

const { queryMock, connectMock, releaseMock } = vi.hoisted(() => ({ queryMock: vi.fn(), connectMock: vi.fn(), releaseMock: vi.fn() }));
vi.mock("@/lib/db", () => ({ getPool: () => ({ connect: connectMock }) }));

import { GET } from "./route";

describe("GET /api/public/daily-candles market aliases", () => {
  it("returns US daily candle batches as a gzip file on request", async () => {
    queryMock.mockReset().mockResolvedValue({ rows: [{ market: "NAS", code: "AAPL", name: "Apple", candle_date: "20261014", open: 10, high: 12, low: 9, close: 11, volume: 100, fetched_at: "2026-10-14T01:00:00Z" }] });
    const response = await GET(new Request("http://localhost/api/public/daily-candles?market=US&codes=AAPL&timeframe=D&limit=300&format=gzip"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/gzip");
    expect(response.headers.get("server-timing")).toMatch(/^pool;dur=\d+\.\d{2}, db;dur=\d+\.\d{2}, app;dur=\d+\.\d{2}$/);
    const body = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString("utf8"));
    expect(body).toMatchObject({ ok: true, market: "US", timeframe: "D", items: [{ code: "AAPL", candles: [{ date: "20261014" }], metadata: { returnedCount: 1 } }] });
    expect(queryMock.mock.calls[0][0]).toContain("u.daily_active = true");
  });

  it("rejects unknown output formats", async () => {
    const response = await GET(new Request("http://localhost/api/public/daily-candles?market=US&code=AAPL&format=zip"));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "INVALID_QUERY" });
  });
  beforeEach(() => {
    vi.stubEnv("DAILY_CACHE_READ_API_KEY", "test-key");
    queryMock.mockReset().mockResolvedValue({ rows: [{ candle_date: "20261014", open: 10, high: 12, low: 9, close: 11, volume: 100, fetched_at: "2026-10-14T01:00:00.000Z" }] });
    releaseMock.mockReset();
    connectMock.mockReset().mockResolvedValue({ query: queryMock, release: releaseMock });
  });

  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["KR", "035760", "kr_instrument_universe_candles", "KOSPI", "KOSDAQ"],
    ["US", "AAPL", "us_instrument_universe_candles", "NAS", "NYS"],
  ])("resolves the %s chart market alias against its exchange candles", async (market, code, table, firstExchange, secondExchange) => {
    queryMock.mockResolvedValue({ rows: [{ market: firstExchange, name: "Example Corp", candle_date: "20261014", open: 10, high: 12, low: 9, close: 11, volume: 100, fetched_at: "2026-10-14T01:00:00.000Z" }] });
    const response = await GET(new Request(`http://localhost/api/public/daily-candles?market=${market}&code=${code}&timeframe=D&limit=120`, {
      headers: { authorization: "Bearer test-key" },
    }));
    const body = await response.json();
    const [query, values] = queryMock.mock.calls[0] as [string, unknown[]];

    expect(response.status).toBe(200);
    expect(response.headers.get("server-timing")).toMatch(/^pool;dur=\d+\.\d{2}, db;dur=\d+\.\d{2}, app;dur=\d+\.\d{2}$/);
    expect(body.ok).toBe(true);
    expect(body.candles).toHaveLength(1);
    expect(query).toContain(table);
    expect(query).toContain("FROM " + table + " c");
    expect(query).toContain("c.high >= GREATEST(c.open, c.low, c.close)");
    expect(query).toContain("c.candle_date");
    expect(query).toContain("latest.open");
    expect(query).toContain(`market IN ('${firstExchange}', '${secondExchange}'`);
    if (market === "US") {
      expect(query).toContain("u.is_dr");
      expect(query).toContain("u.is_inverse");
      expect(query).toContain("COALESCE(u.english_name, '') !~*");
      expect(query).toContain("COALESCE(u.name, '') !~*");
    } else {
      expect(query).toContain("u.is_preferred");
      expect(query).toContain("u.managed_issue_code");
    }
    expect(query).toContain("COALESCE(c.trading_value, c.close * c.volume) AS trading_value");
    expect(body.instrument).toEqual({ market: firstExchange, code, name: "Example Corp" });
    expect(body.candles[0].fetchedAt).toBe("2026-10-14T01:00:00.000Z");
    expect(values).toEqual([market, code, "D", 120]);
  });

  it("filters malformed OHLCV rows from the public cache response", async () => {
    queryMock.mockResolvedValue({ rows: [
      { market: "NAS", name: "Apple Inc.", candle_date: "20261014", open: 10, high: 12, low: 9, close: 11, volume: 100, fetched_at: "2026-10-14T01:00:00.000Z" },
      { market: "NAS", name: "Apple Inc.", candle_date: "20261013", open: 10, high: 10.5, low: 9, close: 11, volume: 100, fetched_at: "2026-10-13T01:00:00.000Z" },
      { market: "NAS", name: "Apple Inc.", candle_date: "20261012", open: 10, high: 12, low: 9, close: null, volume: 100, fetched_at: "2026-10-12T01:00:00.000Z" },
    ] });
    const response = await GET(new Request("http://localhost/api/public/daily-candles?market=US&code=AAPL&timeframe=D&limit=120", {
      headers: { authorization: "Bearer test-key" },
    }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.candles).toEqual([{ date: "20261014", open: 10, high: 12, low: 9, close: 11, volume: 100, tradingValue: 1100, fetchedAt: "2026-10-14T01:00:00.000Z" }]);
    expect(body.metadata.returnedCount).toBe(1);
    expect(body.instrument).toEqual({ market: "NAS", code: "AAPL", name: "Apple Inc." });
    expect(body.metadata.dataUpdatedAt).toBe("2026-10-14T01:00:00.000Z");
    expect(queryMock.mock.calls[0][0]).toContain("u.instrument_type = 'COMMON_STOCK'");
    expect(queryMock.mock.calls[0][0]).toContain("u.is_dr");
    expect(queryMock.mock.calls[0][0]).toContain("u.is_inverse");
    expect(queryMock.mock.calls[0][0]).toContain("COALESCE(u.english_name, '') !~*");
    expect(queryMock.mock.calls[0][0]).toContain("COALESCE(u.name, '') !~*");
  });

  it("preserves freshness metadata from malformed rows and includes valid candles without fetchedAt", async () => {
    queryMock.mockResolvedValue({ rows: [
      { market: "NAS", name: "Apple Inc.", candle_date: "20261014", open: 10, high: 12, low: 9, close: 11, volume: 100, fetched_at: "2026-10-16T01:00:00Z" },
      { market: "NAS", name: "Apple Inc.", candle_date: "20261013", open: 10, high: 10.5, low: 9, close: 11, volume: 100, fetched_at: "2026-10-15T01:00:00Z" },
      { market: "NAS", name: "Apple Inc.", candle_date: "20261012", open: 10, high: 12, low: 9, close: 11, volume: 100, fetched_at: null },
    ] });
    const response = await GET(new Request("http://localhost/api/public/daily-candles?market=US&code=AAPL"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.candles.map((candle: { date: string; fetchedAt: string | null }) => candle.date)).toEqual(["20261012", "20261014"]);
    expect(body.candles[0].fetchedAt).toBeNull();
    expect(body.metadata).toEqual({ latestCandleDate: "20261014", dataUpdatedAt: "2026-10-16T01:00:00.000Z", returnedCount: 2 });
  });

  it("prefers stored official turnover for KR daily candles and falls back to close times volume", async () => {
    queryMock.mockResolvedValue({ rows: [{ market: "KOSPI", code: "005930", name: "Samsung Electronics", candle_date: "20261014", open: 10, high: 12, low: 9, close: 11, volume: 100, trading_value: 1200, fetched_at: "2026-10-14T01:00:00.000Z" }] });
    const response = await GET(new Request("http://localhost/api/public/daily-candles?market=KOSPI&codes=005930&timeframe=D&limit=120"));
    const body = await response.json();
    const [query] = queryMock.mock.calls[0] as [string, unknown[]];

    expect(response.status).toBe(200);
    expect(body.items[0].candles[0].tradingValue).toBe(1200);
    expect(query).toContain("COALESCE(c.trading_value, c.close * c.volume) AS trading_value");
  });

  it("returns instrument identity and shared candle freshness metadata for bulk items", async () => {
    queryMock.mockResolvedValue({ rows: [{ market: "NAS", code: "AAPL", name: "Apple Inc.", candle_date: "20261014", open: 10, high: 12, low: 9, close: 11, volume: 100, fetched_at: "2026-10-14T01:00:00.000Z" }] });
    const response = await GET(new Request("http://localhost/api/public/daily-candles?market=US&codes=AAPL&timeframe=D&limit=120"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("server-timing")).toMatch(/^pool;dur=\d+\.\d{2}, db;dur=\d+\.\d{2}, app;dur=\d+\.\d{2}$/);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      market: "NAS",
      code: "AAPL",
      name: "Apple Inc.",
      candles: [{ date: "20261014", fetchedAt: "2026-10-14T01:00:00.000Z" }],
      metadata: {
        latestCandleDate: "20261014",
        dataUpdatedAt: "2026-10-14T01:00:00.000Z",
        returnedCount: 1,
      },
    });
    expect(body.items[0].candles[0]).toMatchObject({ open: 10, high: 12, low: 9, close: 11, volume: 100 });
    expect(queryMock.mock.calls[0][0]).toContain("requested.code");
  });

  it("queries duplicate bulk codes once and repeats stable items in request order", async () => {
    queryMock.mockResolvedValue({ rows: [{ market: "NAS", code: "AAPL", name: "Apple Inc.", candle_date: "20261014", open: 10, high: 12, low: 9, close: 11, volume: 100, fetched_at: "2026-10-14T01:00:00Z" }] });
    const response = await GET(new Request("http://localhost/api/public/daily-candles?market=US&codes=AAPL%2CAAPL&timeframe=D&limit=120"));
    const body = await response.json();
    const [, values] = queryMock.mock.calls[0] as [string, unknown[]];

    expect(response.status).toBe(200);
    expect(values).toEqual(["US", ["AAPL"], "D", 120]);
    expect(body.items).toHaveLength(2);
    expect(body.items.map((item: { code: string; candles: unknown[] }) => [item.code, item.candles.length])).toEqual([["AAPL", 1], ["AAPL", 1]]);
  });

  it("pages through the official active common-stock universe without authentication", async () => {
    queryMock.mockReset()
      .mockResolvedValueOnce({ rows: [
        { market: "NAS", code: "AAPL", name: "Apple Inc." },
        { market: "NAS", code: "MSFT", name: "Microsoft Corp." },
      ] })
      .mockResolvedValueOnce({ rows: [{ total: 5 }] });
    const response = await GET(new Request("http://localhost/api/public/daily-candles?market=NAS&universe=true&offset=0&pageSize=2"));
    const body = await response.json();
    const [query, values] = queryMock.mock.calls[0] as [string, unknown[]];

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      source: "OPERATING_OFFICIAL_UNIVERSE",
      market: "NAS",
      items: [
        { market: "NAS", code: "AAPL", name: "Apple Inc." },
        { market: "NAS", code: "MSFT", name: "Microsoft Corp." },
      ],
      page: { offset: 0, pageSize: 2, total: 5, nextOffset: 2 },
    });
    expect(query).toContain("u.enabled = true");
    expect(query).toContain("u.instrument_type = 'COMMON_STOCK'");
    expect(query).toContain("COALESCE(u.is_etf, false) = false");
    expect(query).toContain("COALESCE(u.english_name, '') !~*");
    expect(query).toContain("COALESCE(u.name, '') !~*");
    expect(query).toContain("u.daily_active = true");
    expect(values).toEqual(["NAS", 2, 0]);
  });

  it("keeps weekly and monthly US history queries independent of daily activity", async () => {
    for (const timeframe of ["W", "M"]) {
      queryMock.mockReset().mockResolvedValue({ rows: [{ market: "NAS", code: "AAPL", name: "Apple Inc.", candle_date: "20261014", open: 10, high: 12, low: 9, close: 11, volume: 100, fetched_at: "2026-10-14T01:00:00.000Z" }] });
      await GET(new Request(`http://localhost/api/public/daily-candles?market=US&code=AAPL&timeframe=${timeframe}&limit=120`));
      expect(queryMock.mock.calls[0][0]).not.toContain("u.daily_active = true");
    }
  });

  it("rejects invalid universe page bounds", async () => {
    const response = await GET(new Request("http://localhost/api/public/daily-candles?market=KR&universe=true&pageSize=101"));
    expect(response.status).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("releases the checked-out database client when a query fails", async () => {
    queryMock.mockRejectedValueOnce(new Error("query failed"));
    const response = await GET(new Request("http://localhost/api/public/daily-candles?market=US&code=AAPL"));

    expect(response.status).toBe(503);
    expect(releaseMock).toHaveBeenCalledOnce();
  });

  it("reports pool checkout and client query elapsed time separately", async () => {
    let clock = 0;
    const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => clock);
    connectMock.mockImplementation(async () => {
      clock += 4;
      return {
        query: async () => {
          clock += 9;
          return { rows: [{ market: "NAS", name: "Apple Inc.", candle_date: "20261014", open: 10, high: 12, low: 9, close: 11, volume: 100, fetched_at: "2026-10-14T01:00:00Z" }] };
        },
        release: releaseMock,
      };
    });
    try {
      const response = await GET(new Request("http://localhost/api/public/daily-candles?market=US&code=AAPL"));
      expect(response.headers.get("server-timing")).toBe("pool;dur=4.00, db;dur=9.00, app;dur=13.00");
    } finally {
      nowSpy.mockRestore();
    }
  });
});
