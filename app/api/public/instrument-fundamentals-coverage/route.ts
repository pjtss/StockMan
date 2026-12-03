import { NextResponse } from "next/server";

import { getPool } from "@/lib/db";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";

export const dynamic = "force-dynamic";

const MARKET_CONFIGS = {
  KR: {
    markets: ["KOSPI", "KOSDAQ"],
    universeTable: "kr_common_stock_universe",
    eligibility: commonStockEligibilitySql("KR", "u", { requireDailyActive: false }),
  },
  US: {
    markets: ["NAS", "NYS", "AMS"],
    universeTable: "us_common_stock_universe",
    eligibility: commonStockEligibilitySql("US", "u", { requireDailyActive: false }),
  },
} as const;

function parseFreshnessHours(value: string | null) {
  if (value === null || value === "") return 72;
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 720 ? parsed : null;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const market = (params.get("market") ?? "").trim().toUpperCase();
  const config = MARKET_CONFIGS[market as keyof typeof MARKET_CONFIGS];
  const freshnessHours = parseFreshnessHours(params.get("freshnessHours"));
  if (!config || freshnessHours === null) {
    return NextResponse.json({ ok: false, error: "INVALID_QUERY" }, { status: 400, headers: { "cache-control": "no-store" } });
  }

  try {
    const result = await getPool().query<{
      market: string;
      eligible_count: number | string;
      snapshot_count: number | string;
      missing_count: number | string;
      fresh_count: number | string;
      stale_count: number | string;
      invalid_market_cap_count: number | string;
      invalid_listed_shares_count: number | string;
      oldest_fetched_at: Date | string | null;
      latest_fetched_at: Date | string | null;
    }>(
      `SELECT u.market,
              COUNT(*)::integer AS eligible_count,
              COUNT(f.code)::integer AS snapshot_count,
              COUNT(*) FILTER (WHERE f.code IS NULL)::integer AS missing_count,
              COUNT(f.code) FILTER (WHERE f.fetched_at >= NOW() - make_interval(hours => $2::integer))::integer AS fresh_count,
              COUNT(f.code) FILTER (WHERE f.fetched_at < NOW() - make_interval(hours => $2::integer))::integer AS stale_count,
              COUNT(f.code) FILTER (WHERE f.market_cap IS NULL OR NOT (f.market_cap > 0 AND f.market_cap < 'Infinity'::double precision))::integer AS invalid_market_cap_count,
              COUNT(f.code) FILTER (WHERE f.listed_shares IS NULL OR NOT (f.listed_shares > 0 AND f.listed_shares < 'Infinity'::double precision))::integer AS invalid_listed_shares_count,
              MIN(f.fetched_at) AS oldest_fetched_at,
              MAX(f.fetched_at) AS latest_fetched_at
         FROM ${config.universeTable} u
         LEFT JOIN instrument_fundamental_snapshots f ON f.market = u.market AND f.code = u.code
        WHERE u.market = ANY($1::text[]) AND ${config.eligibility}
        GROUP BY u.market
        ORDER BY u.market`,
      [config.markets, freshnessHours],
    );
    if (result.rows.length === 0) {
      return NextResponse.json({ ok: false, error: "FUNDAMENTALS_COVERAGE_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
    }

    const byMarket = result.rows.map((row) => ({
      market: row.market,
      eligibleCount: Number(row.eligible_count),
      snapshotCount: Number(row.snapshot_count),
      missingCount: Number(row.missing_count),
      freshCount: Number(row.fresh_count),
      staleCount: Number(row.stale_count),
      invalidMarketCapCount: Number(row.invalid_market_cap_count),
      invalidListedSharesCount: Number(row.invalid_listed_shares_count),
      oldestFetchedAt: row.oldest_fetched_at ? new Date(row.oldest_fetched_at).toISOString() : null,
      latestFetchedAt: row.latest_fetched_at ? new Date(row.latest_fetched_at).toISOString() : null,
    }));

    return NextResponse.json({
      ok: true,
      source: "OPERATING_OFFICIAL_COMMON_STOCK_UNIVERSE",
      market,
      freshnessHours,
      checkedAt: new Date().toISOString(),
      total: byMarket.reduce((sum, row) => ({
        eligibleCount: sum.eligibleCount + row.eligibleCount,
        snapshotCount: sum.snapshotCount + row.snapshotCount,
        missingCount: sum.missingCount + row.missingCount,
        freshCount: sum.freshCount + row.freshCount,
        staleCount: sum.staleCount + row.staleCount,
        invalidMarketCapCount: sum.invalidMarketCapCount + row.invalidMarketCapCount,
        invalidListedSharesCount: sum.invalidListedSharesCount + row.invalidListedSharesCount,
      }), {
        eligibleCount: 0,
        snapshotCount: 0,
        missingCount: 0,
        freshCount: 0,
        staleCount: 0,
        invalidMarketCapCount: 0,
        invalidListedSharesCount: 0,
      }),
      byMarket,
    }, { headers: { "cache-control": "no-store" } });
  } catch {
    console.error("[API /api/public/instrument-fundamentals-coverage] Aggregate query failed");
    return NextResponse.json({ ok: false, error: "FUNDAMENTALS_COVERAGE_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
