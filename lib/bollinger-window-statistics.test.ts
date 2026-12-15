import { expect, it } from "vitest";
import { bollingerWindowStatistics } from "./bollinger-window-statistics";

it("preserves window reduction results exactly", () => {
  const rows = Array.from({ length: 250 }, (_, i) => ({ close: 100 + Math.sin(i * 0.9) * 30 + i / 100 }));
  for (const period of [2, 5, 20, 60, 250]) {
    for (let end = period - 1; end < rows.length; end++) {
      const values = rows.slice(end - period + 1, end + 1).map(row => row.close);
      const middle = values.reduce((sum, value) => sum + value, 0) / period;
      const variance = values.reduce((sum, value) => sum + (value - middle) ** 2, 0) / period;
      expect(bollingerWindowStatistics(rows, end, period)).toEqual({ middle, variance });
    }
  }
});
