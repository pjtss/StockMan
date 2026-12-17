import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ create: vi.fn(), exchanges: vi.fn() }));
vi.mock("@/lib/price-detection-rules", async importOriginal => ({
  ...await importOriginal<typeof import("./price-detection-rules")>(),
  createPriceRule: mocks.create, findEligiblePriceRuleExchanges: mocks.exchanges,
}));
import { registerPriceRules } from "./price-detection-registration";

const input = { market: "US", exchange: "NAS", code: "AAPL", ruleType: "PRICE_ABOVE", threshold: 100, enabled: true };
describe("price registration", () => {
  beforeEach(() => vi.resetAllMocks());
  it("preserves partial results and reports verified exchange suggestions", async () => {
    mocks.create.mockResolvedValueOnce({ code: "AAPL" }).mockRejectedValueOnce(new Error("INSTRUMENT_NOT_ELIGIBLE"));
    mocks.exchanges.mockResolvedValue(["NYS"]);
    expect(await registerPriceRules([input, { ...input, code: "IBM" }, {}])).toEqual([
      { code: "AAPL", ok: true, rule: { code: "AAPL" } },
      { code: "IBM", ok: false, error: "INSTRUMENT_NOT_ELIGIBLE", suggestedExchanges: ["NYS"] },
      { code: "", ok: false, error: "INVALID_RULE" },
    ]);
  });
  it("does not expose database errors", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.create.mockRejectedValue(Object.assign(new Error("database connection failed; secret=do-not-log"), { code: "08006" }));
    expect(await registerPriceRules([input])).toEqual([{ code: "AAPL", ok: false, error: "PRICE_RULE_CREATE_FAILED" }]);
    expect(logger).toHaveBeenCalledWith(JSON.stringify({ event: "price_rule_create_failed", errorClass: "postgres_08006" }));
    expect(logger.mock.calls.flat().join(" ")).not.toContain("do-not-log");
    logger.mockRestore();
  });
});
