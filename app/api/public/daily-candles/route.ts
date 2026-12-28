import { NextResponse } from "next/server";
import type { QueryResultRow } from "pg";
import { gzip } from "node:zlib";
import { getPool } from "@/lib/db";
import { latestDailyCandlesSql } from "@/lib/daily-candle-latest-sql";
import { isValidCompactCalendarDate } from "@/lib/calendar-date-quality.mjs";
import { US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL } from "@/lib/us-depositary-receipt-classification";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";
import { buildDailyCandleBulkItems } from "@/lib/daily-candle-bulk-items";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function dailyResponse(body: unknown, format: string, startedAt: number, poolWaitDurationMs: number, dbDurationMs: number) {
  let response: Response;
  if (format !== "gzip") response = NextResponse.json(body, { headers: { "cache-control": "no-store" } });
  else {
  const compressed = await new Promise<Buffer>((resolve, reject) => {
    gzip(Buffer.from(JSON.stringify(body), "utf8"), (error, data) => error ? reject(error) : resolve(data));
  });
  response = new Response(new Uint8Array(compressed), { headers: {
    "content-type": "application/gzip",
    "content-disposition": 'attachment; filename="daily-candles.json.gz"',
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  } });
  }
  response.headers.set("server-timing", `pool;dur=${poolWaitDurationMs.toFixed(2)}, db;dur=${dbDurationMs.toFixed(2)}, app;dur=${(performance.now() - startedAt).toFixed(2)}`);
  return response;
}

type DailyCandle = { date: string; open: number; high: number; low: number; close: number; volume: number; tradingValue: number };

function validDailyCandle(candle: DailyCandle) {
  const date = String(candle.date ?? "");
  return isValidCompactCalendarDate(date)
    && [candle.open, candle.high, candle.low, candle.close, candle.volume, candle.tradingValue].every(Number.isFinite)
    && Math.min(candle.open, candle.high, candle.low, candle.close) > 0
    && candle.volume >= 0
    && candle.high >= Math.max(candle.open, candle.low, candle.close)
    && candle.low <= Math.min(candle.open, candle.high, candle.close);
}

const MARKETS = new Set(["KR", "US", "KOSPI", "KOSDAQ", "NAS", "NYS", "AMS"]);
const TIMEFRAMES = new Set(["D", "W", "M"]);
const marketPredicate = "(($1 = 'KR' AND u.market IN ('KOSPI', 'KOSDAQ')) OR ($1 = 'US' AND u.market IN ('NAS', 'NYS', 'AMS')) OR u.market = $1)";

export async function GET(request: Request) {
  const startedAt = performance.now();
  let poolWaitDurationMs = 0;
  let dbDurationMs = 0;
  const params = new URL(request.url).searchParams;
  const market = (params.get("market") ?? "").trim().toUpperCase();
  const code = (params.get("code") ?? "").trim().toUpperCase();
  const codes = (params.get("codes") ?? "").split(",").map((value) => value.trim().toUpperCase()).filter(Boolean);
  const universe = params.get("universe") === "true";
  const offset = Number(params.get("offset") ?? "0");
  const pageSize = Number(params.get("pageSize") ?? "100");
  const timeframe = (params.get("timeframe") ?? "D").trim().toUpperCase();
  const format = (params.get("format") ?? "json").trim().toLowerCase();
  const parsedLimit = Number(params.get("limit") ?? "120");
  const limit = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 300) : 0;

  if (!['json', 'gzip'].includes(format) || !MARKETS.has(market) || (!universe && !code && !codes.length) || (universe && (code || codes.length || !Number.isInteger(offset) || offset < 0 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100)) || code.length > 32 || codes.length > 100 || codes.some((value) => value.length > 32) || !TIMEFRAMES.has(timeframe) || !limit) {
    return NextResponse.json({ ok: false, error: "INVALID_QUERY" }, { status: 400 });
  }

  const isKrMarket = market === "KR" || market === "KOSPI" || market === "KOSDAQ";
  const table = isKrMarket
    ? "kr_instrument_universe_candles"
    : "us_instrument_universe_candles";
  const universeTable = isKrMarket
    ? "kr_common_stock_universe"
    : "us_common_stock_universe";
  const stockEligibility = isKrMarket
    ? commonStockEligibilitySql("KR", "u", { requireDailyActive: false })
    : `${commonStockEligibilitySql("US", "u", { requireDailyActive: timeframe === "D" })} AND ${US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL}`;

  try {
    const timedQuery = async <T extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]) => {
      const poolStartedAt = performance.now();
      let client: import("pg").PoolClient;
      try { client = await getPool().connect(); }
      finally { poolWaitDurationMs += performance.now() - poolStartedAt; }
      const queryStartedAt = performance.now();
      try { return await client.query<T>(text, values); }
      finally {
        dbDurationMs += performance.now() - queryStartedAt;
        client.release();
      }
    };
    if (universe) {
      const result = await timedQuery(`SELECT u.market, u.code, u.name FROM ${universeTable} u WHERE ${marketPredicate} AND ${stockEligibility} ORDER BY u.market, u.code LIMIT $2 OFFSET $3`, [market, pageSize, offset]);
      const totalResult = await timedQuery(`SELECT COUNT(*)::int AS total FROM ${universeTable} u WHERE ${marketPredicate} AND ${stockEligibility}`, [market]);
      const total = Number(totalResult.rows[0]?.total ?? 0);
      const nextOffset = offset + result.rows.length < total ? offset + result.rows.length : null;
      return await dailyResponse({ ok: true, source: "OPERATING_OFFICIAL_UNIVERSE", market, items: result.rows.map((row) => ({ market: row.market, code: row.code, name: row.name })), page: { offset, pageSize, total, nextOffset } }, format, startedAt, poolWaitDurationMs, dbDurationMs);
    }
    if (codes.length > 0) {
      const queryCodes = [...new Set(codes)];
      const result = await timedQuery(`
        SELECT u.market, requested.code, u.name, cached.candle_date, cached.open, cached.high,
               cached.low, cached.close, cached.volume, cached.trading_value, cached.fetched_at
          FROM unnest($2::text[]) AS requested(code)
          JOIN ${universeTable} u ON u.code=requested.code AND ${marketPredicate} AND ${stockEligibility}
          CROSS JOIN LATERAL (${latestDailyCandlesSql(table, "requested.code")}) cached
         ORDER BY requested.code, cached.candle_date DESC`,
        [market, queryCodes, timeframe, limit],
      );
      const grouped = new Map<string, { market: string; code: string; name: string; candles: Array<{ date: string; open: number; high: number; low: number; close: number; volume: number; tradingValue: number; fetchedAt: string }> }>();
      for (const row of result.rows as Array<Record<string, unknown>>) {
        const itemCode = String(row.code);
        const itemMarket = String(row.market);
        const key = `${itemMarket}:${itemCode}`;
        let item = grouped.get(key);
        if (!item) {
          item = { market: itemMarket, code: itemCode, name: String(row.name ?? ""), candles: [] };
          grouped.set(key, item);
        }
        const candle = { date: String(row.candle_date), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume), tradingValue: Number(row.trading_value ?? Number(row.close) * Number(row.volume)) };
        if (validDailyCandle(candle) && row.fetched_at) item.candles.push({ ...candle, fetchedAt: new Date(row.fetched_at as string | Date).toISOString() });
      }
      return await dailyResponse({ ok: true, source: "OPERATING_DB_CACHE", market, timeframe, items: buildDailyCandleBulkItems(codes, grouped) }, format, startedAt, poolWaitDurationMs, dbDurationMs);
    }
    const result = await timedQuery<{
      market: string;
      name: string;
      candle_date: string;
      open: string | number | null;
      high: string | number | null;
      low: string | number | null;
      close: string | number | null;
      volume: string | number | null;
      trading_value: string | number | null;
      fetched_at: Date | string | null;
    }>(
      `SELECT u.market, u.name, latest.candle_date, latest.open, latest.high, latest.low, latest.close, latest.volume, latest.trading_value, latest.fetched_at
         FROM ${universeTable} u
         LEFT JOIN LATERAL (${latestDailyCandlesSql(table, "u.code")}) latest ON TRUE
        WHERE ${marketPredicate} AND u.code = $2 AND ${stockEligibility}
        ORDER BY u.market, latest.candle_date DESC`,
      [market, code, timeframe, limit],
    );

    const exchanges = [...new Set(result.rows.map((row) => row.market))].sort();
    if (exchanges.length > 1) {
      return NextResponse.json({ ok: false, error: "AMBIGUOUS_INSTRUMENT", market, code, timeframe, exchanges }, { status: 409, headers: { "cache-control": "no-store" } });
    }

    const candles: Array<DailyCandle & { fetchedAt: string | null }> = [];
    let fetchedAt: string | null = null;
    for (let index = result.rows.length - 1; index >= 0; index--) {
      const row = result.rows[index];
      const rowFetchedAt = row.fetched_at ? new Date(row.fetched_at).toISOString() : null;
      if (rowFetchedAt !== null && (fetchedAt === null || rowFetchedAt > fetchedAt)) fetchedAt = rowFetchedAt;
      const candle = {
        date: String(row.candle_date),
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: Number(row.volume),
        tradingValue: Number(row.trading_value ?? Number(row.close) * Number(row.volume)),
        fetchedAt: rowFetchedAt,
      };
      if (validDailyCandle(candle)) candles.push(candle);
    }

    return await dailyResponse({
      ok: true,
      source: "OPERATING_DB_CACHE",
      market,
      code,
      timeframe,
      instrument: { market: result.rows[0]?.market ?? null, code, name: result.rows[0]?.name ?? null },
      candles,
      metadata: {
        latestCandleDate: candles.at(-1)?.date ?? null,
        dataUpdatedAt: fetchedAt,
        returnedCount: candles.length,
      },
    }, format, startedAt, poolWaitDurationMs, dbDurationMs);
  } catch (error) {
    console.error("[API /public/daily-candles] Error:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ ok: false, error: "DAILY_CACHE_UNAVAILABLE" }, { status: 503 });
  }
}
