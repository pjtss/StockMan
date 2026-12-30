import { sql } from "drizzle-orm";
import { getDb, getPool } from "@/lib/db";

/** 공식 KIS 종목 마스터 기준 공통 거래 대상 판정 모듈. */
export function isEligibleKrCommonStock(row: { instrumentType?: unknown; isEtp?: unknown; isWarrant?: unknown; isPreferred?: unknown; tradingHaltCode?: unknown; liquidationCode?: unknown; managedIssueCode?: unknown; isSuspended?: unknown }) {
  const flag = (value: unknown) => value === true || ["Y", "1"].includes(String(value ?? ""));
  return row.instrumentType === "COMMON_STOCK" && !flag(row.isEtp) && !flag(row.isWarrant) && !flag(row.isPreferred) && !flag(row.isSuspended) && !flag(row.tradingHaltCode) && !flag(row.liquidationCode) && !flag(row.managedIssueCode);
}

export function isEligibleUsCommonStock(row: { instrumentType?: unknown; isEtf?: unknown; isWarrant?: unknown; isDerivative?: unknown; isDr?: unknown; isLeveraged?: unknown; isInverse?: unknown; enabled?: unknown }) {
  const flag = (value: unknown) => value === true;
  return row.instrumentType === "COMMON_STOCK" && row.enabled !== false && !flag(row.isEtf) && !flag(row.isWarrant) && !flag(row.isDerivative) && !flag(row.isDr) && !flag(row.isLeveraged) && !flag(row.isInverse);
}

export function commonStockEligibilitySql(market: "KR" | "US", alias?: string, options: { requireDailyActive?: boolean } = {}) {
  const column = (name: string) => alias ? `${alias}.${name}` : name;
  const active = options.requireDailyActive === false ? "" : ` AND ${column("daily_active")} = true`;
  if (market === "KR") return `${column("enabled")} = true${active} AND ${column("instrument_type")} = 'COMMON_STOCK' AND COALESCE(${column("is_etp")}, false) = false AND COALESCE(${column("is_warrant")}, false) = false AND COALESCE(${column("is_preferred")}, false) = false AND COALESCE(${column("is_suspended")}, false) = false AND COALESCE(${column("trading_halt_code")}, '') NOT IN ('Y','1') AND COALESCE(${column("liquidation_code")}, '') NOT IN ('Y','1') AND COALESCE(${column("managed_issue_code")}, '') NOT IN ('Y','1')`;
  return `${column("enabled")} = true${active} AND ${column("instrument_type")} = 'COMMON_STOCK' AND COALESCE(${column("is_etf")}, false) = false AND COALESCE(${column("is_warrant")}, false) = false AND COALESCE(${column("is_derivative")}, false) = false AND COALESCE(${column("is_dr")}, false) = false AND COALESCE(${column("is_leveraged")}, false) = false AND COALESCE(${column("is_inverse")}, false) = false`;
}

/** Reads the full official eligibility query. Missing classification schema fails closed. */
export async function queryEligibleUniverse(db: { execute: (query: any) => Promise<any> }, market: "KR" | "US") {
  const table = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
  const full = `SELECT market, code, name FROM ${table} WHERE ${commonStockEligibilitySql(market)}`;
  try {
    return { rows: (await db.execute(sql.raw(full))).rows as any[], compatibilityFallback: false };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Universe schema/query unavailable (${market}); full official eligibility query failed: ${detail}`);
  }
}

/** Filters provider candidates by the official active COMMON_STOCK master; query errors propagate for fail-closed callers. */
export async function filterActiveKrCommonStockRows<T>(rows: T[], codeOf: (row: T) => unknown = (row) => (row as any)?.code) {
  if (rows.length === 0) return [] as T[];
  const universe = await queryEligibleUniverse(getDb(), "KR");
  const eligible = new Set(universe.rows.map((row: { code: unknown }) => String(row.code).trim()));
  return rows.filter((row) => {
    const code = String(codeOf(row) ?? "").trim();
    return code !== "" && eligible.has(code);
  });
}

function normalizeUsExchange(value: unknown): string | null {
  const exchange = String(value ?? "").trim().toUpperCase();
  if (["NAS", "NASDAQ"].includes(exchange)) return "NAS";
  if (["NYS", "NYSE"].includes(exchange)) return "NYS";
  if (["AMS", "AMEX", "NYSE AMERICAN", "NYSEAMERICAN"].includes(exchange)) return "AMS";
  return null;
}

function normalizeUsSymbol(value: unknown): string {
  const symbol = String(value ?? "").trim().toUpperCase();
  return symbol.includes(":") ? symbol.slice(symbol.lastIndexOf(":") + 1) : symbol;
}

/** Filters user-facing US candidates against the active official common-stock universe; DB errors fail closed. */
export async function filterActiveUsCommonStockRows<T>(
  rows: T[],
  options: { codeOf?: (row: T) => unknown; marketOf?: (row: T) => unknown; market?: unknown; allowAnyMarketMatch?: boolean } = {},
) {
  if (rows.length === 0) return [] as T[];
  const codeOf = options.codeOf ?? ((row: T) => (row as any)?.code ?? (row as any)?.ticker ?? (row as any)?.symb ?? (row as any)?.rsym);
  const marketOf = options.marketOf ?? ((row: T) => (row as any)?.market ?? (row as any)?.exchange ?? (row as any)?.excd);
  const candidates = rows.map((row) => ({ row, code: normalizeUsSymbol(codeOf(row)), market: normalizeUsExchange(options.market ?? marketOf(row)) }));
  const codes = [...new Set(candidates.map(({ code }) => code).filter(Boolean))];
  if (codes.length === 0) return [] as T[];
  const markets = [...new Set(candidates.map(({ market }) => market).filter((market): market is string => market !== null))];
  const result = await getPool().query<{ market: string; code: string; realtime_symbol: string | null }>(
    `SELECT u.market, UPPER(u.code) AS code, UPPER(u.realtime_symbol) AS realtime_symbol
       FROM us_common_stock_universe u
      WHERE ${commonStockEligibilitySql("US", "u")}
        AND ($1::text[] IS NULL OR u.market = ANY($1::text[]))
        AND (UPPER(u.code) = ANY($2::text[]) OR UPPER(COALESCE(u.realtime_symbol, '')) = ANY($2::text[]))`,
    [markets.length ? markets : null, codes],
  );
  const activeMarketsByCode = new Map<string, Set<string>>();
  for (const instrument of result.rows) {
    const market = normalizeUsExchange(instrument.market);
    if (!market) continue;
    for (const code of [instrument.code, instrument.realtime_symbol]) {
      const symbol = normalizeUsSymbol(code);
      if (!symbol) continue;
      const found = activeMarketsByCode.get(symbol) ?? new Set<string>();
      found.add(market);
      activeMarketsByCode.set(symbol, found);
    }
  }
  return candidates.filter(({ code, market }) => {
    if (!code) return false;
    const activeMarkets = activeMarketsByCode.get(code);
    if (!activeMarkets) return false;
    return market ? activeMarkets.has(market) : options.allowAnyMarketMatch ? activeMarkets.size > 0 : activeMarkets.size === 1;
  }).map(({ row }) => row);
}

export const eligibilityPolicy = {
  kr: "COMMON_STOCK + is_etp/is_warrant/is_preferred 및 거래정지·정리매매·관리종목·is_suspended 제외; 원본 행은 마스터에 보존",
  us: "COMMON_STOCK + 상품 유형 제외; 공식 거래정지 필드 미제공",
} as const;
