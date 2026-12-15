import { describe, expect, it } from "vitest";
import { accumulationAsOf, accumulationInstrument } from "./accumulation-test-fixtures";
import { evaluateAccumulationScan } from "./accumulation-scan";
import { markRevisionHistory } from "./accumulation-history-ownership";

describe("revision history validation summaries", () => {
  it("matches uncached evaluation across regions and as-of boundaries", () => {
    const owned = accumulationInstrument();
    const fresh = () => structuredClone(owned);
    const baseline = fresh();
    markRevisionHistory(owned.candles);
    for (const region of ["US", "KR"] as const) {
      for (const asOf of [accumulationAsOf, new Date("2026-09-04T00:00:00Z"), accumulationAsOf]) {
        expect(evaluateAccumulationScan(region, [owned], { asOf })).toEqual(
          evaluateAccumulationScan(region, [structuredClone(baseline)], { asOf }),
        );
      }
    }
  });
  it("rechecks future fetches when the as-of time advances", () => {
    const row = accumulationInstrument();
    row.candles.at(-1)!.updatedAt = "2026-09-07T00:00:00Z";
    const baseline = structuredClone(row);
    markRevisionHistory(row.candles);
    for (const asOf of [accumulationAsOf, new Date("2026-09-08T00:00:00Z"), accumulationAsOf]) {
      expect(evaluateAccumulationScan("US", [row], { asOf })).toEqual(
        evaluateAccumulationScan("US", [structuredClone(baseline)], { asOf }),
      );
    }
  });
  it("freezes published revisions so cached validation cannot become stale", () => {
    const row = accumulationInstrument();
    markRevisionHistory(row.candles);
    expect(Object.isFrozen(row.candles)).toBe(true);
    expect(Object.isFrozen(row.candles[0])).toBe(true);
    expect(() => { row.candles[0].volume = 0; }).toThrow();
    expect(() => row.candles.pop()).toThrow();
    expect(() => markRevisionHistory(row.candles)).not.toThrow();
  });
  it("does not cache caller-owned mutable histories", () => {
    const row = accumulationInstrument();
    evaluateAccumulationScan("US", [row], { asOf: accumulationAsOf });
    row.candles[0].volume = NaN;
    expect(evaluateAccumulationScan("US", [row], { asOf: accumulationAsOf }).summary.exclusions.INVALID_CANDLES).toBe(1);
  });
});
