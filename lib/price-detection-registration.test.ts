import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ create: vi.fn(), createBatch: vi.fn(), eligible: vi.fn(), exchanges: vi.fn(), exchangesBatch: vi.fn() }));
vi.mock("@/lib/price-detection-rules", async importOriginal => ({
  ...await importOriginal<typeof import("./price-detection-rules")>(),
  createPriceRule: mocks.create, createPriceRulesBatch: mocks.createBatch, resolveEligiblePriceRules: mocks.eligible,
  findEligiblePriceRuleExchanges: mocks.exchanges, findEligiblePriceRuleExchangesBatch: mocks.exchangesBatch,
}));
import { registerPriceRules } from "./price-detection-registration";

const input = { market: "US", exchange: "NAS", code: "AAPL", ruleType: "PRICE_ABOVE", threshold: 100, enabled: true };
describe("price registration", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.eligible.mockResolvedValue(new Map([[0, { market: "NAS", code: "AAPL", name: "Apple" }]]));
    mocks.createBatch.mockResolvedValue(new Map([[0, { id: "1", code: "AAPL" }]]));
  });
  it("preserves partial results and reports verified exchange suggestions", async () => {
    mocks.eligible.mockResolvedValue(new Map([[0, { market: "NAS", code: "AAPL", name: "Apple" }]]));
    mocks.createBatch.mockResolvedValue(new Map([[0, { code: "AAPL" }]]));
    mocks.exchangesBatch.mockResolvedValue(new Map([["IBM", ["NYS"]]]));
    expect(await registerPriceRules([input, { ...input, code: "IBM" }, {}])).toEqual([
      { code: "AAPL", ok: true, rule: { code: "AAPL" } },
      { code: "IBM", ok: false, error: "INSTRUMENT_NOT_ELIGIBLE", suggestedExchanges: ["NYS"] },
      { code: "", ok: false, error: "INVALID_RULE" },
    ]);
  });
  it("does not expose database errors", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.createBatch.mockRejectedValue(Object.assign(new Error("database connection failed; secret=do-not-log"), { code: "08006" }));
    expect(await registerPriceRules([input])).toEqual([{ code: "AAPL", ok: false, error: "PRICE_RULE_CREATE_FAILED" }]);
    expect(logger).toHaveBeenCalledWith(JSON.stringify({ event: "price_rule_batch_create_failed", errorClass: "postgres_08006" }));
    expect(logger.mock.calls.flat().join(" ")).not.toContain("do-not-log");
    logger.mockRestore();
  });
});
