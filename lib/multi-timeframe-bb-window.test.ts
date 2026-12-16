import { describe, expect, it } from "vitest";
import { calculateMultiTimeframeBbWindow } from "./multi-timeframe-bb-window";

function legacy(rows: { close: number }[]) {
  if (rows.length < 20) return null;
  const window = rows.slice(-20).map(row => row.close);
  const middle = window.reduce((sum, value) => sum + value, 0) / 20;
  const deviation = Math.sqrt(window.reduce((sum, value) => sum + (value - middle) ** 2, 0) / 20);
  return { middle, lower: middle - 2 * deviation, upper: middle + 2 * deviation };
}

describe("multi-timeframe Bollinger window", () => {
  it("matches the original 20 close SMA and population deviation across window lengths", () => {
    for (let length = 0; length <= 500; length++) {
      const rows = Array.from({ length }, (_, index) => ({ close: 10 + Math.sin(index / 7) * 3 + index / 13 }));
      expect(calculateMultiTimeframeBbWindow(rows)).toEqual(legacy(rows));
      if (length >= 20) {
        expect(calculateMultiTimeframeBbWindow(rows, length - 1)).toEqual(legacy(rows.slice(0, -1)));
      }
    }
  });

  it("keeps non-finite handling and clamps the optional window boundary", () => {
    const rows = Array.from({ length: 20 }, (_, index) => ({ close: index === 5 ? Number.NaN : index + 1 }));
    expect(calculateMultiTimeframeBbWindow(rows)?.middle).toBeNaN();
    expect(calculateMultiTimeframeBbWindow(rows, 100)).toEqual(calculateMultiTimeframeBbWindow(rows));
    expect(calculateMultiTimeframeBbWindow(rows, -1)).toBeNull();
  });
});
