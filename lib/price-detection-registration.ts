import { createPriceRule, createPriceRulesBatch, findEligiblePriceRuleExchanges, findEligiblePriceRuleExchangesBatch, parsePriceRuleInput, resolveEligiblePriceRules, type PriceRuleInput } from "@/lib/price-detection-rules";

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
  const parsed = items.map(item => parsePriceRuleInput(item));
  const inputs = parsed.filter((input): input is PriceRuleInput => Boolean(input));
  let eligible: Map<number, { market: string; code: string; name: string }>;
  try {
    eligible = await resolveEligiblePriceRules(inputs);
  } catch (error) {
    logRegistrationFailure("price_rule_eligibility_batch_failed", error);
    return parsed.map(input => input ? { code: input.code, ok: false as const, error: "PRICE_RULE_CREATE_FAILED" } : { code: "", ok: false as const, error: "INVALID_RULE" });
  }
  let saved: Map<number, Awaited<ReturnType<typeof createPriceRulesBatch>> extends Map<number, infer V> ? V : never>;
  try {
    saved = await createPriceRulesBatch(parsed.flatMap(input => input ? [input] : []), eligible);
  } catch (error) {
    logRegistrationFailure("price_rule_batch_create_failed", error);
    const unmatched = inputs.filter((_, index) => !eligible.has(index) && inputs[index].market === "US");
    let suggestions = new Map<string, string[]>();
    try { suggestions = await findEligiblePriceRuleExchangesBatch(unmatched); }
    catch (lookupError) { logRegistrationFailure("price_rule_exchange_batch_lookup_failed", lookupError); }
    let validIndex = -1;
    return parsed.map(input => {
      if (!input) return { code: "", ok: false as const, error: "INVALID_RULE" };
      const index = ++validIndex;
      return eligible.has(index)
        ? { code: input.code, ok: false as const, error: "PRICE_RULE_CREATE_FAILED" }
        : { code: input.code, ok: false as const, error: "INSTRUMENT_NOT_ELIGIBLE", suggestedExchanges: (suggestions.get(input.code) ?? []).filter(exchange => exchange !== input.exchange) };
    });
  }
  const unmatchedUs = inputs.filter((input, index) => input.market === "US" && !eligible.has(index));
  let exchanges = new Map<string, string[]>();
  if (unmatchedUs.length) {
    try { exchanges = await findEligiblePriceRuleExchangesBatch(unmatchedUs); }
    catch (error) { logRegistrationFailure("price_rule_exchange_batch_lookup_failed", error); }
  }
  let validIndex = -1;
  return parsed.map(input => {
    if (!input) return { code: "", ok: false as const, error: "INVALID_RULE" };
    const index = ++validIndex;
    if (!eligible.has(index)) return { code: input.code, ok: false as const, error: "INSTRUMENT_NOT_ELIGIBLE", suggestedExchanges: (exchanges.get(input.code) ?? []).filter(exchange => exchange !== input.exchange) };
    const outcome = saved.get(index);
    if (outcome && typeof outcome === "object") return { code: input.code, ok: true as const, rule: outcome };
    return { code: input.code, ok: false as const, error: outcome ?? "PRICE_RULE_CREATE_FAILED" };
  });
}
