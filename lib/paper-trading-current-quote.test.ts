import { describe, expect, it } from "vitest";
import { parsePaperCurrentQuote } from "./paper-trading-current-quote";

describe("paper trading live quote parser", () => {
  const receivedAt = new Date("2026-12-04T01:00:00.000Z");

  it("parses domestic current price and cumulative market activity without retaining raw payload", () => {
    expect(parsePaperCurrentQuote("KR", { rt_cd: "0", output: { stck_prpr: "195,500", acml_vol: "1,234", acml_tr_pbmn: "241,047,000" } }, receivedAt)).toEqual({
      price: 195500,
      volume: 1234,
      cumulativeTradingValue: 241047000,
      currency: "KRW",
      receivedAt: receivedAt.toISOString(),
      timestampBasis: "REQUEST_RECEIVED",
    });
  });

  it("parses US price fields and rejects unsuccessful or malformed responses", () => {
    expect(parsePaperCurrentQuote("US", { rt_cd: "0", output: { last: "350.95", tvol: "987", tamt: "346,888" } }, receivedAt)).toMatchObject({ price: 350.95, volume: 987, cumulativeTradingValue: 346888, currency: "USD" });
    expect(parsePaperCurrentQuote("US", { rt_cd: "1", output: { last: "350.95" } }, receivedAt)).toBeNull();
    expect(parsePaperCurrentQuote("KR", { rt_cd: "0", output: { stck_prpr: "0" } }, receivedAt)).toBeNull();
  });
});
