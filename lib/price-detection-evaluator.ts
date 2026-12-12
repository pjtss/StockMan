import type { PriceRule, PriceRuleType } from "@/lib/price-detection-rules";

export type PriceRuleQuote = { price: number; changeRate: number | null };
export type PriceRuleState = { lastValue: number | null; isMatched: boolean };
export type PriceRuleEvaluation = { value: number | null; isMatched: boolean; shouldNotify: boolean };

export function evaluatePriceRule(rule: Pick<PriceRule, "ruleType" | "threshold">, quote: PriceRuleQuote, previous: PriceRuleState | null): PriceRuleEvaluation {
  const isPercent = rule.ruleType === "CHANGE_RATE_ABOVE" || rule.ruleType === "CHANGE_RATE_BELOW";
  const value = isPercent ? quote.changeRate : quote.price;
  if (value === null || !Number.isFinite(value)) return { value: null, isMatched: previous?.isMatched ?? false, shouldNotify: false };

  const isMatched = conditionMatches(rule.ruleType, value, rule.threshold);
  const shouldNotify = rule.ruleType === "CROSS_ABOVE"
    ? previous?.lastValue !== null && previous?.lastValue !== undefined && previous.lastValue <= rule.threshold && value > rule.threshold
    : rule.ruleType === "CROSS_BELOW"
      ? previous?.lastValue !== null && previous?.lastValue !== undefined && previous.lastValue >= rule.threshold && value < rule.threshold
      : isMatched && !(previous?.isMatched ?? false);
  return { value, isMatched, shouldNotify };
}

function conditionMatches(ruleType: PriceRuleType, value: number, threshold: number) {
  switch (ruleType) {
    case "PRICE_ABOVE":
    case "CHANGE_RATE_ABOVE": return value >= threshold;
    case "PRICE_BELOW":
    case "CHANGE_RATE_BELOW": return value <= threshold;
    case "CROSS_ABOVE": return value > threshold;
    case "CROSS_BELOW": return value < threshold;
  }
}
