import { describe, expect, it } from "vitest";
import { selectPublicResearchTickers } from "./public-daytrade-dataset.mjs";

describe("public walk-forward universe selection", () => {
  it("uses fresh KRW market-cap snapshots and excludes the domestic floor", () => {
    const now = Date.parse("2026-12-04T00:00:00.000Z");
    const rows = [
      { ticker: { market: "KOSPI", code: "005930" }, marketCap: { currency: "KRW", value: 100_000_000_000, fetchedAt: "2026-12-03T00:00:00.000Z" } },
      { ticker: { market: "KOSDAQ", code: "000001" }, marketCap: { currency: "KRW", value: 30_000_000_000, fetchedAt: "2026-12-03T00:00:00.000Z" } },
      { ticker: { market: "KOSPI", code: "000002" }, marketCap: { currency: "USD", value: 100_000_000_000, fetchedAt: "2026-12-03T00:00:00.000Z" } },
      { ticker: { market: "KOSPI", code: "000003" }, marketCap: { currency: "KRW", value: 100_000_000_000, fetchedAt: "2026-11-25T00:00:00.000Z" } },
    ];
    expect(selectPublicResearchTickers("KR", rows, now)).toEqual([{ market: "KOSPI", code: "005930" }]);
  });

  it("deduplicates eligible tickers returned by the official common-stock export", () => {
    const rows = [
      { ticker: { market: "NAS", code: "AAPL" } },
      { ticker: { market: "NAS", code: "AAPL" } },
      { ticker: { market: "NYS", code: "BRK.B" } },
    ];
    expect(selectPublicResearchTickers("US", rows)).toEqual([
      { market: "NAS", code: "AAPL" },
      { market: "NYS", code: "BRK.B" },
    ]);
  });
});
