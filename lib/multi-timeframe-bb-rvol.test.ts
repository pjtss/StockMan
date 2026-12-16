import { describe, expect, it } from "vitest";
import { calculateLatestDailyRvol, type RelativeVolumeCandle } from "./multi-timeframe-bb-rvol";

function legacy(rows: RelativeVolumeCandle[]): number {
  if (rows.length < 21) return 0;
  const baseline = rows.slice(-21, -1);
  const averageVolume = baseline.reduce((sum, row) => sum + row.volume, 0) / baseline.length;
  return averageVolume > 0 ? (rows.at(-1)?.volume ?? 0) / averageVolume : 0;
}

describe("latest daily relative volume", () => {
  it("matches the existing prior-20-candle baseline across history lengths", () => {
    for (let length = 0; length <= 500; length++) {
      const rows = Array.from({ length }, (_, index) => ({ volume: 100 + Math.sin(index / 9) * 40 + index * 3 }));
      expect(calculateLatestDailyRvol(rows)).toBe(legacy(rows));
    }
  });

  it("preserves zero, negative, NaN, and infinite baseline behavior", () => {
    const values: number[][] = [
      Array.from({ length: 21 }, () => 0),
      [...Array.from({ length: 20 }, () => -1), 10],
      [...Array.from({ length: 20 }, () => 1), 10].map((value, index) => index === 7 ? Number.NaN : value),
      [...Array.from({ length: 20 }, () => 1), 10].map((value, index) => index === 8 ? Number.POSITIVE_INFINITY : value),
    ];
    for (const volumes of values) {
      const rows = volumes.map(volume => ({ volume }));
      expect(calculateLatestDailyRvol(rows)).toBe(legacy(rows));
    }
  });
});
