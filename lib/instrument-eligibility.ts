import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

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

export const eligibilityPolicy = {
  kr: "COMMON_STOCK + is_etp/is_warrant/is_preferred 및 거래정지·정리매매·관리종목·is_suspended 제외; 원본 행은 마스터에 보존",
  us: "COMMON_STOCK + 상품 유형 제외; 공식 거래정지 필드 미제공",
} as const;
