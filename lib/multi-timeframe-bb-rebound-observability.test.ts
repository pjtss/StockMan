import { describe, expect, it } from "vitest";
import { MULTI_TIMEFRAME_BB_SLOW_SCAN_THRESHOLD_MS, shouldLogMultiTimeframeBbSlowScan } from "./multi-timeframe-bb-rebound-observability";

describe("multi-timeframe rebound slow scan observability", () => {
  it("logs only finite scans at or above the threshold", () => {
    expect(shouldLogMultiTimeframeBbSlowScan(MULTI_TIMEFRAME_BB_SLOW_SCAN_THRESHOLD_MS - 1)).toBe(false);
    expect(shouldLogMultiTimeframeBbSlowScan(MULTI_TIMEFRAME_BB_SLOW_SCAN_THRESHOLD_MS)).toBe(true);
    expect(shouldLogMultiTimeframeBbSlowScan(Number.NaN)).toBe(false);
    expect(shouldLogMultiTimeframeBbSlowScan(Number.POSITIVE_INFINITY)).toBe(false);
  });
});
