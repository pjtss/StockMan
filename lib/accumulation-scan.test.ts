import { describe, expect, it, vi } from "vitest";
import { accumulationAsOf as asOf, accumulationCandles, accumulationInstrument as instrument } from "./accumulation-test-fixtures";
import { evaluateAccumulationScan as scan, normalizeAccumulationOptions } from "./accumulation-scan";
import { cacheDateCutoff, createClosedCandleCheck } from "./accumulation-session";
import { validTradingDate } from "./accumulation-screener-core";
import { parseCompactCalendarDate } from "./calendar-date-quality.mjs";

it("preserves calendar validation across repeated and diverse date inputs", () => {
  const dates = ["20240229", "20230229", "00000101", "00010101", "20260704", "20261301", "abcdefgh", ""];
  for (let i = 0; i < 5000; i++) {
    dates.push(String(1000 + i).padStart(4, "0") + "0101");
  }
  for (const date of [...dates, ...dates.slice(0, 8)]) {
    const parsed = parseCompactCalendarDate(date);
    const expected = parsed !== null && ![0, 6].includes(parsed.getUTCDay());
    expect(validTradingDate(date)).toBe(expected);
    expect(validTradingDate(date)).toBe(expected);
  }
});

describe("shared market scan and freshness", () => {
  it("returns identical reports and provenance for packed millisecond timestamps", () => {
    const raw = instrument();
    const packed = { ...raw, candles: raw.candles.map(c => ({
      ...c, updatedAt: Date.parse(String(c.updatedAt)),
      tradingAt: c.tradingAt === null ? null : Date.parse(String(c.tradingAt)),
    })) };
    expect(scan("US", [packed], { asOf })).toEqual(scan("US", [raw], { asOf }));
  });
  it.each([null, NaN, Infinity, 30000000000, 29999999999])("enforces the strict KR cap floor for %s", cap => {
    const row = instrument("005930", "KOSPI"); row.marketCap = cap;
    expect(scan("KR", [row], { asOf }).summary.exclusions.MARKET_CAP_TOO_SMALL_OR_UNKNOWN).toBe(1);
  });
  it("produces identical KR/US features, score, reasons and candle provenance", () => {
    const kr = scan("KR", [instrument("005930", "KOSPI")], { asOf }).results[0];
    const us = scan("US", [instrument()], { asOf }).results[0];
    expect(kr.metrics).toEqual(us.metrics); expect(kr.scoreBreakdown).toEqual(us.scoreBreakdown);
    expect(kr.timeframeMeta).toEqual(us.timeframeMeta);
    expect(kr.timeframeMeta.daily.usedCandles).toHaveLength(65);
    expect(kr.currency).toBe("KRW"); expect(us.currency).toBe("USD");
  });
  it("does not invent US turnover ratios when capitalization is unknown", () => {
    const row = instrument(); row.marketCap = null;
    expect(scan("US", [row], { asOf }).results[0].turnoverRatio).toBeNull();
  });
  it("separates stale symbols from latest-date candidates and reports empty history", () => {
    const stale = instrument("OLD"); stale.candles.pop();
    const empty = instrument("NONE"); empty.candles = [];
    const report = scan("US", [instrument(), stale, empty], { asOf });
    expect(report.summary).toMatchObject({ eligible: 3, matched: 1, excluded: 2, exclusions: { STALE_SYMBOL_DATE: 1, NO_HISTORY: 1 } });
  });
  it("reports later placeholders without pretending they are completed bars", () => {
    const row = instrument(), last = row.candles.at(-1)!;
    row.candles.push({ ...last, date: "20260904", volume: 0, updatedAt: "2026-09-04T07:00:00Z" });
    const report = scan("US", [row], { asOf });
    expect(report.results[0].candleDate).toBe(last.date);
    expect(report.cache.storedDateByMarket.NAS).toBe("20260904");
    expect(report.warnings.some(x => x.includes("미완성"))).toBe(true);
  });
    it("uses only the newest policy window when the input contains extra completed history", () => {
      const row = instrument();
      row.candles = accumulationCandles(130).map(c => ({ ...c, updatedAt: "2026-12-31T22:00:00Z" }));
      const report = scan("US", [row], { asOf: new Date("2027-01-01T00:00:00Z") });
      expect(report.results[0].timeframeMeta.daily.usedCandles).toHaveLength(120);
      expect(report.results[0].timeframeMeta.daily.usedCandles[0].date).toBe(row.candles[10].date);
    });
  it("does not skip an invalid, zero-volume or intraday latest candle to manufacture a match", () => {
    for (const [reason, mutate] of [
      ["INVALID_CANDLES", (x: ReturnType<typeof instrument>) => { x.candles.at(-1)!.low = NaN; }],
      ["ZERO_LATEST_VOLUME", (x: ReturnType<typeof instrument>) => { x.candles.at(-1)!.volume = 0; }],
      ["INCOMPLETE_CANDLES", (x: ReturnType<typeof instrument>) => { x.candles.at(-1)!.updatedAt = "2026-08-28T15:00:00Z"; }],
    ] as const) {
      const row = instrument("BAD"); mutate(row);
      const report = scan("US", [instrument(), row], { asOf });
      expect(report.summary.exclusions[reason]).toBe(1);
    }
  });
  it("checks incomplete historical bars as well as the latest bar", () => {
    const row = instrument(); row.candles[0].updatedAt = "2026-06-01T15:00:00Z";
    expect(scan("US", [row], { asOf }).summary.exclusions.INCOMPLETE_CANDLES).toBe(1);
  });
    it("prioritizes invalid candle data when the history also contains an incomplete candle", () => {
      const row = instrument();
      row.candles[0].updatedAt = "2026-06-01T15:00:00Z";
      row.candles[1].low = Number.NaN;
      const report = scan("US", [row], { asOf });
      expect(report.summary.exclusions).toMatchObject({ INVALID_CANDLES: 1 });
      expect(report.summary.exclusions.INCOMPLETE_CANDLES).toBeUndefined();
    });
  it("exposes exact counts before truncation, deterministic tie order and minimum score", () => {
    const report = scan("US", [instrument("BBB"), instrument("AAA")], { asOf, limit: 1 });
    expect(report.summary).toMatchObject({ matched: 2, returned: 1, truncated: true });
    expect(report.tickers).toBe("AAA");
    const high = scan("US", [instrument()], { asOf, minScore: 100 });
    expect(high.count).toBe(0); expect(high.summary.exclusions.BELOW_MIN_SCORE).toBe(1);
    expect(scan("US", [], { asOf }).cache.latestDateByMarket).toEqual({});
  });
  it("normalizes non-finite direct-call options", () => {
    expect(normalizeAccumulationOptions({ limit: NaN, minRvol: Infinity, minScore: NaN })).toMatchObject({ limit: 100, minRvol: 2, minScore: 0 });
  });
});

describe("closed candle checks", () => {
  it.each([
    ["US", "20260701", "2026-07-01T19:59:59.999Z"],
    ["US", "20260701", "2026-07-01T20:00:00.000Z"],
    ["US", "20260105", "2026-01-05T21:00:00.000Z"],
    ["KR", "20260701", "2026-07-01T06:30:00.000Z"],
    ["US", "19991231", "2000-01-01T00:00:00.000Z"],
  ] as const)("matches ISO close checks for packed timestamps in %s", (region, date, iso) => {
    const check = createClosedCandleCheck(region, asOf);
    expect(check(date, Date.parse(iso))).toBe(check(date, iso));
  });
  it("reuses parsed timestamps, including invalid values, without caching the as-of decision", () => {
    const asOf = new Date("2026-07-01T19:59:00Z");
    const closed = createClosedCandleCheck("US", asOf);
    closed("20260701", "2026-07-01T19:59:00Z");
    const parse = vi.spyOn(Date, "parse");
    try {
      const updatedAt = "2026-07-01T20:00:00Z";
      expect(closed("20260701", updatedAt)).toBe(false);
      asOf.setTime(Date.parse("2026-07-01T20:00:00Z"));
      expect(closed("20260701", updatedAt)).toBe(true);
      expect(closed("20260701", "invalid")).toBe(false);
      expect(closed("20260701", "invalid")).toBe(false);
      expect(parse.mock.calls.filter(([value]) => value === updatedAt)).toHaveLength(2);
      expect(parse.mock.calls.filter(([value]) => value === "invalid")).toHaveLength(1);
    } finally { parse.mockRestore(); }
  });
  it.each([
    ["US", "20260701", "2026-07-01T19:59:00Z", false],
    ["US", "20260701", "2026-07-01T20:00:00Z", true],
    ["US", "20260105", "2026-01-05T20:59:00Z", false],
    ["US", "20260105", "2026-01-05T21:00:00Z", true],
    ["KR", "20260701", "2026-07-01T06:29:00Z", false],
    ["KR", "20260701", "2026-07-01T06:30:00Z", true],
  ] as const)("%s %s %s => %s", (region, date, fetched, expected) => {
    expect(createClosedCandleCheck(region, asOf)(date, fetched)).toBe(expected);
  });
  it.each(["KR", "US"] as const)("matches local-clock close checks across seasonal changes for %s", region => {
    const formatter = new Intl.DateTimeFormat("sv-SE", { timeZone: region === "KR" ? "Asia/Seoul" : "America/New_York",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const check = createClosedCandleCheck(region, new Date("2101-01-01T00:00:00Z"));
    for (let day = Date.parse("2020-01-01T00:00:00Z"); day < Date.parse("2031-01-01T00:00:00Z"); day += 86400000) {
      const date = new Date(day).toISOString().slice(0, 10).replaceAll("-", "");
      if (!validTradingDate(date)) continue;
      const offsets = region === "KR" ? [389, 390, 391, 1440] : [1199, 1200, 1259, 1260, 1440];
      for (const minutes of offsets) {
        const fetched = new Date(day + minutes * 60000).toISOString();
        const clock = formatter.format(new Date(fetched)).replace(/[- :]/g, "");
        expect(check(date, fetched)).toBe(clock >= date + (region === "KR" ? "1530" : "1600"));
      }
    }
  }, 30000);
  it("rejects future timestamps, invalid dates and weekends", () => {
    const closed = createClosedCandleCheck("US", asOf);
    expect(closed("20260904", "2026-09-07T00:00:00Z")).toBe(false);
    expect(closed("20260905", "2026-09-05T23:00:00Z")).toBe(false);
    expect(closed("bad", "invalid")).toBe(false);
  });
  it("cuts off ongoing sessions without using a fixed UTC offset", () => {
    expect(cacheDateCutoff("US", new Date("2026-07-01T19:59:00Z"))).toBe("20260630");
    expect(cacheDateCutoff("US", new Date("2026-01-05T21:00:00Z"))).toBe("20260105");
    expect(cacheDateCutoff("KR", new Date("2026-07-01T06:30:00Z"))).toBe("20260701");
  });
});

it("keeps cached close checks sensitive to the as-of instant and invalid timestamps", () => {
  const cutoff = new Date("2026-07-01T19:59:00Z");
  const closed = createClosedCandleCheck("US", cutoff);
  const fetched = "2026-07-01T20:00:00Z";
  expect(closed("20260701", fetched)).toBe(false);
  cutoff.setTime(Date.parse(fetched));
  expect(closed("20260701", fetched)).toBe(true);
  expect(closed("20260701", "invalid")).toBe(false);
  expect(closed("20260230", fetched)).toBe(false);
  expect(closed("20260701", "2026-07-01T19:59:00Z")).toBe(false);
});

it("ignores invalid dates when tracking the newest stored candle", () => {
  const row = instrument();
  row.candles.push({ ...row.candles[0], date: "99999999" });
  const report = scan("US", [row], { asOf });
  expect(report.cache.storedDateByMarket.NAS).toBe(row.candles.at(-2)!.date);
});
