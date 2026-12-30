import { getPool } from "@/lib/db";
import { isLikelySecCommonStock, type SecTickerRow } from "@/lib/sec-company-ticker";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";

export type EligibleSecCommonStock = SecTickerRow & { market: string; universeCode: string; universeName: string };

function canonicalSymbol(value: string) {
  return value.trim().toUpperCase().replace(/[/.]/g, "-");
}

/** Fail-closed check against the enabled KIS common-stock master; no name-only fallback is allowed. */
async function filterUsCommonStocks(rows: SecTickerRow[], requireDailyActive: boolean): Promise<EligibleSecCommonStock[]> {
  const rowsByCik = new Map<string, SecTickerRow[]>();
  for (const row of rows) {
    if (!row.cik) continue;
    const issuerRows = rowsByCik.get(row.cik) || [];
    issuerRows.push(row);
    rowsByCik.set(row.cik, issuerRows);
  }
  const candidates = rows.filter((row) => row.cik && row.ticker && isLikelySecCommonStock(row, rowsByCik.get(row.cik) || [row]));
  if (!candidates.length) return [];
  const tickerKeys = [...new Set(candidates.map((row) => canonicalSymbol(row.ticker)))];
  const eligibility = commonStockEligibilitySql("US", undefined, { requireDailyActive });
  const result = await getPool().query<{ market: string; code: string; name: string }>(
    `SELECT market, code, name
       FROM us_common_stock_universe
      WHERE ${eligibility}
        AND UPPER(REPLACE(REPLACE(code, '/', '-'), '.', '-')) = ANY($1::text[])`,
    [tickerKeys],
  );
  const eligibleKeys = new Set(result.rows.map((row) => canonicalSymbol(row.code)));
  return candidates.filter((row) => eligibleKeys.has(canonicalSymbol(row.ticker))).map((row) => {
    const universe = result.rows.find((candidate) => canonicalSymbol(candidate.code) === canonicalSymbol(row.ticker))!;
    return { ...row, market: universe.market, universeCode: universe.code, universeName: universe.name };
  });
}

/** SEC facts scans are limited to daily-active symbols. */
export function filterActiveSecCommonStocks(rows: SecTickerRow[]): Promise<EligibleSecCommonStock[]> {
  return filterUsCommonStocks(rows, true);
}

/** Manual issuer identity synchronization retains the enabled master independently of user-facing active ticker data. */
export function filterEnabledSecCommonStocks(rows: SecTickerRow[]): Promise<EligibleSecCommonStock[]> {
  return filterUsCommonStocks(rows, false);
}
