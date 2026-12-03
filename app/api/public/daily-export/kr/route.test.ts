import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gunzipSync } from "node:zlib";
import { clearPublicDailyExportResponseCache, getCachedPublicDailyExport } from "@/lib/public-daily-export-response-cache";
import { clearPublicDailyExportUniverseCache } from "@/lib/public-daily-export-universe-cache";
import { clearPublicDailyExportQueryFlights } from "@/lib/public-daily-export-query-flight";
import { getRecentPublicDailyExportTimings } from "@/lib/public-daily-export-timing";
import { getPublicDailyExport, getPublicDailyExportGzipLevel, warmPublicDailyExportUniverse } from "@/lib/public-daily-export";

const { queryMock, poolStats } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  poolStats: { totalCount: 2, idleCount: 2, waitingCount: 0 },
}));
vi.mock("@/lib/db", () => ({ getPool: () => ({
  query: queryMock,
  connect: async () => ({ query: queryMock, release: vi.fn() }),
  get totalCount() { return poolStats.totalCount; },
  get idleCount() { return poolStats.idleCount; },
  get waitingCount() { return poolStats.waitingCount; },
}) }));

import { GET as getKrExport } from "./route";
import { GET as getUsExport } from "../us/route";

const candle = {
  date: "20261124",
  open: 100,
  high: 110,
  low: 95,
  close: 105,
  volume: 1_000,
  tradingValue: 105_000,
  fetchedAt: "2026-11-24T07:00:00.000Z",
};

function makeRow(market: string, code: string, currency: string) {
  return {
    item_json: JSON.stringify({
      ticker: { market, code, name: "Example Common Stock" },
      marketCap: {
        value: 123456789000,
        currency,
        observedAt: "2026-11-24T07:00:00.000Z",
        fetchedAt: "2026-11-24T07:01:00.000Z",
      },
      daily: {
        candles: [candle],
        metadata: {
          latestCandleDate: "20261124",
          dataUpdatedAt: "2026-11-24T07:00:00.000Z",
          returnedCount: 1,
        },
      },
    }),
  };
}

function makeBatch(rows: Array<{ item_json: string }>) {
  return { items_json: rows.map((row) => row.item_json).join(",") };
}

function fullRequest() {
  return new Request("http://localhost/api/public/daily-export/test?format=full");
}

function compactRequest() {
  return new Request("http://localhost/api/public/daily-export/test?format=compact");
}

function defaultRequest() {
  return new Request("http://localhost/api/public/daily-export/test");
}

async function waitForBackgroundStream(condition: () => boolean = () => true) {
  const deadline = performance.now() + 30_000;
  while (performance.now() < deadline) {
    if (condition()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for the public daily export background stream");
}

describe("public gzip daily export", () => {
  beforeEach(() => {
    queryMock.mockReset();
    Object.assign(poolStats, { totalCount: 2, idleCount: 2, waitingCount: 0 });
    clearPublicDailyExportResponseCache();
    clearPublicDailyExportUniverseCache();
    clearPublicDailyExportQueryFlights();
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["KR", "compact", 5],
    ["KR", "compact-v2", 7],
    ["KR", "compact-v3", 7],
    ["KR", "compact-v4", 4],
    ["KR", "full", 5],
    ["US", "compact", 5],
    ["US", "compact-v2", 7],
    ["US", "compact-v3", 7],
    ["US", "compact-v4", 4],
    ["US", "full", 5],
  ] as const)("uses configured gzip level for %s %s", (market, format, expectedLevel) => {
    expect(getPublicDailyExportGzipLevel(market, format)).toBe(expectedLevel);
  });

  it.each([
    ["KR", getKrExport, "kr_common_stock_universe", "005930", "KRW"],
    ["US", getUsExport, "us_common_stock_universe", "AAPL", "USD"],
  ] as const)("returns a no-auth, no-store gzip JSON export for %s", async (market, getExport, universeTable, code, currency) => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ market: market === "KR" ? "KOSPI" : "NAS", code, name: "Example Common Stock" }] })
      .mockResolvedValue({ rows: [makeBatch([makeRow(market === "KR" ? "KOSPI" : "NAS", code, currency)])] });

    const response = await getExport(fullRequest());
    const compressed = Buffer.from(await response.arrayBuffer());
    const payload = JSON.parse(gunzipSync(compressed).toString("utf8"));
    const [eligibilitySql] = queryMock.mock.calls[0] as [string];
    const [batchQuery] = queryMock.mock.calls[1] as [{ name: string; text: string; values: [string] }];
    const { name, text: sql, values } = batchQuery;
    const requestParameter = values[0];

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/gzip");
    expect(response.headers.get("content-disposition")).toBe(`attachment; filename="daily-candles-${market.toLowerCase()}.json.gz"`);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("content-length")).toBeNull();
    expect(response.headers.get("x-accel-buffering")).toBe("no");
    expect(response.headers.get("x-public-daily-export-cache")).toBe("MISS");
    expect(compressed[8]).toBe(0); // RFC 1952 XFL=0 for the configured gzip levels 4, 5, and 7.
    expect(payload).toEqual([{
      ticker: { market: market === "KR" ? "KOSPI" : "NAS", code, name: "Example Common Stock" },
      marketCap: {
        value: 123456789000,
        currency,
        observedAt: "2026-11-24T07:00:00.000Z",
        fetchedAt: "2026-11-24T07:01:00.000Z",
      },
      daily: {
        candles: [candle],
        metadata: {
          latestCandleDate: "20261124",
          dataUpdatedAt: "2026-11-24T07:00:00.000Z",
          returnedCount: 1,
        },
      },
    }]);
    expect(Object.keys(payload[0])).toEqual(["ticker", "marketCap", "daily"]);
    expect(eligibilitySql).toContain(`FROM ${universeTable} u`);
    expect(eligibilitySql).toContain("SELECT u.market, u.code, u.name");
    expect(eligibilitySql).toContain("u.instrument_type='COMMON_STOCK'");
    expect(sql).toContain("FROM jsonb_to_recordset($1::jsonb)");
    expect(sql).toContain(`/* public-daily-export-market: ${market.toLowerCase()} */`);
    expect(JSON.stringify(requestParameter)).toContain(code);
    expect(name).toBe(`public-daily-export-${market.toLowerCase()}-full-batch-v4`);
    expect(sql).not.toContain(universeTable);
    expect(JSON.stringify(requestParameter)).toContain("Example Common Stock");
    expect(sql).toContain("LEFT JOIN public_daily_export_candle_summaries d");
    expect(sql).toContain("LEFT JOIN instrument_fundamental_snapshots f");
    expect(sql).toContain("d.full_candles");
    expect(sql).not.toContain("to_jsonb(c)");
    expect(sql).toContain("json_build_object(");
    expect(sql).toContain("COALESCE(string_agg(row_to_json(payload)::text, ',' ORDER BY r.market, r.code), '') AS items_json");
    expect(sql).toContain('AS "marketCap"');
    expect(sql).toContain("item(market text, code text, name text)");
    expect(sql).toContain("'market', r.market, 'code', r.code, 'name', r.name");
    expect(sql).not.toContain("u.instrument_type='COMMON_STOCK'");
    expect(sql).not.toContain("LIMIT 20");
    expect(sql).not.toContain("FROM kr_recent_daily_candles c");
    expect(sql).not.toContain("FROM us_recent_daily_candles c");
    if (market === "US") {
      expect(eligibilitySql).toContain("u.is_dr=false");
      expect(eligibilitySql).toContain("CASE WHEN lower(COALESCE(u.english_name, '')) ~ '(adr|ads|deposit)'");
      expect(eligibilitySql).toContain("CASE WHEN lower(COALESCE(u.name, '')) ~ '(adr|ads|deposit)'");
      expect(eligibilitySql).toContain("THEN COALESCE(u.english_name, '') !~*");
      expect(eligibilitySql).toContain("THEN COALESCE(u.name, '') !~*");
    }
    expect(queryMock).toHaveBeenCalledTimes(2);
  });

  it("keeps compact tuples self-describing when compact is explicitly selected", async () => {
    const compactItem = JSON.parse(makeRow("KOSPI", "005930", "KRW").item_json);
    compactItem.daily = {
      ...compactItem.daily,
      candleEncoding: "tuple-v1",
      candleFields: ["date", "open", "high", "low", "close", "volume", "tradingValue", "fetchedAt"],
      candles: compactItem.daily.candles.map((entry: Record<string, unknown>) =>
        ["date", "open", "high", "low", "close", "volume", "tradingValue", "fetchedAt"].map((field) => entry[field]),
      ),
    };
    queryMock
      .mockResolvedValueOnce({ rows: [{ market: "KOSPI", code: "005930", name: "Example Common Stock", has_trading_value: true }] })
      .mockResolvedValueOnce({ rows: [makeBatch([{ item_json: JSON.stringify(compactItem, null, 2) }])] });

    const response = await getKrExport(new Request("http://localhost/api/public/daily-export/kr?format=compact"));
    const compressed = Buffer.from(await response.arrayBuffer());
    const raw = gunzipSync(compressed).toString("utf8");
    const payload = JSON.parse(raw);
    const sql = (queryMock.mock.calls[1]?.[0] as { text: string }).text;
    const name = (queryMock.mock.calls[1]?.[0] as { name: string }).name;

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/gzip");
    expect(response.headers.get("content-disposition")).toContain("daily-candles-kr-compact.json.gz");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(compressed[8]).toBe(0);
    expect(payload).toHaveLength(1);
    expect(payload[0].ticker).toEqual({ market: "KOSPI", code: "005930", name: "Example Common Stock" });
    expect(payload[0].marketCap).toMatchObject({ value: 123456789000, currency: "KRW" });
    expect(payload[0].daily.candleEncoding).toBe("tuple-v1");
    expect(payload[0].daily.candleFields).toEqual(["date", "open", "high", "low", "close", "volume", "tradingValue", "fetchedAt"]);
    expect(payload[0].daily.candles).toEqual([["20261124", 100, 110, 95, 105, 1_000, 105_000, "2026-11-24T07:00:00.000Z"]]);
    expect(payload[0].daily.metadata.returnedCount).toBe(payload[0].daily.candles.length);
    expect(payload[0].daily.candles.length).toBeLessThanOrEqual(20);
    expect(Object.keys(payload[0])).toEqual(["ticker", "marketCap", "daily"]);
    expect(raw).toBe(JSON.stringify(payload));
    expect(sql).toContain("d.compact_candles");
    expect(name).toBe("public-daily-export-kr-compact-batch-v4");
  });

  it("defaults to compact-v2 tuple values without repeated candle schema metadata", async () => {
    const compactItem = JSON.parse(makeRow("KOSPI", "005930", "KRW").item_json);
    compactItem.daily = {
      ...compactItem.daily,
      candles: compactItem.daily.candles.map((entry: Record<string, unknown>) =>
        ["date", "open", "high", "low", "close", "volume", "tradingValue", "fetchedAt"].map((field) => entry[field]),
      ),
    };
    queryMock
      .mockResolvedValueOnce({ rows: [{ market: "KOSPI", code: "005930", name: "Example Common Stock", has_trading_value: true }] })
      .mockResolvedValueOnce({ rows: [makeBatch([{ item_json: JSON.stringify(compactItem, null, 2) }])] });

    const response = await getKrExport(new Request("http://localhost/api/public/daily-export/kr"));
    const compressed = Buffer.from(await response.arrayBuffer());
    const payload = JSON.parse(gunzipSync(compressed).toString("utf8"));
    const sql = (queryMock.mock.calls[1]?.[0] as { text: string }).text;
    const name = (queryMock.mock.calls[1]?.[0] as { name: string }).name;

    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("daily-candles-kr-compact-v2.json.gz");
    expect(payload[0].daily.candles).toEqual([["20261124", 100, 110, 95, 105, 1_000, 105_000, "2026-11-24T07:00:00.000Z"]]);
    expect(payload[0].daily).not.toHaveProperty("candleEncoding");
    expect(payload[0].daily).not.toHaveProperty("candleFields");
    expect(payload[0].daily.metadata.returnedCount).toBe(payload[0].daily.candles.length);
    expect(payload[0].daily.candles.length).toBeLessThanOrEqual(20);
    expect(sql).toContain("d.compact_candles");
    expect(name).toBe("public-daily-export-kr-compact-v2-batch-v4");
  });

  it("returns compact-v3 batch-columnar chunks with field order and value parity", async () => {
    const rows = [
      JSON.parse(makeRow("KOSPI", "005930", "KRW").item_json),
      JSON.parse(makeRow("KOSDAQ", "000660", "KRW").item_json),
    ];
    const candleFields = ["date", "open", "high", "low", "close", "volume", "tradingValue", "fetchedAt"] as const;
    const columnarBatch = {
      ticker: rows.map((row) => [row.ticker.market, row.ticker.code, row.ticker.name]),
      marketCap: rows.map((row) => [row.marketCap.value, row.marketCap.currency, row.marketCap.observedAt, row.marketCap.fetchedAt]),
      daily: rows.map((row) => [
        row.daily.candles.map((entry: Record<string, unknown>) => candleFields.map((field) => entry[field])),
        row.daily.metadata.latestCandleDate,
        row.daily.metadata.dataUpdatedAt,
        row.daily.metadata.returnedCount,
      ]),
    };
    queryMock
      .mockResolvedValueOnce({ rows: [
        { market: "KOSPI", code: "005930", name: "Example Common Stock" },
        { market: "KOSDAQ", code: "000660", name: "Example Common Stock" },
      ] })
      .mockResolvedValueOnce({ rows: [{ items_json: JSON.stringify(columnarBatch, null, 2) }] });

    const response = await getKrExport(new Request("http://localhost/api/public/daily-export/kr?format=compact-v3"));
    const compressed = Buffer.from(await response.arrayBuffer());
    const payload = JSON.parse(gunzipSync(compressed).toString("utf8"));
    const sql = (queryMock.mock.calls[1]?.[0] as { text: string }).text;
    const name = (queryMock.mock.calls[1]?.[0] as { name: string }).name;

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/gzip");
    expect(response.headers.get("content-disposition")).toContain("daily-candles-kr-compact-v3.json.gz");
    expect(response.headers.get("x-public-daily-export-cache")).toBe("MISS");
    expect(payload.format).toBe("compact-v3");
    expect(payload.alignment).toBe("same index within each chunk");
    expect(payload.fields).toEqual({
      ticker: ["market", "code", "name"],
      marketCap: ["value", "currency", "observedAt", "fetchedAt"],
      daily: ["candles", "latestCandleDate", "dataUpdatedAt", "returnedCount"],
      candle: candleFields,
    });
    expect(payload.chunks).toEqual([columnarBatch]);
    expect(payload.chunks[0].ticker.map((ticker: string[]) => ticker[1])).toEqual(["005930", "000660"]);
    expect(payload.chunks[0].daily.every((daily: unknown[]) => Array.isArray(daily[0]) && daily[0].length <= 20 && daily[0].every((tuple: unknown) => Array.isArray(tuple) && tuple.length === 8))).toBe(true);
    expect(sql).toContain("json_agg(json_build_array(r.market, r.code, r.name) ORDER BY r.market, r.code)");
    expect(sql).toContain("COALESCE(d.compact_candles, '[]'::json)");
    expect(name).toBe("public-daily-export-kr-compact-v3-batch-v1");
    expect(getRecentPublicDailyExportTimings("KR")[0]).toMatchObject({ format: "compact-v3", tickerCount: 2 });
  });

  it("returns compact-v4 candle columns with exact compact-v3 value parity", async () => {
    const rows = [
      JSON.parse(makeRow("KOSPI", "005930", "KRW").item_json),
      JSON.parse(makeRow("KOSDAQ", "000660", "KRW").item_json),
    ];
    rows[1].daily.candles = [];
    rows[1].daily.metadata.returnedCount = 0;
    const candleFields = ["date", "open", "high", "low", "close", "volume", "tradingValue", "fetchedAt"] as const;
    const sqlBatch = {
      ticker: rows.map((row) => [row.ticker.market, row.ticker.code, row.ticker.name]),
      marketCap: rows.map((row) => [row.marketCap.value, row.marketCap.currency, row.marketCap.observedAt, row.marketCap.fetchedAt]),
      daily: rows.map((row) => [
        candleFields.map((field) => row.daily.candles.map((entry: Record<string, unknown>) => entry[field])),
        row.daily.metadata.latestCandleDate,
        row.daily.metadata.dataUpdatedAt,
        row.daily.metadata.returnedCount,
      ]),
    };
    queryMock
      .mockResolvedValueOnce({ rows: [
        { market: "KOSPI", code: "005930", name: "Example Common Stock" },
        { market: "KOSDAQ", code: "000660", name: "Example Common Stock" },
      ] })
      .mockResolvedValueOnce({ rows: [{ items_json: JSON.stringify(sqlBatch, null, 2) }] });

    const response = await getKrExport(new Request("http://localhost/api/public/daily-export/kr?format=compact-v4"));
    const payload = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString("utf8"));
    const sql = (queryMock.mock.calls[1]?.[0] as { text: string }).text;
    const name = (queryMock.mock.calls[1]?.[0] as { name: string }).name;
    const restored = payload.chunks[0].ticker.map((ticker: string[], index: number) => {
      const daily = payload.chunks[0].daily[index];
      const candles = daily[0][0].map((_: unknown, candleIndex: number) => Object.fromEntries(
        candleFields.map((field, fieldIndex) => [field, daily[0][fieldIndex][candleIndex]]),
      ));
      return {
        ticker: Object.fromEntries(["market", "code", "name"].map((field, fieldIndex) => [field, ticker[fieldIndex]])),
        marketCap: Object.fromEntries(["value", "currency", "observedAt", "fetchedAt"].map((field, fieldIndex) => [field, payload.chunks[0].marketCap[index][fieldIndex]])),
        daily: { candles, metadata: Object.fromEntries(["latestCandleDate", "dataUpdatedAt", "returnedCount"].map((field, fieldIndex) => [field, daily[fieldIndex + 1]])) },
      };
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/gzip");
    expect(response.headers.get("content-disposition")).toContain("daily-candles-kr-compact-v4.json.gz");
    expect(payload.format).toBe("compact-v4");
    expect(payload.alignment).toContain("same index within each ticker candle column");
    expect(payload.fields).toEqual({
      ticker: ["market", "code", "name"],
      marketCap: ["value", "currency", "observedAt", "fetchedAt"],
      daily: ["candleColumns", "latestCandleDate", "dataUpdatedAt", "returnedCount"],
      candle: candleFields,
    });
    expect(payload.chunks).toHaveLength(1);
    expect(payload.chunks[0].ticker).toEqual(sqlBatch.ticker);
    expect(payload.chunks[0].marketCap).toEqual(sqlBatch.marketCap);
    expect(payload.chunks[0].ticker.map((ticker: string[]) => ticker[1])).toEqual(["005930", "000660"]);
    expect(payload.chunks[0].daily.every((daily: unknown[]) => daily[0].length === 8 && daily[0].every((column: unknown) => Array.isArray(column) && column.length <= 20))).toBe(true);
    expect(payload.chunks[0].daily[0][0]).toEqual(sqlBatch.daily[0][0]);
    expect(payload.chunks[0].daily[1][0]).toEqual([[], [], [], [], [], [], [], []]);
    expect(restored).toEqual(rows);
    expect(sql).toContain("COALESCE(d.compact_candle_columns, '[]'::json)");
    expect(name).toBe("public-daily-export-kr-compact-v4-batch-v1");
    expect(getRecentPublicDailyExportTimings("KR")[0]).toMatchObject({
      format: "compact-v4",
      tickerCount: 2,
      jsonMinifyDurationMs: expect.any(Number),
    });
  });

  it("uses a smaller first query for KR compact-v4 while keeping five ordered batches", async () => {
    const universe = Array.from({ length: 2_336 }, (_, index) => ({
      market: "KOSPI",
      code: String(index + 1).padStart(6, "0"),
      name: `Stock ${index + 1}`,
    }));
    queryMock
      .mockResolvedValueOnce({ rows: universe })
      .mockImplementation(async (query) => {
        const requested = JSON.parse((query as { values: [string] }).values[0]) as typeof universe;
        return { rows: [{ items_json: JSON.stringify({
          ticker: requested.map(({ market, code, name }) => [market, code, name]),
          marketCap: requested.map(() => [null, "KRW", null, null]),
          daily: requested.map(() => [[], null, null, 0]),
        }) }] };
      });

    const response = await getKrExport(new Request("http://localhost/api/public/daily-export/kr?format=compact-v4"));
    const payload = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString("utf8"));
    const batchSizes = queryMock.mock.calls.slice(1).map(([query]) =>
      JSON.parse((query as { values: [string] }).values[0]).length,
    );

    expect(batchSizes).toEqual([200, 534, 534, 534, 534]);
    expect(payload.chunks.flatMap((chunk: { ticker: string[][] }) => chunk.ticker)).toHaveLength(2_336);
    expect(payload.chunks[0].ticker[0]).toEqual(["KOSPI", "000001", "Stock 1"]);
    expect(payload.chunks.at(-1).ticker.at(-1)).toEqual(["KOSPI", "002336", "Stock 2336"]);
    expect(payload.chunks.every((chunk: { daily: unknown[][] }) => chunk.daily.every((daily) => daily[3] <= 20))).toBe(true);
  });

  it("keeps compact-v3 chunks valid across database batch boundaries", async () => {
    const universe = Array.from({ length: 501 }, (_, index) => ({
      market: "KOSPI",
      code: String(index + 1).padStart(6, "0"),
      name: `Stock ${index + 1}`,
    }));
    const batchJson = (keys: typeof universe) => JSON.stringify({
      ticker: keys.map((key) => [key.market, key.code, key.name]),
      marketCap: keys.map(() => [null, "KRW", null, null]),
      daily: keys.map(() => [[], null, null, 0]),
    });
    queryMock
      .mockResolvedValueOnce({ rows: universe })
      .mockResolvedValueOnce({ rows: [{ items_json: batchJson(universe.slice(0, 500)) }] })
      .mockResolvedValueOnce({ rows: [{ items_json: batchJson(universe.slice(500)) }] });

    const response = await getKrExport(new Request("http://localhost/api/public/daily-export/kr?format=compact-v3"));
    const payload = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString("utf8"));

    expect(payload.chunks).toHaveLength(2);
    expect(payload.chunks.map((chunk: { ticker: unknown[] }) => chunk.ticker.length)).toEqual([500, 1]);
    expect(payload.chunks[0].ticker[0]).toEqual(["KOSPI", "000001", "Stock 1"]);
    expect(payload.chunks[1].ticker[0]).toEqual(["KOSPI", "000501", "Stock 501"]);
    expect(queryMock).toHaveBeenCalledTimes(3);
  });

  it("prewarms the eligible universe so the first export skips its cold universe query", async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ market: "KOSPI", code: "005930", name: "Example Common Stock" }] });

    const warmed = await warmPublicDailyExportUniverse("KR");

    expect(warmed).toMatchObject({ cacheStatus: "MISS", tickerCount: 1, elapsedMs: expect.any(Number) });
    expect(queryMock).toHaveBeenCalledTimes(1);

    queryMock.mockResolvedValueOnce({ rows: [makeBatch([makeRow("KOSPI", "005930", "KRW")])] });
    const response = await getKrExport(fullRequest());
    await response.arrayBuffer();

    expect(response.status).toBe(200);
    expect(response.headers.get("x-public-daily-export-cache")).toBe("MISS");
    expect(getRecentPublicDailyExportTimings("KR")[0]).toMatchObject({
      universeCacheStatus: "HIT",
      universeQueryMs: 0,
      tickerCount: 1,
    });
    expect(queryMock).toHaveBeenCalledTimes(2);
  });

  it("rejects unsupported daily export formats without querying the DB", async () => {
    const response = await getKrExport(new Request("http://localhost/api/public/daily-export/kr?format=unknown"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, error: "INVALID_FORMAT" });
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("returns 503 when the official active common-stock universe is empty", async () => {
    queryMock.mockResolvedValue({ rows: [] });
    const response = await getKrExport(fullRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, error: "DAILY_EXPORT_UNAVAILABLE" });
  });

  it("serves a completed gzip snapshot from the bounded server cache", async () => {
    queryMock.mockResolvedValue({ rows: [makeRow("KOSPI", "005930", "KRW")] });

    const first = await getKrExport(defaultRequest());
    const firstBytes = Buffer.from(await first.arrayBuffer());
    const second = await getKrExport(defaultRequest());
    const secondBytes = Buffer.from(await second.arrayBuffer());

    expect(first.headers.get("cache-control")).toContain("no-store");
    expect(first.headers.get("x-public-daily-export-cache")).toBe("MISS");
    expect(first.headers.get("content-length")).toBeNull();
    expect(second.headers.get("cache-control")).toContain("no-store");
    expect(second.headers.get("x-public-daily-export-cache")).toBe("HIT");
    expect(second.headers.get("x-accel-buffering")).toBe("no");
    expect(secondBytes).toEqual(firstBytes);
    expect(JSON.parse(gunzipSync(secondBytes).toString("utf8"))).toHaveLength(1);
    expect(queryMock).toHaveBeenCalledTimes(2);
  });

  it("fills the gzip cache without enqueuing a response body in cache-only mode", async () => {
    const eligible = { market: "KOSPI", code: "005930", name: "Example Common Stock", has_trading_value: true };
    const batch = makeRow("KOSPI", "005930", "KRW");
    queryMock
      .mockResolvedValueOnce({ rows: [eligible] })
      .mockResolvedValueOnce({ rows: [makeBatch([batch])] });

    const response = await getPublicDailyExport("KR", "full", { bypassResponseCache: true, cacheOnly: true });
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer())).toHaveLength(0);

    const cached = getCachedPublicDailyExport("KR", "full");
    expect(cached?.state).toBe("HIT");
    expect(JSON.parse(gunzipSync(cached!.bytes).toString("utf8"))).toEqual([JSON.parse(batch.item_json!)]);
    expect(getRecentPublicDailyExportTimings("KR")[0]?.gzipBytes).toBeGreaterThan(0);
  });

  it("serves stale gzip immediately and refreshes the snapshot in the background after cache expiry", async () => {
    const eligible = { market: "KOSPI", code: "005930", name: "Example Common Stock", has_trading_value: true };
    const batch = makeRow("KOSPI", "005930", "KRW");
    queryMock.mockResolvedValueOnce({ rows: [eligible] }).mockResolvedValueOnce({ rows: [batch] });

    const initial = await getKrExport(defaultRequest());
    const initialBytes = Buffer.from(await initial.arrayBuffer());
    expect(initial.headers.get("x-public-daily-export-cache")).toBe("MISS");

    queryMock.mockClear();
    queryMock.mockResolvedValueOnce({ rows: [batch] });
    const dateNow = Date.now();
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(dateNow + 8 * 60_000 + 1);

    const stale = await getKrExport(defaultRequest());
    const staleBytes = Buffer.from(await stale.arrayBuffer());
    expect(stale.status).toBe(200);
    expect(stale.headers.get("cache-control")).toContain("no-store");
    expect(stale.headers.get("x-public-daily-export-cache")).toBe("STALE");
    expect(stale.headers.get("x-accel-buffering")).toBe("no");
    expect(staleBytes).toEqual(initialBytes);

    await waitForBackgroundStream(() => queryMock.mock.calls.length === 1 && getCachedPublicDailyExport("KR", "compact-v2")?.state === "HIT");
    expect(queryMock).toHaveBeenCalledTimes(1); // response expired; eligible universe remains warm for ten minutes.
    expect(getRecentPublicDailyExportTimings("KR")[0]?.universeCacheStatus).toBe("HIT");
    expect(getCachedPublicDailyExport("KR", "compact-v2")?.state).toBe("HIT");
    dateNowSpy.mockRestore();

    const refreshed = await getKrExport(defaultRequest());
    expect(refreshed.headers.get("x-public-daily-export-cache")).toBe("HIT");
    expect(Buffer.from(await refreshed.arrayBuffer())).toEqual(initialBytes);
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it("coalesces concurrent stale requests into one background database refresh after cache expiry", async () => {
    const eligible = { market: "KOSPI", code: "005930", name: "Example Common Stock", has_trading_value: true };
    const batch = makeRow("KOSPI", "005930", "KRW");
    queryMock.mockResolvedValueOnce({ rows: [eligible] }).mockResolvedValueOnce({ rows: [batch] });
    const initial = await getKrExport(fullRequest());
    const initialBytes = Buffer.from(await initial.arrayBuffer());

    let resolveBatch: ((value: { rows: typeof batch[] }) => void) | undefined;
    queryMock.mockClear();
    queryMock.mockImplementationOnce(() => new Promise((resolve) => {
      resolveBatch = resolve;
    }));
    const dateNow = Date.now();
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(dateNow + 8 * 60_000 + 1);

    const [firstStale, secondStale] = await Promise.all([
      getKrExport(fullRequest()),
      getKrExport(fullRequest()),
    ]);
    expect(firstStale.headers.get("x-public-daily-export-cache")).toBe("STALE");
    expect(secondStale.headers.get("x-public-daily-export-cache")).toBe("STALE");
    await Promise.all([firstStale.arrayBuffer(), secondStale.arrayBuffer()]);
    await waitForBackgroundStream(() => queryMock.mock.calls.length === 1);
    expect(queryMock).toHaveBeenCalledTimes(1); // one shared background batch query; the universe is still warm.
    const backgroundArrayBufferSpy = vi.spyOn(Response.prototype, "arrayBuffer");
    resolveBatch?.({ rows: [batch] });
    await waitForBackgroundStream(() => getCachedPublicDailyExport("KR", "full")?.state === "HIT");
    expect(backgroundArrayBufferSpy).not.toHaveBeenCalled();
    backgroundArrayBufferSpy.mockRestore();
    expect(getCachedPublicDailyExport("KR", "full")?.state).toBe("HIT");
    expect(Buffer.from(getCachedPublicDailyExport("KR", "full")!.bytes)).toEqual(initialBytes);
    expect(getRecentPublicDailyExportTimings("KR")[0]?.gzipBytes).toBe(initialBytes.length);
    dateNowSpy.mockRestore();
  });

  it("serializes background refreshes across formats while stale responses stay immediate", async () => {
    const eligible = { market: "KOSPI", code: "005930", name: "Example Common Stock", has_trading_value: true };
    const batch = makeRow("KOSPI", "005930", "KRW");
    queryMock
      .mockResolvedValueOnce({ rows: [eligible] })
      .mockResolvedValue({ rows: [makeBatch([batch])] });

    const initialFull = await getKrExport(fullRequest());
    const initialCompact = await getKrExport(compactRequest());
    await Promise.all([initialFull.arrayBuffer(), initialCompact.arrayBuffer()]);

    let resolveFirst: ((value: { rows: ReturnType<typeof makeBatch>[] }) => void) | undefined;
    let resolveSecond: ((value: { rows: ReturnType<typeof makeBatch>[] }) => void) | undefined;
    queryMock.mockReset();
    queryMock
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 8 * 60_000 + 1);

    const [staleFull, staleCompact] = await Promise.all([
      getKrExport(fullRequest()),
      getKrExport(compactRequest()),
    ]);
    expect(staleFull.headers.get("x-public-daily-export-cache")).toBe("STALE");
    expect(staleCompact.headers.get("x-public-daily-export-cache")).toBe("STALE");
    await Promise.all([staleFull.arrayBuffer(), staleCompact.arrayBuffer()]);
    await waitForBackgroundStream(() => queryMock.mock.calls.length === 1);
    expect(queryMock).toHaveBeenCalledTimes(1);

    resolveFirst?.({ rows: [makeBatch([batch])] });
    await waitForBackgroundStream(() => queryMock.mock.calls.length === 2);
    expect(queryMock).toHaveBeenCalledTimes(2);
    resolveSecond?.({ rows: [makeBatch([batch])] });
    await waitForBackgroundStream(() => getCachedPublicDailyExport("KR", "full")?.state === "HIT" && getCachedPublicDailyExport("KR", "compact")?.state === "HIT");
    expect(getCachedPublicDailyExport("KR", "full")?.state).toBe("HIT");
    expect(getCachedPublicDailyExport("KR", "compact")?.state).toBe("HIT");
    dateNowSpy.mockRestore();
  });

  it("logs database, streaming, first-byte, and gzip timings after the response completes", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    queryMock
      .mockResolvedValueOnce({ rows: [{ market: "KOSPI", code: "005930", name: "Example Common Stock", has_trading_value: true }] })
      .mockImplementationOnce(async () => {
        Object.assign(poolStats, { totalCount: 10, idleCount: 0, waitingCount: 3 });
        return { rows: [makeRow("KOSPI", "005930", "KRW")] };
      });

    const response = await getKrExport(fullRequest());
    await response.arrayBuffer();

    const performanceLog = infoSpy.mock.calls.find(([message]) =>
      message === "[API /public/daily-export/kr] performance",
    );
    expect(performanceLog?.[1]).toMatchObject({
      market: "KR",
      tickerCount: 1,
      universeCacheStatus: "MISS",
      batchCount: 1,
      batchQueryCount: 1,
      batchQueryCoalescedCount: 0,
      batchWaveCount: 1,
      batchQuerySamples: [expect.objectContaining({
        completionMs: expect.any(Number),
        resultCodeUnits: expect.any(Number),
      })],
      jsonMinifyDurationMs: expect.any(Number),
      gzipInputWriteCallbackDurationMs: expect.any(Number),
      gzipFlushCallbackDurationMs: expect.any(Number),
      gzipOutputChunkCount: expect.any(Number),
      gzipBatchWriteSamples: [expect.objectContaining({
        batchIndex: 0,
        inputCodeUnits: expect.any(Number),
        minifiedBytes: expect.any(Number),
        minifyMs: expect.any(Number),
        writeCallbackMs: expect.any(Number),
      })],
    });
    expect(performanceLog?.[1]).toEqual(expect.objectContaining({
      universeQueryMs: expect.any(Number),
      batchQueryWallMs: expect.any(Number),
      batchQueryDurationMs: expect.any(Number),
      maxBatchQueryMs: expect.any(Number),
      poolAcquireDurationMs: expect.any(Number),
      maxPoolAcquireMs: expect.any(Number),
      queryExecutionDurationMs: expect.any(Number),
      maxQueryExecutionMs: expect.any(Number),
      timeToFirstGzipByteMs: expect.any(Number),
      timeToFirstTickerWriteMs: expect.any(Number),
      streamDurationMs: expect.any(Number),
      totalElapsedMs: expect.any(Number),
      processCpuUserMs: expect.any(Number),
      processCpuSystemMs: expect.any(Number),
      poolTotalCountPeakObserved: 10,
      poolIdleCountMinObserved: 0,
      poolWaitingCountPeakObserved: 3,
      gzipBytes: expect.any(Number),
    }));
    expect(getRecentPublicDailyExportTimings("KR")[0]).toMatchObject({
      poolTotalCountPeakObserved: 10,
      poolIdleCountMinObserved: 0,
      poolWaitingCountPeakObserved: 3,
    });
    expect(getRecentPublicDailyExportTimings("KR")[0]?.batchQuerySamples[0]?.resultCodeUnits)
      .toBe(makeBatch([makeRow("KOSPI", "005930", "KRW")]).items_json.length);
  });

  it("reads precomputed candle summaries without inspecting the candle schema", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ market: "KOSPI", code: "005930", name: "Example Common Stock" }] })
      .mockResolvedValueOnce({ rows: [makeRow("KOSPI", "005930", "KRW")] });

    const response = await getKrExport(fullRequest());
    await response.arrayBuffer();
    const [universeSql] = queryMock.mock.calls[0] as [string];
    const [{ text: sql }] = queryMock.mock.calls[1] as [{ text: string }];

    expect(response.status).toBe(200);
    expect(universeSql).not.toContain("pg_attribute");
    expect(sql).toContain("LEFT JOIN public_daily_export_candle_summaries d");
    expect(sql).toContain("d.full_candles");
    expect(sql).not.toContain("us_recent_daily_candles");
    expect(sql).not.toContain("kr_recent_daily_candles");
  });

  it("splits large ticker universes into bounded 500-ticker lookup batches", async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: Array.from({ length: 1_001 }, (_, index) => ({ market: "KOSPI", code: `T${index}`, name: "Example Common Stock", has_trading_value: true })),
      })
      .mockResolvedValue({ rows: [makeRow("KOSPI", "005930", "KRW")] });

    const response = await getKrExport(fullRequest());
    await response.arrayBuffer();
    const batchSizes = queryMock.mock.calls.slice(1).map(([query]) =>
      JSON.parse((query as { values: [string] }).values[0]).length,
    );

    expect(response.status).toBe(200);
    expect(batchSizes).toEqual([500, 500, 1]);
    expect(queryMock).toHaveBeenCalledTimes(4);
  });

  it("splits full-format US ticker universes into bounded 800-ticker lookup batches", async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: Array.from({ length: 2_501 }, (_, index) => ({ market: "NAS", code: `T${index}`, name: "Example Common Stock", has_trading_value: true })),
      })
      .mockResolvedValue({ rows: [makeRow("NAS", "AAPL", "USD")] });

    const response = await getUsExport(fullRequest());
    await response.arrayBuffer();
    const batchSizes = queryMock.mock.calls.slice(1).map(([query]) =>
      JSON.parse((query as { values: [string] }).values[0]).length,
    );

    expect(response.status).toBe(200);
    expect(batchSizes).toEqual([250, 800, 800, 651]);
  });

  it("writes the ordered compact US first ticker batch before slower later database batches", async () => {
    const universeRows = Array.from({ length: 2_501 }, (_, index) => ({
      market: "NAS",
      code: `T${String(index).padStart(5, "0")}`,
      name: "Example Common Stock",
      has_trading_value: true,
    }));
    queryMock
      .mockResolvedValueOnce({ rows: universeRows })
      .mockImplementation(async (query) => {
        const requestedKeys = JSON.parse((query as { values: [string] }).values[0]) as Array<{ market: string; code: string }>;
        if (requestedKeys.length > 100) await new Promise((resolve) => setTimeout(resolve, 700));
        return { rows: [makeBatch(requestedKeys.map(({ market, code }) => makeRow(market, code, "USD")))] };
      });

    const response = await getUsExport(new Request("http://localhost/api/public/daily-export/us?format=compact"));
    const payload = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString("utf8"));
    const timing = getRecentPublicDailyExportTimings("US")[0];
    const batchSizes = queryMock.mock.calls.slice(1).map(([query]) =>
      JSON.parse((query as { values: [string] }).values[0]).length,
    );

    expect(batchSizes).toEqual([100, 1_000, 1_000, 401]);
    expect(timing?.maxBatchQueryMs).toBeGreaterThanOrEqual(650);
    expect(timing?.timeToFirstTickerWriteMs).toBeLessThan(500);
    expect(payload).toHaveLength(2_501);
    expect(payload[0].ticker.code).toBe("T00000");
    expect(payload.at(-1).ticker.code).toBe("T02500");
  });

  it("keeps US batch lookups in one wave below ten concurrent queries", async () => {
    let active = 0;
    let peakActive = 0;
    queryMock
      .mockResolvedValueOnce({
        rows: Array.from({ length: 5_501 }, (_, index) => ({ market: "NAS", code: `T${index}`, name: "Example Common Stock", has_trading_value: true })),
      })
      .mockImplementation(async () => {
        active += 1;
        peakActive = Math.max(peakActive, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        return { rows: [makeRow("NAS", "AAPL", "USD")] };
      });

    const response = await getUsExport(fullRequest());
    await response.arrayBuffer();

    expect(response.status).toBe(200);
    expect(queryMock).toHaveBeenCalledTimes(9);
    expect(peakActive).toBe(8);
    expect(getRecentPublicDailyExportTimings("US")[0]).toMatchObject({ batchCount: 8, batchWaveCount: 1, batchQueryCount: 8 });
  });

  it("uses the proven 100-ticker first batch and 1,000-ticker batches for default compact US exports", async () => {
    const universeRows = Array.from({ length: 5_011 }, (_, index) => ({
      market: "NAS",
      code: `T${String(index).padStart(5, "0")}`,
      name: "Example Common Stock",
    }));
    queryMock
      .mockResolvedValueOnce({ rows: universeRows })
      .mockImplementation(async (query) => {
        const requestedKeys = JSON.parse((query as { values: [string] }).values[0]) as Array<{ market: string; code: string }>;
        return { rows: [makeBatch(requestedKeys.map(({ market, code }) => makeRow(market, code, "USD")))] };
      });

    const response = await getPublicDailyExport("US", "compact", { bypassResponseCache: true });
    expect(response.status).toBe(200);
    await response.arrayBuffer();
    const batchSizes = queryMock.mock.calls.slice(1).map(([query]) =>
      JSON.parse((query as { values: [string] }).values[0]).length,
    );

    expect(batchSizes).toEqual([100, 1_000, 1_000, 1_000, 1_000, 911]);
    expect(getRecentPublicDailyExportTimings("US")[0]).toMatchObject({ batchCount: 6, batchWaveCount: 1, batchQueryCount: 6 });
  });

  it("keeps 500-ticker batches for compact KR exports", async () => {
    const universeRows = Array.from({ length: 1_200 }, (_, index) => ({
      market: "KRX",
      code: String(index).padStart(6, "0"),
      name: "Example Common Stock",
    }));
    queryMock
      .mockResolvedValueOnce({ rows: universeRows })
      .mockImplementation(async (query) => {
        const requestedKeys = JSON.parse((query as { values: [string] }).values[0]) as Array<{ market: string; code: string }>;
        return { rows: [makeBatch(requestedKeys.map(({ market, code }) => makeRow(market, code, "KRW")))] };
      });

    const response = await getPublicDailyExport("KR", "compact", { bypassResponseCache: true });
    expect(response.status).toBe(200);
    await response.arrayBuffer();
    const batchSizes = queryMock.mock.calls.slice(1).map(([query]) =>
      JSON.parse((query as { values: [string] }).values[0]).length,
    );

    expect(batchSizes).toEqual([500, 500, 200]);
    expect(getRecentPublicDailyExportTimings("KR")[0]).toMatchObject({ batchCount: 3, batchWaveCount: 1, batchQueryCount: 3 });
  });

  it("shares identical US batch queries across concurrent cold exports", async () => {
    const eligible = { market: "NAS", code: "AAPL", name: "Example Common Stock" };
    const batch = makeRow("NAS", "AAPL", "USD");
    let resolveBatch: ((value: { rows: typeof batch[] }) => void) | undefined;
    queryMock.mockResolvedValueOnce({ rows: [eligible] }).mockImplementationOnce(() => new Promise((resolve) => {
      resolveBatch = resolve;
    }));

    const [first, second] = await Promise.all([
      getUsExport(fullRequest()),
      getUsExport(fullRequest()),
    ]);
    expect(first.headers.get("x-public-daily-export-cache")).toBe("MISS");
    expect(second.headers.get("x-public-daily-export-cache")).toBe("MISS");

    const bodies = Promise.all([first.arrayBuffer(), second.arrayBuffer()]);
    await waitForBackgroundStream(() => queryMock.mock.calls.length === 2);
    expect(queryMock).toHaveBeenCalledTimes(2); // one universe load and one shared candle/fundamental batch.
    const requestedKeys = JSON.parse((queryMock.mock.calls[1]?.[0] as { values: [string] }).values[0]);
    expect(requestedKeys).toEqual([eligible].map(({ market, code, name }) => ({ market, code, name })));

    resolveBatch?.({ rows: [batch] });
    const [firstBytes, secondBytes] = await bodies;
    expect(gunzipSync(Buffer.from(firstBytes)).toString("utf8"))
      .toBe(gunzipSync(Buffer.from(secondBytes)).toString("utf8"));
    expect(getRecentPublicDailyExportTimings("US").slice(0, 2)
      .map((timing) => timing.batchQueryCoalescedCount).sort())
      .toEqual([0, 1]);
  });

  it("keeps KR batch lookups at five concurrent queries", async () => {
    let active = 0;
    let peakActive = 0;
    queryMock
      .mockResolvedValueOnce({
        rows: Array.from({ length: 2_501 }, (_, index) => ({ market: "KOSPI", code: `T${index}`, name: "Example Common Stock", has_trading_value: true })),
      })
      .mockImplementation(async () => {
        active += 1;
        peakActive = Math.max(peakActive, active);
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
        return { rows: [makeRow("KOSPI", "005930", "KRW")] };
      });

    const response = await getKrExport(fullRequest());
    await response.arrayBuffer();

    expect(response.status).toBe(200);
    expect(queryMock).toHaveBeenCalledTimes(7);
    expect(peakActive).toBe(5);
  });

  it("keeps the gzip response flowing while a database batch is pending", async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ market: "KOSPI", code: "005930", name: "Example Common Stock", has_trading_value: true }] })
      .mockImplementationOnce(() => new Promise((resolve) => {
        setTimeout(() => resolve({ rows: [makeRow("KOSPI", "005930", "KRW")] }), 8_000);
      }));

    const response = await getKrExport(fullRequest());
    const reader = response.body!.getReader();
    const firstChunk = await reader.read();
    const waitingSince = Date.now();
    const heartbeatChunk = await reader.read();

    expect(firstChunk.done).toBe(false);
    expect(heartbeatChunk.done).toBe(false);
    expect(Date.now() - waitingSince).toBeLessThan(7_500);

    const chunks = [Buffer.from(firstChunk.value!), Buffer.from(heartbeatChunk.value!)];
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      chunks.push(Buffer.from(part.value));
    }
    const payload = JSON.parse(gunzipSync(Buffer.concat(chunks)).toString("utf8"));
    expect(payload).toHaveLength(1);
    expect(payload[0].ticker.code).toBe("005930");
  });

  it("streams an earlier completed batch while a later concurrent batch is still pending", async () => {
    let batchIndex = 0;
    queryMock
      .mockResolvedValueOnce({
        rows: Array.from({ length: 501 }, (_, index) => ({ market: "KOSPI", code: `T${String(index).padStart(4, "0")}`, name: "Example Common Stock", has_trading_value: true })),
      })
      .mockImplementation(async () => {
        const index = batchIndex++;
        if (index === 1) await new Promise((resolve) => setTimeout(resolve, 4_000));
        return { rows: Array.from({ length: index === 0 ? 500 : 1 }, (_, rowIndex) => makeRow("KOSPI", `T${String(index * 500 + rowIndex).padStart(4, "0")}`, "KRW")) };
      });

    const response = await getKrExport(fullRequest());
    const reader = response.body!.getReader();
    const firstChunk = await reader.read();
    const waitingSince = Date.now();
    const firstBatchChunk = await reader.read();

    expect(firstChunk.done).toBe(false);
    expect(firstBatchChunk.done).toBe(false);
    expect(Date.now() - waitingSince).toBeLessThan(3_000);

    const chunks = [Buffer.from(firstChunk.value!), Buffer.from(firstBatchChunk.value!)];
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      chunks.push(Buffer.from(part.value));
    }
    const payload = JSON.parse(gunzipSync(Buffer.concat(chunks)).toString("utf8"));
    expect(payload).toHaveLength(501);
    expect(payload[0].ticker.code).toBe("T0000");
    expect(payload.at(-1).ticker.code).toBe("T0500");
  });

  it.each([
    ["KR", getKrExport, "KOSPI", "KRW", 500, [500, 1]],
    ["US", getUsExport, "NAS", "USD", 800, [250, 551]],
  ] as const)("uses the configured %s public export batch sizes", async (market, getExport, exchange, currency, batchSize, expectedBatchSizes) => {
    const universeRows = Array.from({ length: batchSize + 1 }, (_, index) => ({
      market: exchange,
      code: `T${String(index).padStart(5, "0")}`,
      name: "Example Common Stock",
      has_trading_value: true,
    }));
    queryMock
      .mockResolvedValueOnce({ rows: universeRows })
      .mockImplementation(async (query) => {
        const requestedKeys = JSON.parse((query as { values: [string] }).values[0]) as Array<{ market: string; code: string }>;
        const requestedCodes = new Set(requestedKeys.map((key) => key.code));
        const batch = universeRows.filter(({ code }) => requestedCodes.has(code));
        return { rows: batch.map(({ market: itemMarket, code }) => makeRow(itemMarket, code, currency)) };
      });

    const response = await getExport(fullRequest());
    const compressed = Buffer.from(await response.arrayBuffer());
    const payload = JSON.parse(gunzipSync(compressed).toString("utf8"));
    const batchSizes = queryMock.mock.calls.slice(1).map(([query]) =>
      JSON.parse((query as { values: [string] }).values[0]).length,
    );

    expect(response.status).toBe(200);
    expect(payload).toHaveLength(batchSize + 1);
    expect(batchSizes).toEqual(expectedBatchSizes);
    expect(payload.every((item: { ticker: { market: string }; marketCap: unknown; daily: { candles: unknown[] } }) =>
      item.ticker.market === exchange && item.marketCap && item.daily.candles.length <= 20,
    )).toBe(true);
    expect(market).toBe(exchange === "KOSPI" ? "KR" : "US");
  });

  it("reuses a recently verified universe across response cache misses", async () => {
    const universe = [{ market: "NAS", code: "AAPL", name: "Example Common Stock" }];
    queryMock
      .mockResolvedValueOnce({ rows: universe })
      .mockResolvedValue({ rows: [makeBatch([makeRow("NAS", "AAPL", "USD")])] });

    const first = await getPublicDailyExport("US", "compact", { bypassResponseCache: true });
    expect(first.status).toBe(200);
    await first.arrayBuffer();
    expect(getRecentPublicDailyExportTimings("US")[0]?.universeCacheStatus).toBe("MISS");
    expect(queryMock).toHaveBeenCalledTimes(2);

    const second = await getPublicDailyExport("US", "compact", { bypassResponseCache: true });
    expect(second.status).toBe(200);
    const secondPayload = JSON.parse(gunzipSync(Buffer.from(await second.arrayBuffer())).toString("utf8"));
    expect(secondPayload[0].ticker.code).toBe("AAPL");
    expect(getRecentPublicDailyExportTimings("US")[0]?.universeCacheStatus).toBe("HIT");
    expect(queryMock).toHaveBeenCalledTimes(3); // the second request skips only the universe SELECT.
  });

  it("returns 503 when the read-only export query fails", async () => {
    queryMock.mockResolvedValue({ rows: null });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await getUsExport(fullRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, error: "DAILY_EXPORT_UNAVAILABLE" });
  });
});
