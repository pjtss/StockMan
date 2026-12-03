import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { krCommonStockUniverse } from "@/lib/schema";
import { isEligibleKrCommonStock } from "@/lib/instrument-eligibility";
import { syncDailyActivityStatus } from "@/lib/daily-activity-status";

export const KR_MARKETS = ["KOSPI", "KOSDAQ"] as const;
export type KrInstrumentScope = { market: string; code: string; name: string };
const STORED_SCOPE_CACHE_TTL_MS = 5 * 60_000;
let storedScopeCache: { expiresAt: number; value: Awaited<ReturnType<typeof loadStoredKrInstrumentScopesUncached>> } | null = null;
let storedScopeInflight: Promise<Awaited<ReturnType<typeof loadStoredKrInstrumentScopesUncached>>> | null = null;

/** KRX short codes are exactly six numeric digits. Never admit US/alpha tickers. */
function normalizeCode(code: unknown) {
  const value = String(code ?? "").trim().replace(/[-\s]/g, "");
  return /^\d{6}$/.test(value) ? value : "";
}
export function isExcludedKrOfficialName(name: string) {
  return /(?:스팩|SPAC|우선주|우(?:\(|$)|\d우B(?:\(|$)|전환|신주인수권|권리주)/i.test(String(name ?? ""));
}
export async function loadStoredKrInstrumentScopes() {
  if (storedScopeCache && storedScopeCache.expiresAt > Date.now()) return storedScopeCache.value;
  if (storedScopeInflight) return storedScopeInflight;
  storedScopeInflight = (async () => {
    await syncDailyActivityStatus("KR");
    return loadStoredKrInstrumentScopesUncached();
  })();
  try {
    const value = await storedScopeInflight;
    storedScopeCache = { value, expiresAt: Date.now() + STORED_SCOPE_CACHE_TTL_MS };
    return value;
  } finally {
    storedScopeInflight = null;
  }
}

async function loadStoredKrInstrumentScopesUncached() {
  const rows = await getDb().select({ market: krCommonStockUniverse.market, code: krCommonStockUniverse.code, name: krCommonStockUniverse.name, instrumentType: krCommonStockUniverse.instrumentType, isEtp: krCommonStockUniverse.isEtp, isWarrant: krCommonStockUniverse.isWarrant, isPreferred: krCommonStockUniverse.isPreferred, tradingHaltCode: krCommonStockUniverse.tradingHaltCode, liquidationCode: krCommonStockUniverse.liquidationCode, managedIssueCode: krCommonStockUniverse.managedIssueCode, isSuspended: krCommonStockUniverse.isSuspended }).from(krCommonStockUniverse).where(and(eq(krCommonStockUniverse.enabled, true), inArray(krCommonStockUniverse.market, [...KR_MARKETS]))).orderBy(asc(krCommonStockUniverse.market), asc(krCommonStockUniverse.code));
  // Eligibility is derived exclusively from the official KIS master fields
  // persisted on the universe row. Do not reinterpret the security type from
  // a display name: names are presentation data and are not authoritative.
  // Cache every official common-stock row. Market-cap, turnover, price,
  // volume and suspension state are detection policies, not cache membership.
  const eligible = rows.filter((row) => isEligibleKrCommonStock(row));
  const excludedByReason = {
    product: rows.filter((row) => row.instrumentType !== "COMMON_STOCK" || row.isEtp || row.isWarrant || row.isPreferred).length,
    suspended: rows.filter((row) => row.instrumentType === "COMMON_STOCK" && (["Y", "1"].includes(String(row.tradingHaltCode ?? "")) || ["Y", "1"].includes(String(row.liquidationCode ?? "")) || ["Y", "1"].includes(String(row.managedIssueCode ?? "")) || ["Y", "1"].includes(String(row.isSuspended ?? "")))).length,
  };
  return { scopes: eligible.map(({ instrumentType: _instrumentType, isEtp: _isEtp, isWarrant: _isWarrant, isPreferred: _isPreferred, tradingHaltCode: _tradingHaltCode, liquidationCode: _liquidationCode, managedIssueCode: _managedIssueCode, isSuspended: _isSuspended, ...row }) => row), universe: { ok: true, source: "DB_INTEGRATED_KR_INSTRUMENT_UNIVERSE", markets: [...KR_MARKETS], count: eligible.length, excludedInDb: rows.length - eligible.length, excludedByReason, criteria: { instrumentType: "COMMON_STOCK", excludedProducts: "isEtp/isWarrant/isPreferred", officialStatus: "tradingHaltCode/liquidationCode/managedIssueCode/isSuspended", managedIssueIncluded: false, numericFilters: "NONE" } } };
}
