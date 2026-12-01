import { describe, expect, it } from "vitest";
import { minifyPublicDailyExportBatch } from "./public-daily-export-json";

describe("minifyPublicDailyExportBatch", () => {
  it("removes JSON whitespace without changing ticker values or quoted text", () => {
    const rows = [
      {
        ticker: { market: "KOSDAQ", code: "005930", name: " 회사 이름 " },
        daily: { candles: [["20261127", 10, 12, 9, 11, 1_000, 11_000, "2026-11-27T07:00:00.000Z"]] },
        note: "a quote: \\\" and a tab\t stay inside the string",
      },
      { ticker: { market: "NASDAQ", code: "AAPL", name: "Apple Inc." }, daily: { candles: [] } },
    ];
    const input = rows.map((row) => JSON.stringify(row, null, 2)).join(", \n\t");
    const result = minifyPublicDailyExportBatch(input);
    const decoded = result.toString("utf8");

    expect(Buffer.isBuffer(result)).toBe(true);
    expect(decoded).toBe(rows.map((row) => JSON.stringify(row)).join(","));
    expect(JSON.parse(`[${decoded}]`)).toEqual(rows);
    expect(result.length).toBeLessThan(Buffer.byteLength(input));
  });

  it("leaves a whitespace-free batch unchanged", () => {
    const input = '{"ticker":{"code":"AAPL"}}, {"ticker":{"code":"MSFT"}}';
    expect(minifyPublicDailyExportBatch(input).toString("utf8")).toBe('{"ticker":{"code":"AAPL"}},{"ticker":{"code":"MSFT"}}');
  });
});
