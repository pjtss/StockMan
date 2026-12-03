import { describe, expect, it, vi } from "vitest";
import { nextKrMinuteCursor, parseKisUsSixtyMinuteRows } from "./daytrade-kis-60m";

describe("live KIS 60-minute candle parsing", () => {
  it("keeps completed US regular-session bars and drops premarket overlap and the forming hour", () => {
    const now = new Date("2026-12-02T20:15:00.000Z"); // 15:15 ET
    const updatedAt = "2026-12-02T20:15:00.000Z";
    const bars = parseKisUsSixtyMinuteRows([
      { xymd: "20261202", xhms: "100000", last: "99" },
      { xymd: "20261202", xhms: "100000", last: "100" },
      { xymd: "20261202", xhms: "110000", last: "101" },
      { xymd: "20261202", xhms: "150000", last: "105" },
    ], now, updatedAt);
    expect(bars.map((bar) => bar.time)).toEqual(["1000", "1100"]);
    expect(bars[0]).toMatchObject({ close: 100, observationCount: 1, updatedAt });
  });

  it("ignores malformed timestamps and non-positive prices", () => {
    expect(parseKisUsSixtyMinuteRows([{ xymd: "x", xhms: "100000", last: "1" }, { xymd: "20261202", xhms: "100000", last: "0" }])).toEqual([]);
  });

  it("pages the official KR historical minute endpoint toward earlier times", () => {
    expect(nextKrMinuteCursor("153000", ["123000", "090100", "100000"])).toBe("090100");
    expect(nextKrMinuteCursor("090100", ["090100", "085900"])).toBeNull();
    expect(nextKrMinuteCursor("100000", ["100000", "100100"])).toBeNull();
  });

});
