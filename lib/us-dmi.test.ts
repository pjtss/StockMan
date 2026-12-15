import { describe, expect, it } from "vitest";
import { calculateDmi, latestDmi, latestDmiPoints } from "./us-dmi";

describe("daily DMI", () => {
  it("returns directional values for a rising series", () => {
    const candles = Array.from({ length: 20 }, (_, i) => ({ date: `202607${String(i + 1).padStart(2, "0")}`, high: 10 + i, low: 8 + i, close: 9 + i }));
    const value = latestDmi(candles, 14);
    expect(value).not.toBeNull();
    expect(value!.plusDi).toBeGreaterThan(value!.minusDi);
    expect(value!.adx).toBeGreaterThanOrEqual(0);
  });
});

it("computes the exact last two DMI points from the full history", () => {
  for (const count of [0, 1, 2, 13, 14, 15, 35, 140]) {
    const rows = Array.from({ length: count }, (_, i) => ({
      date: String(i).padStart(5, "0"), close: 100 + Math.sin(i),
      high: i % 17 ? 105 + Math.sin(i) : 0, low: 95 + Math.sin(i),
    })).reverse();
    for (const period of [1, 5, 14, 30]) {
      expect(latestDmiPoints(rows, period)).toEqual(calculateDmi(rows, period).slice(-2));
    }
  }
  expect(() => latestDmiPoints([], 0)).toThrow();
});
