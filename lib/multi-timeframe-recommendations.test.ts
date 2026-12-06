import { beforeEach, describe, expect, it, vi } from "vitest";
import { CasingCache } from "drizzle-orm/casing";
import { PgDialect } from "drizzle-orm/pg-core";
import { calculateDayTradeFlowState, latestCompletedDailyDate, recommendMultiTimeframe } from "./multi-timeframe-recommendations";
import { validDailyCandleSql } from "./candle-sql-quality";

const mocks = vi.hoisted(() => ({ execute: vi.fn(), queryEligibleUniverse: vi.fn(), loadKrMarketCapSnapshots: vi.fn(), evaluateDayTradeSignal: vi.fn(), fetchKisSixtyMinuteCandles: vi.fn(), fetchKisSixtyMinuteCandlesBatch: vi.fn() }));
const pgDialect = new PgDialect();
const toPgQuery = (query: { toQuery: (config: Record<string, unknown>) => { sql: string } }) => query.toQuery({
  casing: new CasingCache(),
  escapeName: pgDialect.escapeName.bind(pgDialect),
  escapeParam: pgDialect.escapeParam.bind(pgDialect),
  escapeString: pgDialect.escapeString.bind(pgDialect),
  prepareTyping: pgDialect.prepareTyping.bind(pgDialect),
});
vi.mock("@/lib/db", () => ({ getDb: () => ({ execute: mocks.execute }) }));
vi.mock("@/lib/instrument-eligibility", () => ({ queryEligibleUniverse: mocks.queryEligibleUniverse }));
vi.mock("@/lib/kis-cache", () => ({ writeKisCache: vi.fn() }));
vi.mock("@/lib/technical-entry-analysis", () => ({ analyzeTechnicalEntry: vi.fn() }));
vi.mock("@/lib/daytrade-signal", () => ({ evaluateDayTradeSignal: mocks.evaluateDayTradeSignal }));
vi.mock("@/lib/daytrade-kis-60m", () => ({ fetchKisSixtyMinuteCandles: mocks.fetchKisSixtyMinuteCandles, fetchKisSixtyMinuteCandlesBatch: mocks.fetchKisSixtyMinuteCandlesBatch }));
vi.mock("@/lib/kr-market-cap", () => ({
  KR_MARKET_CAP_MAX_AGE_HOURS: 24,
  loadKrMarketCapSnapshots: mocks.loadKrMarketCapSnapshots,
  meetsKrMarketCapFloorKrw: (value: number | null | undefined) => value != null && Number.isFinite(value) && value > 30_000_000_000,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.queryEligibleUniverse.mockResolvedValue({ rows: [{ market: "KOSPI", code: "005930", name: "Samsung" }], compatibilityFallback: false });
  mocks.loadKrMarketCapSnapshots.mockResolvedValue(new Map([["KOSPI:005930", 50_000_000_000_000]]));
  mocks.evaluateDayTradeSignal.mockReturnValue({ qualifies: true, state: "QUALIFIED", score: 100, signalDate: "20261202" });
  mocks.fetchKisSixtyMinuteCandles.mockResolvedValue(Array.from({ length: 12 }, (_, index) => ({ date: index < 6 ? "20261201" : "20261202", time: `${String(10 + index % 6).padStart(2, "0")}00`, close: 100 + index, observationCount: 1, updatedAt: new Date("2026-12-02T06:00:00.000Z").toISOString() })));
  mocks.fetchKisSixtyMinuteCandlesBatch.mockImplementation(async (inputs: Array<{ market: "KR" | "US"; code: string; exchange?: string; dailyDates: string[] }>) => Promise.all(inputs.map(async (input) => {
    try { return { candles: await mocks.fetchKisSixtyMinuteCandles(input) }; }
    catch { return { candles: null }; }
  })));
  mocks.execute.mockResolvedValue({ rows: [] });
});

describe("multi-timeframe day-trade flow", () => {
  it("uses OHLC money-flow multiplier for ADL", () => {
    const rows = Array.from({ length: 30 }, (_, index) => ({
      date: `202609${String(index + 1).padStart(2, "0")}`,
      open: 99 + index,
      high: 100.5 + index,
      low: 99 + index,
      close: 100 + index,
      volume: 100,
      updatedAt: null,
    }));
    const flow = calculateDayTradeFlowState(rows);
    expect(flow.adl).toBeGreaterThan(0);
    expect(flow.adlAboveSignal).toBe(true);
  });
  it("uses the latest completed daily date as the scan basis", () => {
    expect(latestCompletedDailyDate([{ D: [{ date: "20260917" } as any] }, { D: [{ date: "20260918" } as any] }])).toBe("20260918");
  });
  it("reports missing completed-daily coverage as partial instead of a completed empty scan", async () => {
    mocks.queryEligibleUniverse.mockResolvedValueOnce({ rows: [{ market: "NAS", code: "NODATA", name: "No daily data" }], compatibilityFallback: false });
    mocks.execute.mockResolvedValue({ rows: [] });

    const result = await recommendMultiTimeframe("US", "scalp", 1);

    expect(result.qualifiedCount).toBe(0);
    expect(result.missingDailyCandidateCount).toBe(1);
    expect(result.insufficientDataCount).toBe(1);
    expect(result.status).toBe("PARTIAL");
    expect(result.responseMeta.cacheUpdated).toBe(false);
  });
  it("shares a SQL quality guard that scanners apply before row ranking", () => {
    expect(validDailyCandleSql("candles")).toContain("candles.high >= GREATEST(candles.open, candles.low, candles.close)");
  });
  it("loads KR fundamentals under exchange keys and requires a fresh KRW snapshot", async () => {
    mocks.execute.mockReset()
      .mockResolvedValueOnce({ rows: [{ market: "KOSPI", code: "005930", marketCap: "50000000000000", currency: "KRW", fetchedAt: new Date().toISOString() }] })
      .mockResolvedValueOnce({ rows: [] });
    const result = await recommendMultiTimeframe("KR");

    expect(mocks.loadKrMarketCapSnapshots).toHaveBeenCalledWith([{ market: "KOSPI", code: "005930", name: "Samsung" }]);
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    const dailySql = toPgQuery(mocks.execute.mock.calls[1][0]).sql;
    expect(dailySql).toContain("CROSS JOIN LATERAL");
    expect(dailySql).toContain("LIMIT 140");
    expect(dailySql).toContain("LIMIT 30");
    expect(dailySql).not.toContain("ROW_NUMBER() OVER");
    expect(dailySql).not.toContain("fetched_at DESC");
    const fundamentalSql = toPgQuery(mocks.execute.mock.calls[0][0]).sql;
    expect(fundamentalSql).toContain("market IN ('KOSPI','KOSDAQ')");
    expect(fundamentalSql).toContain("currency = 'KRW'");
    expect(fundamentalSql).toContain("fetched_at >= NOW() - INTERVAL '24 hours'");
    expect(result.policy.marketCapFloorKrw).toEqual({ minimumExclusive: 30_000_000_000, unknownOrStale: "excluded", maxSnapshotAgeHours: 24 });
  });

  it("returns only daily candidates confirmed above the latest completed 60-minute EMA(10)", async () => {
    const dailyCandles = Array.from({ length: 40 }, (_, index) => ({ market: "KOSPI", code: "005930", timeframe: "D", date: index === 39 ? "20261202" : new Date(Date.UTC(2026, 9, index + 1)).toISOString().slice(0, 10).replace(/-/g, ""), open: 99 + index, high: 101 + index, low: 98 + index, close: 100 + index, volume: 100_000, updatedAt: new Date("2026-12-02T07:00:00.000Z") }));
    const minuteObservations = ["20261201", "20261202"].flatMap((date) => Array.from({ length: 6 * 60 }, (_, index) => {
      const minute = 9 * 60 + index % 360;
      return { market: "KOSPI", code: "005930", date, localTime: `${String(Math.floor(minute / 60)).padStart(2, "0")}${String(minute % 60).padStart(2, "0")}`, price: 100 + index / 1000, updatedAt: new Date("2026-12-02T06:00:00.000Z") };
    }));
    mocks.execute.mockReset()
      .mockResolvedValueOnce({ rows: [{ market: "KOSPI", code: "005930", latestDailyDate: "20261202", latestDailyVolume: 100_000 }] })
      .mockResolvedValueOnce({ rows: [{ market: "KOSPI", code: "005930", marketCap: "50000000000000", currency: "KRW", fetchedAt: new Date().toISOString() }] })
      .mockResolvedValueOnce({ rows: dailyCandles });

    const result = await recommendMultiTimeframe("KR", "scalp", 30);

    expect(result.qualifiedCount).toBe(1);
    expect(result.results[0]).toMatchObject({ code: "005930", timeframeMeta: { sixtyMinute: { period: 10, averageType: "EMA", intervalMinutes: 60 } } });
    expect(result.results[0].timeframeMeta.sixtyMinute.bars).toHaveLength(10);
    expect(result.results[0].timeframeMeta.sixtyMinute.source).toBe("KIS");
    expect(result.results[0].timeframeMeta.sixtyMinute.bars[0]).toHaveProperty("updatedAt");
    expect(result.results[0].reasons).toContain("60분봉 종가가 EMA(10) 이상");
    expect(result.policy.sixtyMinuteGate).toMatchObject({ minimumBars: 10, source: "KIS live per request", failClosed: true });
    expect(result.policy.dailyHistoryBars).toBe(21);
    expect(result.policy.minimumDailyRvol).toBe(2);
    expect(result.policy.requestedResultLimit).toBe(30);
    expect(result.candidateScanCount).toBe(1);
    expect(result.allCandidatesScanned).toBe(true);
    expect(result.policy.candidateUniverseCount).toBe(1);
    expect(result.policy.candidateScopeCount).toBe(1);
    expect(result.sixtyMinuteCandidateFetchCount).toBe(1);
    expect(result.dailyCandlesQueryDurationMs).toEqual(expect.any(Number));
    expect(result.candidateSelectionDurationMs).toEqual(expect.any(Number));
    expect(result.sixtyMinuteFetchDurationMs).toEqual(expect.any(Number));
    expect(result.responseMeta.durationMs).toEqual(expect.any(Number));
    expect(result.marketCapSnapshotCoverage).toEqual({
      eligibleCommonStockCount: 1,
      freshAboveFloorCount: 1,
      freshBelowFloorCount: 0,
      missingOrStaleCount: 0,
      maxSnapshotAgeHours: 24,
    });
    const candidateSql = toPgQuery(mocks.execute.mock.calls[0][0]).sql;
    expect(candidateSql).not.toContain("intraday_turnover_observations");
    expect(candidateSql).toContain("ORDER BY volume DESC NULLS LAST");
    expect(candidateSql).toContain("ORDER BY c.candle_date DESC LIMIT 1");
    expect(candidateSql).toContain("TIME '15:30'");
    expect(candidateSql).toContain("c.fetched_at >=");
    expect(candidateSql).not.toContain("LIMIT $3");
    expect(candidateSql).toContain("ORDER BY candidate.volume DESC NULLS LAST");
    expect(candidateSql).toContain("FROM kr_recent_daily_candles c");
    const dailySql = toPgQuery(mocks.execute.mock.calls[2][0]).sql;
    expect(dailySql).toContain("u.market, u.code) IN (($");
    expect(dailySql).toContain("CROSS JOIN LATERAL");
    expect(dailySql).toContain("LIMIT 21");
    expect(dailySql).toContain("FROM kr_recent_daily_candles c");
    expect(dailySql).not.toContain("ROW_NUMBER() OVER");
    expect(dailySql).not.toContain("fetched_at DESC");
    expect(mocks.execute).toHaveBeenCalledTimes(3);
    expect(result.responseMeta.dataSource).toBe("DB_DAILY_CACHE+KIS_LIVE_60M");
    expect(mocks.fetchKisSixtyMinuteCandles).toHaveBeenCalledWith(expect.objectContaining({ market: "KR", code: "005930" }));
  });

  it("treats limit as the result cap and keeps scanning when the highest-volume batch has no matches", async () => {
    const scopes = Array.from({ length: 31 }, (_, index) => ({ market: "NAS", code: `T${String(index + 1).padStart(3, "0")}`, name: `Candidate ${index + 1}` }));
    const candidateRows = scopes.map((scope) => ({ market: scope.market, code: scope.code, latestDailyDate: "20261202", latestDailyVolume: 31 - Number(scope.code.slice(1)) }));
    const candleRows = scopes.flatMap((scope, scopeIndex) => Array.from({ length: 35 }, (_, index) => {
      const close = 10 + index;
      return {
        market: scope.market,
        code: scope.code,
        timeframe: "D",
        date: index === 34 ? "20261202" : new Date(Date.UTC(2026, 9, index + 1)).toISOString().slice(0, 10).replace(/-/g, ""),
        open: close - 0.5,
        high: close + 1,
        low: close - 1,
        close,
        volume: index === 34 && scopeIndex === 30 ? 10_000 : 1_000,
        updatedAt: new Date("2026-12-02T07:00:00.000Z"),
      };
    }));
    mocks.queryEligibleUniverse.mockResolvedValueOnce({ rows: scopes, compatibilityFallback: false });
    mocks.execute.mockReset()
      .mockResolvedValueOnce({ rows: candidateRows })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: candleRows });
    mocks.evaluateDayTradeSignal.mockImplementation((candles: Array<{ volume: number }>, options: { minRvol: number }) => {
      const qualifies = candles.at(-1)?.volume === 10_000;
      return { qualifies, state: qualifies ? "QUALIFIED" : "REJECTED", score: qualifies ? 100 : 40, signalDate: "20261202", indicators: { rvol: qualifies ? 2.5 : 1.5 }, reasons: [], warnings: [] };
    });

    const result = await recommendMultiTimeframe("US", "scalp", 1);

    expect(result.results.map((item: { code: string }) => item.code)).toEqual(["T031"]);
    expect(result.qualifiedCount).toBe(1);
    expect(result.candidateScanCount).toBe(31);
    expect(result.allCandidatesScanned).toBe(true);
    expect(result.resultLimitReached).toBe(true);
    expect(result.status).toBe("COMPLETED");
    expect(mocks.evaluateDayTradeSignal).toHaveBeenCalledTimes(31);
    expect(mocks.evaluateDayTradeSignal).toHaveBeenLastCalledWith(expect.any(Array), { minCandles: 21, minRvol: 2, qualificationMode: "rvol-only" });
    expect(mocks.fetchKisSixtyMinuteCandles).toHaveBeenCalledTimes(1);
    expect(mocks.fetchKisSixtyMinuteCandlesBatch).toHaveBeenCalledTimes(1);
    expect(mocks.fetchKisSixtyMinuteCandles).toHaveBeenCalledWith(expect.objectContaining({ code: "T031" }));
    const bulkDailySql = toPgQuery(mocks.execute.mock.calls[2][0]).sql;
    expect(bulkDailySql).toContain("FROM us_recent_daily_candles c");
    expect(bulkDailySql).toContain("LIMIT 21");
    expect(bulkDailySql).toContain("u.market, u.code) IN (");
    expect(bulkDailySql).not.toContain("u.market, u.code) IN (($1, $2))");
    const usCandidateSql = toPgQuery(mocks.execute.mock.calls[0][0]).sql;
    expect(usCandidateSql).toContain("FROM us_recent_daily_candles c");
    expect(usCandidateSql).toContain("TIME '16:00'");
    expect(usCandidateSql).toContain("America/New_York");
    expect(mocks.execute).toHaveBeenCalledTimes(3);
  });

  it("reports KR market-cap snapshot coverage without relaxing the candidate floor", async () => {
    mocks.queryEligibleUniverse.mockResolvedValueOnce({ rows: [
      { market: "KOSPI", code: "005930", name: "Above floor" },
      { market: "KOSDAQ", code: "000001", name: "Below floor" },
      { market: "KOSPI", code: "000002", name: "Missing or stale" },
    ], compatibilityFallback: false });
    mocks.loadKrMarketCapSnapshots.mockResolvedValueOnce(new Map([
      ["KOSPI:005930", 50_000_000_000],
      ["KOSDAQ:000001", 20_000_000_000],
      ["KOSPI:000002", null],
    ]));

    const result = await recommendMultiTimeframe("KR", "scalp", 100);

    expect(result.marketCapSnapshotCoverage).toEqual({
      eligibleCommonStockCount: 3,
      freshAboveFloorCount: 1,
      freshBelowFloorCount: 1,
      missingOrStaleCount: 1,
      maxSnapshotAgeHours: 24,
    });
    expect(result.policy.requestedResultLimit).toBe(100);
    expect(result.policy.candidateUniverseCount).toBe(1);
    expect(mocks.fetchKisSixtyMinuteCandles).not.toHaveBeenCalled();
    expect(mocks.fetchKisSixtyMinuteCandlesBatch).not.toHaveBeenCalled();
  });

  it("fails closed and reports live KIS minute-data failures", async () => {
    const dailyCandles = Array.from({ length: 35 }, (_, index) => ({ market: "KOSPI", code: "005930", timeframe: "D", date: index === 34 ? "20261202" : `202610${String(index + 1).padStart(2, "0")}`, open: 99 + index, high: 101 + index, low: 98 + index, close: 100 + index, volume: 100_000, updatedAt: new Date().toISOString() }));
    mocks.execute.mockReset().mockResolvedValueOnce({ rows: [{ market: "KOSPI", code: "005930", latestDailyDate: "20261202", latestDailyVolume: 100_000 }] }).mockResolvedValueOnce({ rows: [{ market: "KOSPI", code: "005930", marketCap: "50000000000000", currency: "KRW", fetchedAt: new Date().toISOString() }] }).mockResolvedValueOnce({ rows: dailyCandles });
    mocks.fetchKisSixtyMinuteCandles.mockRejectedValueOnce(new Error("provider unavailable"));
    const result = await recommendMultiTimeframe("KR", "scalp", 30);
    expect(result.qualifiedCount).toBe(0);
    expect(result.sixtyMinuteApiFailureCount).toBe(1);
    expect(result.insufficientSixtyMinuteDataCount).toBe(1);
    expect(result.status).toBe("PARTIAL");
  });
});
