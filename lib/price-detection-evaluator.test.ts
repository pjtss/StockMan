import { describe, expect, it } from "vitest";
import { evaluatePriceRule } from "@/lib/price-detection-evaluator";

describe("evaluatePriceRule", () => {
  it("alerts once on a level match and rearms after the value leaves the condition", () => {
    const rule = { ruleType: "PRICE_ABOVE" as const, threshold: 100 };
    expect(evaluatePriceRule(rule, { price: 101, changeRate: 1 }, null)).toMatchObject({ value: 101, isMatched: true, shouldNotify: true });
    expect(evaluatePriceRule(rule, { price: 102, changeRate: 1.5 }, { lastValue: 101, isMatched: true })).toMatchObject({ isMatched: true, shouldNotify: false });
    expect(evaluatePriceRule(rule, { price: 99, changeRate: 0 }, { lastValue: 102, isMatched: true })).toMatchObject({ isMatched: false, shouldNotify: false });
    expect(evaluatePriceRule(rule, { price: 100, changeRate: 0.5 }, { lastValue: 99, isMatched: false })).toMatchObject({ isMatched: true, shouldNotify: true });
  });

  it("requires an observed prior value for a cross and does not repeat while beyond the threshold", () => {
    const rule = { ruleType: "CROSS_ABOVE" as const, threshold: 100 };
    expect(evaluatePriceRule(rule, { price: 101, changeRate: null }, null).shouldNotify).toBe(false);
    expect(evaluatePriceRule(rule, { price: 101, changeRate: null }, { lastValue: 99, isMatched: false }).shouldNotify).toBe(true);
    expect(evaluatePriceRule(rule, { price: 102, changeRate: null }, { lastValue: 101, isMatched: true }).shouldNotify).toBe(false);
    expect(evaluatePriceRule(rule, { price: 99, changeRate: null }, { lastValue: 102, isMatched: true }).isMatched).toBe(false);
  });

  it("does not evaluate a percent rule when the provider has no percentage", () => {
    expect(evaluatePriceRule({ ruleType: "CHANGE_RATE_ABOVE", threshold: 5 }, { price: 100, changeRate: null }, null))
      .toEqual({ value: null, isMatched: false, shouldNotify: false });
  });
});
