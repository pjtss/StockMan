/** Shared product eligibility SQL for standalone Node utilities. */
export function commonStockEligibilitySql(market, alias = "u", { requireDailyActive = true } = {}) {
  const column = (name) => `${alias}.${name}`;
  const active = requireDailyActive ? ` AND ${column("daily_active")} = true` : "";
  if (market === "KR") return `${column("enabled")} = true${active} AND ${column("instrument_type")} = 'COMMON_STOCK' AND COALESCE(${column("is_etp")}, false) = false AND COALESCE(${column("is_warrant")}, false) = false AND COALESCE(${column("is_preferred")}, false) = false AND COALESCE(${column("is_suspended")}, false) = false AND COALESCE(${column("trading_halt_code")}, '') NOT IN ('Y','1') AND COALESCE(${column("liquidation_code")}, '') NOT IN ('Y','1') AND COALESCE(${column("managed_issue_code")}, '') NOT IN ('Y','1')`;
  if (market === "US") return `${column("enabled")} = true${active} AND ${column("instrument_type")} = 'COMMON_STOCK' AND COALESCE(${column("is_etf")}, false) = false AND COALESCE(${column("is_warrant")}, false) = false AND COALESCE(${column("is_derivative")}, false) = false AND COALESCE(${column("is_dr")}, false) = false AND COALESCE(${column("is_leveraged")}, false) = false AND COALESCE(${column("is_inverse")}, false) = false`;
  throw new Error(`Unsupported market: ${market}`);
}

export function commonStockProductFilter(market, alias = "u") {
  const column = (name) => `${alias}.${name}`;
  if (market === "KR") return `COALESCE(${column("is_etp")}, false) = false AND COALESCE(${column("is_warrant")}, false) = false AND COALESCE(${column("is_preferred")}, false) = false AND COALESCE(${column("is_suspended")}, false) = false AND COALESCE(${column("trading_halt_code")}, '') NOT IN ('Y','1') AND COALESCE(${column("liquidation_code")}, '') NOT IN ('Y','1') AND COALESCE(${column("managed_issue_code")}, '') NOT IN ('Y','1')`;
  if (market === "US") return `COALESCE(${column("is_etf")}, false) = false AND COALESCE(${column("is_warrant")}, false) = false AND COALESCE(${column("is_derivative")}, false) = false AND COALESCE(${column("is_dr")}, false) = false AND COALESCE(${column("is_leveraged")}, false) = false AND COALESCE(${column("is_inverse")}, false) = false`;
  throw new Error(`Unsupported market: ${market}`);
}
