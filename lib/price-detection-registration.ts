import { createPriceRule, findEligiblePriceRuleExchanges, parsePriceRuleInput, type PriceRuleInput } from "@/lib/price-detection-rules";

function safeFailureClass(error: unknown) {
  const code = error && typeof error === "object" ? (error as { code?: unknown }).code : null;
  if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return `postgres_${code}`;
  if (typeof code === "string" && /^(ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENOTFOUND|EPIPE)$/.test(code)) return code.toLowerCase();
  return "database_error";
}

function logRegistrationFailure(event: string, error: unknown) {
  console.error(JSON.stringify({ event, errorClass: safeFailureClass(error) }));
}

export async function registerPriceRule(input: PriceRuleInput) {
  try {
    return { ok: true as const, rule: await createPriceRule(input) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "INSTRUMENT_NOT_ELIGIBLE") {
      const exchanges = await findEligiblePriceRuleExchanges(input).catch(error => {
        logRegistrationFailure("price_rule_exchange_lookup_failed", error);
        return [];
      });
      return { ok: false as const, error: message, suggestedExchanges: exchanges.filter(exchange => exchange !== input.exchange) };
    }
    if (message === "RULE_LIMIT_REACHED") return { ok: false as const, error: message };
    if ((error as { code?: string })?.code === "23505") return { ok: false as const, error: "DUPLICATE_RULE" };
    logRegistrationFailure("price_rule_create_failed", error);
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
