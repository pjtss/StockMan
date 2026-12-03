export function commonStockEligibilitySql(
  market: "KR" | "US",
  alias?: string,
  options?: { requireDailyActive?: boolean },
): string;

export function commonStockProductFilter(market: "KR" | "US", alias?: string): string;
