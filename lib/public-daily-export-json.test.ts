import { describe, expect, it } from "vitest";
import { convertCompactV3BatchToCompactV4, minifyPublicDailyExportBatch } from "./public-daily-export-json";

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

describe("convertCompactV3BatchToCompactV4", () => {
  it("transposes candle tuples into eight aligned columns and preserves ticker metadata", () => {
    const candles = [
      ["20261127", 10, 12, 9, 11, 1_000, 11_000, "2026-11-27T07:00:00.000Z"],
      ["20261126", 11, 13, 10, 12, 2_000, 24_000, "2026-11-26T07:00:00.000Z"],
    ];
    const batch = {
      ticker: [["KOSPI", "005930", "한글 종목"]],
      marketCap: [[123_456, "KRW", "2026-11-27T00:00:00.000Z", "2026-11-27T00:01:00.000Z"]],
      daily: [[candles, "20261127", "2026-11-27T07:00:00.000Z", 2]],
    };

    const converted = JSON.parse(convertCompactV3BatchToCompactV4(JSON.stringify(batch)));

    expect(converted).toEqual({
      ticker: batch.ticker,
      marketCap: batch.marketCap,
      daily: [[[
        ["20261127", "20261126"],
        [10, 11],
        [12, 13],
        [9, 10],
        [11, 12],
        [1_000, 2_000],
        [11_000, 24_000],
        ["2026-11-27T07:00:00.000Z", "2026-11-26T07:00:00.000Z"],
      ], "20261127", "2026-11-27T07:00:00.000Z", 2]],
    });
  });

  it("preserves empty candle sets as eight empty columns", () => {
    const batch = { ticker: [["NASDAQ", "EMPTY", "Empty"]], marketCap: [[null, "USD", null, null]], daily: [[[], null, null, 0]] };
    const converted = JSON.parse(convertCompactV3BatchToCompactV4(JSON.stringify(batch)));
    expect(converted.daily[0]).toEqual([[[], [], [], [], [], [], [], []], null, null, 0]);
  });

  it("rejects misaligned ticker fields and invalid candle tuples", () => {
    expect(() => convertCompactV3BatchToCompactV4(JSON.stringify({ ticker: [], marketCap: [[]], daily: [] }))).toThrow("INVALID_PUBLIC_DAILY_EXPORT_BATCH");
    expect(() => convertCompactV3BatchToCompactV4(JSON.stringify({ ticker: [[]], marketCap: [[]], daily: [[[1, 2], null, null, 1]] }))).toThrow("INVALID_PUBLIC_DAILY_EXPORT_CANDLE_TUPLE");
  });
});
