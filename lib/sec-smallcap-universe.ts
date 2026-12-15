import { and, eq, inArray, lte, isNotNull, sql } from "drizzle-orm";
import { getDb } from "./db";
import { instrumentFundamentalSnapshots, usCommonStockUniverse } from "./schema";
import { loadSecCompanyTickerMaster, type SecTickerRow } from "./sec-company-ticker";
import type { SecTickerWatchTarget } from "./sec-ticker-watch";
import { commonStockEligibilitySql } from "./instrument-eligibility";

export const SEC_SMALLCAP_MAX_USD = 100_000_000;
const ALLOWED_MARKETS = ["NASDAQ", "NAS", "NYSE", "NYS", "AMEX", "AMS"] as const;

/**
 * Uses the project's latest USD fundamental snapshot as the market-cap source.
 * Missing or non-positive market cap is fail-closed and never enters the SEC set.
 */
export async function loadSecSmallcapTickerTargets(): Promise<SecTickerWatchTarget[]> {
  const rows = await getDb().select({ ticker: usCommonStockUniverse.code, name: usCommonStockUniverse.name, market: usCommonStockUniverse.market, marketCap: instrumentFundamentalSnapshots.marketCap })
    .from(usCommonStockUniverse)
    .innerJoin(instrumentFundamentalSnapshots, and(eq(instrumentFundamentalSnapshots.market, usCommonStockUniverse.market), eq(instrumentFundamentalSnapshots.code, usCommonStockUniverse.code)))
    .where(and(sql.raw(commonStockEligibilitySql("US", undefined, { requireDailyActive: false })), inArray(usCommonStockUniverse.market, [...ALLOWED_MARKETS]), eq(instrumentFundamentalSnapshots.currency, "USD"), isNotNull(instrumentFundamentalSnapshots.marketCap), lte(instrumentFundamentalSnapshots.marketCap, SEC_SMALLCAP_MAX_USD)));

  const targets: SecTickerWatchTarget[] = [];
  const eligibleRows = rows.filter(row => row.marketCap != null && row.marketCap > 0);
  if (!eligibleRows.length) return targets;
  // Index the official master once instead of scanning it for every ticker.
  const wanted = new Set(eligibleRows.map(row => row.ticker.trim().toUpperCase()));
  const byTicker = new Map<string, SecTickerRow[]>();
  for (const candidate of await loadSecCompanyTickerMaster()) {
    if (!wanted.has(candidate.ticker)) continue;
    const matches = byTicker.get(candidate.ticker) ?? [];
    matches.push(candidate);
    byTicker.set(candidate.ticker, matches);
  }
  for (const row of eligibleRows) {
    const candidates = byTicker.get(row.ticker.trim().toUpperCase()) ?? [];
    for (const candidate of candidates) {
      if (["NASDAQ", "NYS", "NYSE", "AMS", "AMEX"].includes(candidate.exchange.toUpperCase())) {
        targets.push({ ...candidate, requestedTicker: row.ticker.toUpperCase() });
      }
    }
  }
  return targets;
}
