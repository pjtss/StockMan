import { NextResponse } from "next/server";
import { fetchKisUsTradeTrend } from "@/lib/kis-us-trade-trend";
import { getPool } from "@/lib/db";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";

export const dynamic = "force-dynamic";

const tickerPattern = /^[A-Z0-9][A-Z0-9./_-]{0,31}$/;

export async function GET(request: Request) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ ok: false, error: "NOT_FOUND" }, { status: 404 });
  }

  const params = new URL(request.url).searchParams;
  const code = (params.get("ticker") ?? params.get("code") ?? "").trim().toUpperCase();
  const dayValue = params.get("day") ?? "1";
  if (!tickerPattern.test(code)) {
    return NextResponse.json({ ok: false, error: "INVALID_TICKER", expected: "ticker=AAPL" }, { status: 400 });
  }
  if (dayValue !== "0" && dayValue !== "1") {
    return NextResponse.json({ ok: false, error: "INVALID_DAY", expected: "0|1" }, { status: 400 });
  }

  try {
    const eligibility = await getPool().query<{ market: string }>(
      `SELECT u.market FROM us_common_stock_universe u
        WHERE UPPER(u.code) = UPPER($1) AND ${commonStockEligibilitySql("US", "u")}
        ORDER BY CASE u.market WHEN 'NAS' THEN 1 WHEN 'NYS' THEN 2 WHEN 'AMS' THEN 3 ELSE 4 END`,
      [code],
    );
    const marketPriority = (["NAS", "NYS", "AMS"] as const).filter((market) => eligibility.rows.some((row) => row.market === market));
    if (marketPriority.length === 0) {
      return NextResponse.json({ ok: false, error: "US_COMMON_STOCK_NOT_FOUND", eligibility: "FAIL_CLOSED" }, { status: 422 });
    }
    const result = await fetchKisUsTradeTrend({
      code,
      day: dayValue,
      marketPriority,
    });
    if (!result) {
      return NextResponse.json({ ok: false, error: "KIS_TOKEN_UNAVAILABLE" }, { status: 503 });
    }

    return NextResponse.json({
      ok: result.ok,
      source: "KIS",
      code: result.code,
      exchange: result.market,
      day: result.day,
      fallbackOrder: marketPriority,
      rows: result.trades,
      diagnostics: result.diagnostics,
      collectedAt: new Date().toISOString(),
    }, { status: result.ok ? 200 : 502 });
  } catch (error) {
    console.error("[local KIS US trade trend] request failed:", error instanceof Error ? error.message.slice(0, 500) : "unknown error");
    return NextResponse.json({ ok: false, error: "KIS_US_TRADE_TREND_UNAVAILABLE" }, { status: 502 });
  }
}
