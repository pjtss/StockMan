import { describe, expect, it } from "vitest";
import { groupMultiTimeframeCandleRows } from "./multi-timeframe-candle-grouping";

describe("groupMultiTimeframeCandleRows", () => {
  it("preserves market, instrument, timeframe, row order, and one conversion per row", () => {
    const rows = [
      { market: "KOSPI", code: "000001", timeframe: "D", date: "20261214", value: 1 },
      { market: "KOSDAQ", code: "000001", timeframe: "D", date: "20261214", value: 2 },
      { market: "KOSPI", code: "000001", timeframe: "W", date: "20261211", value: 3 },
      { market: "KOSPI", code: "000001", timeframe: "D", date: "20261215", value: 4 },
      { market: "KOSPI", code: "000002", timeframe: "M", date: "20261130", value: 5 },
    ] as const;
    let conversions = 0;

    const groups = groupMultiTimeframeCandleRows(rows, (row) => {
      conversions += 1;
      return { date: row.date, value: row.value };
    });

    expect(conversions).toBe(rows.length);
    expect([...groups.keys()]).toEqual(["KOSPI", "KOSDAQ"]);
    expect([...groups.get("KOSPI")!.keys()]).toEqual(["000001", "000002"]);
    expect(groups.get("KOSPI")!.get("000001")).toEqual({
      D: [{ date: "20261214", value: 1 }, { date: "20261215", value: 4 }],
      W: [{ date: "20261211", value: 3 }],
      M: [],
    });
    expect(groups.get("KOSDAQ")!.get("000001")).toEqual({
      D: [{ date: "20261214", value: 2 }],
      W: [],
      M: [],
    });
  });
});
