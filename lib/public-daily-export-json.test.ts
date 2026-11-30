import { describe, expect, it } from "vitest";
import { expandPublicDailyExportPackedBatch, minifyPublicDailyExportBatch } from "./public-daily-export-json";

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

describe("expandPublicDailyExportPackedBatch", () => {
  it("expands nested and escaped tuple JSON while compacting it in one byte pass", () => {
    const packedRows = [
      ["KOSDAQ", "0001A0", "에너지, \"성장\" \\ 회사", 161700000000, "KRW", "2026-11-30T17:10:49.465Z", "2026-11-30T17:10:49.465Z", [["20261103", 6920, 7000, 6640, 6660, 25368, 171371880, "2026-11-30T11:53:11.728Z"]], "20261130", "2026-11-30T11:53:11.728Z", 1],
      ["NASDAQ", "AAPL", "Apple, Inc.", null, "USD", null, null, [], null, null, 0],
    ];
    const expected = [
      {
        ticker: { market: "KOSDAQ", code: "0001A0", name: "에너지, \"성장\" \\ 회사" },
        marketCap: { value: 161700000000, currency: "KRW", observedAt: "2026-11-30T17:10:49.465Z", fetchedAt: "2026-11-30T17:10:49.465Z" },
        daily: { candles: [["20261103", 6920, 7000, 6640, 6660, 25368, 171371880, "2026-11-30T11:53:11.728Z"]], metadata: { latestCandleDate: "20261130", dataUpdatedAt: "2026-11-30T11:53:11.728Z", returnedCount: 1 } },
      },
      {
        ticker: { market: "NASDAQ", code: "AAPL", name: "Apple, Inc." },
        marketCap: { value: null, currency: "USD", observedAt: null, fetchedAt: null },
        daily: { candles: [], metadata: { latestCandleDate: null, dataUpdatedAt: null, returnedCount: 0 } },
      },
    ];
    const input = packedRows.map((row) => JSON.stringify(row, null, 2)).join(",\n");

    const output = expandPublicDailyExportPackedBatch(input, expected.length);

    expect(Buffer.isBuffer(output)).toBe(true);
    expect(output.toString("utf8")).toBe(expected.map((row) => JSON.stringify(row)).join(","));
    expect(JSON.parse(`[${output.toString("utf8")}]`)).toEqual(expected);
  });

  it("rejects invalid row counts, malformed tuples, and row-count mismatches", () => {
    expect(() => expandPublicDailyExportPackedBatch("", 1)).toThrow("EMPTY_PUBLIC_DAILY_EXPORT_BATCH");
    expect(() => expandPublicDailyExportPackedBatch("[\"NASDAQ\"]", 1)).toThrow("INVALID_PUBLIC_DAILY_EXPORT_PACKED_FIELD_COUNT");
    expect(() => expandPublicDailyExportPackedBatch("[null,\"AAPL\"]", 1)).toThrow("INVALID_PUBLIC_DAILY_EXPORT_PACKED_FIELD_COUNT");
    expect(() => expandPublicDailyExportPackedBatch('["NAS","AAPL","Apple",null,"USD",null,null,[],null,null,0]', 2)).toThrow("PUBLIC_DAILY_EXPORT_PACKED_ROW_COUNT_MISMATCH");
    expect(() => expandPublicDailyExportPackedBatch("[]", 0)).toThrow("INVALID_PUBLIC_DAILY_EXPORT_PACKED_ROW_COUNT");
  });
});
