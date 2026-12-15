import { createPriceRule, findEligiblePriceRuleExchanges, parsePriceRuleInput, type PriceRuleInput } from "@/lib/price-detection-rules";

export async function registerPriceRule(input: PriceRuleInput) {
  try {
    return { ok: true as const, rule: await createPriceRule(input) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "INSTRUMENT_NOT_ELIGIBLE") {
      const exchanges = await findEligiblePriceRuleExchanges(input).catch(() => []);
      return { ok: false as const, error: message, suggestedExchanges: exchanges.filter(exchange => exchange !== input.exchange) };
    }
    if (message === "RULE_LIMIT_REACHED") return { ok: false as const, error: message };
    if ((error as { code?: string })?.code === "23505") return { ok: false as const, error: "DUPLICATE_RULE" };
    return { ok: false as const, error: "PRICE_RULE_CREATE_FAILED" };
  }
}

export async function registerPriceRules(items: unknown[]) {
  const results = [];
  // Bound database pressure and preserve input order.
  for (const item of items) {
    const input = parsePriceRuleInput(item);
    results.push(input
      ? { code: input.code, ...await registerPriceRule(input) }
      : { code: "", ok: false as const, error: "INVALID_RULE" });
  }
  return results;
}
