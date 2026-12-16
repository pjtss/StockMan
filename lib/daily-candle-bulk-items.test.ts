import { describe, expect, it } from "vitest";
import { buildDailyCandleBulkItems, type DailyBulkItem } from "./daily-candle-bulk-items";

function fixture() {
  const entries: Array<[string, DailyBulkItem]> = [];
  for (const market of ["NAS", "NYS"]) for (const code of ["A", "B"]) {
    entries.push([market + code, { market, code, name: code, candles: [
      { date: "20261215", open: 10, high: 12, low: 9, close: 11, volume: 20, tradingValue: 220, fetchedAt: "2026-12-16T00:00:00.000Z" },
      { date: "20261214", open: 10, high: 12, low: 9, close: 11, volume: 20, tradingValue: 220, fetchedAt: "2026-12-17T00:00:00.000Z" },
    ] }]);
  }
  return new Map(entries);
}

describe("daily candle bulk items", () => {
  it("preserves requested order, exchanges, candle order and metadata", () => {
    const items = buildDailyCandleBulkItems(["B", "missing", "A"], fixture());
    expect(items.map(i => i.market + ":" + i.code)).toEqual(["NAS:B", "NYS:B", "NAS:A", "NYS:A"]);
    for (const item of items) {
      expect(item.candles.map(c => c.date)).toEqual(["20261214", "20261215"]);
      expect(item.metadata).toEqual({ latestCandleDate: "20261215", dataUpdatedAt: "2026-12-17T00:00:00.000Z", returnedCount: 2 });
    }
  });
  it("preserves repeated requested codes and handles empty input", () => {
    expect(buildDailyCandleBulkItems([], fixture())).toEqual([]);
    const grouped = fixture();
    const originalCandles = grouped.get("NASA")?.candles.map(c => c.date);
    const items = buildDailyCandleBulkItems(["A", "A"], grouped);
    expect(items.map(i => i.market)).toEqual(["NAS", "NYS", "NAS", "NYS"]);
    expect(items.map(i => i.candles.map(c => c.date))).toEqual(Array.from({ length: 4 }, () => ["20261214", "20261215"]));
    expect(grouped.get("NASA")?.candles.map(c => c.date)).toEqual(originalCandles);
  });
});
