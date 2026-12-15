import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { queryEligibleUniverse } from "@/lib/instrument-eligibility";
import { writeKisCache } from "@/lib/kis-cache";
import { analyzeTechnicalEntry } from "@/lib/technical-entry-analysis";
import { evaluateDayTradeSignal, type DayTradeCandle } from "@/lib/daytrade-signal";
import { evaluateSixtyMinuteEma10 } from "@/lib/daytrade-60m-confirmation";
import { fetchKisSixtyMinuteCandlesBatch } from "@/lib/daytrade-kis-60m";
import { validDailyCandleSql } from "@/lib/candle-sql-quality";
import { KR_MARKET_CAP_MAX_AGE_HOURS, loadKrMarketCapSnapshots, meetsKrMarketCapFloorKrw } from "@/lib/kr-market-cap";

type Mode = "scalp" | "swing" | "all";
type Candle = DayTradeCandle & { updatedAt: string | null };
const ema = (values: number[], period: number) => { if (!values.length) return null; const k = 2 / (period + 1); let out = values[0]; for (const value of values.slice(1)) out = value * k + out * (1 - k); return out; };
const bb = (values: number[]) => { if (values.length < 20) return null; const w = values.slice(-20); const mid = w.reduce((a, b) => a + b, 0) / w.length; const sd = Math.sqrt(w.reduce((a, b) => a + (b - mid) ** 2, 0) / w.length); return { mid, lower: mid - 2 * sd, upper: mid + 2 * sd }; };
const avg = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
export const calculateDayTradeFlowState = (rows: Candle[]) => {
  let obv = 0, adl = 0, obvSignal = 0, adlSignal = 0;
  const alpha = 2 / 21;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (index) {
      if (row.close !== rows[index - 1].close) obv += row.volume * Math.sign(row.close - rows[index - 1].close);
      const range = row.high - row.low;
      adl += range > 0 ? row.volume * ((row.close - row.low) - (row.high - row.close)) / range : 0;
    }
    obvSignal = index ? obv * alpha + obvSignal * (1 - alpha) : obv;
    adlSignal = index ? adl * alpha + adlSignal * (1 - alpha) : adl;
  }
  return { obv: rows.length ? obv : null, obvSignal, adl: rows.length ? adl : null, adlSignal, obvAboveSignal: obv > obvSignal, adlAboveSignal: adl > adlSignal };
};
export const latestCompletedDailyDate = (groups: Iterable<{ D: Candle[] }>) => {
  let latest: string | null = null;
  for (const group of groups) {
    for (const row of group.D) if (latest === null || row.date > latest) latest = row.date;
  }
  return latest;
};
const groupCandleRows = (rows: Record<string, unknown>[]) => {
  const grouped = new Map<string, { D: Candle[]; W: Candle[]; M: Candle[] }>();
  for (const row of rows as any[]) {
    const key = `${row.market}:${row.code}`;
    const item = grouped.get(key) ?? { D: [], W: [], M: [] };
    item[row.timeframe as "D" | "W" | "M"].push({ date: String(row.date), open: Number(row.open ?? row.close), high: Number(row.high ?? row.close), low: Number(row.low ?? row.close), close: Number(row.close), volume: Number(row.volume ?? 0), updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null });
    grouped.set(key, item);
  }
  return grouped;
};

export async function recommendMultiTimeframe(market: "KR" | "US", mode: Mode = "all", limit = 30) {
  const scanStartedAt = Date.now();
  const resultLimit = Math.max(1, Math.min(Math.trunc(limit) || 30, 100));
  const candidateBatchSize = mode === "scalp" ? Math.min(100, Math.max(30, resultLimit)) : resultLimit;
  const minimumDailyRvol = 2;
  // Keep a tiny prefilter margin for SQL/JS floating-point differences; JS remains the final gate.
  const dailyRvolPrefilterThreshold = minimumDailyRvol - 1e-9;
  const dailyHistoryBars = mode === "scalp" ? 21 : 140;
  const candlesTable = market === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
  const recentDailyCandlesTable = market === "KR" ? "kr_recent_daily_candles" : "us_recent_daily_candles";
  const scalpDailyCandlesTable = mode === "scalp" ? recentDailyCandlesTable : candlesTable;
  const universeTable = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
  const db = getDb();
  const eligibility = await queryEligibleUniverse(db, market);
  const scopes = { rows: eligibility.rows };
  const marketCaps = market === "KR" ? await loadKrMarketCapSnapshots(scopes.rows as Array<{ market: string; code: string }>) : new Map<string, number | null>();
  const krMarketCapSnapshotCoverage = market === "KR" && mode === "scalp" ? (() => {
    let freshAboveFloorCount = 0;
    let freshBelowFloorCount = 0;
    let missingOrStaleCount = 0;
    for (const scope of scopes.rows) {
      const cap = marketCaps.get(`${scope.market}:${scope.code}`) ?? null;
      if (cap === null || !Number.isFinite(cap)) missingOrStaleCount += 1;
      else if (meetsKrMarketCapFloorKrw(cap)) freshAboveFloorCount += 1;
      else freshBelowFloorCount += 1;
    }
    return {
      eligibleCommonStockCount: scopes.rows.length,
      freshAboveFloorCount,
      freshBelowFloorCount,
      missingOrStaleCount,
      maxSnapshotAgeHours: KR_MARKET_CAP_MAX_AGE_HOURS,
    };
  })() : null;
  const exchangeTimeZone = market === "KR" ? "Asia/Seoul" : "America/New_York";
  const regularClose = market === "KR" ? "15:30" : "16:00";
  const localSessionDate = `(CURRENT_TIMESTAMP AT TIME ZONE '${exchangeTimeZone}')::date`;
  const completedDailyFilter = mode === "scalp"
    ? `AND (c.candle_date < to_char(${localSessionDate}, 'YYYYMMDD') OR (c.candle_date = to_char(${localSessionDate}, 'YYYYMMDD') AND (CURRENT_TIMESTAMP AT TIME ZONE '${exchangeTimeZone}')::time >= TIME '${regularClose}' AND c.fetched_at >= ((${localSessionDate} + TIME '${regularClose}') AT TIME ZONE '${exchangeTimeZone}')))`
    : "";
  const candidateUniverseScopes = mode === "scalp" && market === "KR"
    ? scopes.rows.filter((scope) => meetsKrMarketCapFloorKrw(marketCaps.get(`${scope.market}:${scope.code}`) ?? null))
    : scopes.rows;
  const eligiblePairRows = mode === "scalp" && candidateUniverseScopes.length
    ? sql`SELECT eligible.market, eligible.code FROM unnest(${sql.param(candidateUniverseScopes.map((scope) => scope.market))}::text[], ${sql.param(candidateUniverseScopes.map((scope) => scope.code))}::text[]) AS eligible(market, code)`
    : null;
  let candidateScopeRows = scopes.rows;
  let latestDailyDateFromDatabase: string | null = null;
  const candidateDailySignals = new Map<string, { date: string | null; latestVolume: number | null; historyCount: number; rvol: number | null }>();
  let dailySignalPairRows: typeof eligiblePairRows = null;
  let candidateSelectionDurationMs = 0;
  if (mode === "scalp") {
    candidateScopeRows = [];
    if (candidateUniverseScopes.length) {
      const selectionStartedAt = Date.now();
      const candidateSelection = await db.execute(sql`WITH eligible (market, code) AS (${eligiblePairRows}), daily_history_ranked AS MATERIALIZED (SELECT c.market, c.code, c.candle_date, c.volume, ROW_NUMBER() OVER (PARTITION BY c.market, c.code ORDER BY c.candle_date DESC) AS row_number FROM ${sql.raw(scalpDailyCandlesTable)} c JOIN eligible e ON e.market = c.market AND e.code = c.code WHERE c.timeframe = 'D' ${sql.raw(completedDailyFilter)} AND ${sql.raw(validDailyCandleSql("c"))}), daily_metrics AS (SELECT market, code, MAX(candle_date) FILTER (WHERE row_number = 1) AS candle_date, MAX(volume) FILTER (WHERE row_number = 1) AS volume, COUNT(*)::int AS history_count, CASE WHEN COUNT(*) = 21 AND COALESCE(AVG(volume) FILTER (WHERE row_number > 1), 0) > 0 THEN (MAX(volume) FILTER (WHERE row_number = 1)) / (AVG(volume) FILTER (WHERE row_number > 1)) ELSE NULL END AS rvol FROM daily_history_ranked WHERE row_number <= 21 GROUP BY market, code), latest_daily_per_instrument AS MATERIALIZED (SELECT e.market, e.code, daily.candle_date, daily.volume, COALESCE(daily.history_count, 0)::int AS history_count, daily.rvol FROM eligible e LEFT JOIN daily_metrics daily ON daily.market = e.market AND daily.code = e.code), latest_daily AS (SELECT MAX(candle_date) AS "latestDailyDate" FROM latest_daily_per_instrument), ranked AS (SELECT market, code, candle_date, volume, history_count, rvol FROM latest_daily_per_instrument ORDER BY volume DESC NULLS LAST, code ASC) SELECT candidate.market, candidate.code, latest_daily."latestDailyDate", candidate.candle_date AS "candidateDailyDate", candidate.volume AS "latestDailyVolume", candidate.history_count AS "dailyHistoryCount", candidate.rvol AS "dailyRvol" FROM latest_daily LEFT JOIN ranked candidate ON true ORDER BY candidate.volume DESC NULLS LAST, candidate.code ASC`);
      candidateSelectionDurationMs += Date.now() - selectionStartedAt;
      const candidateRows = candidateSelection.rows as Array<{ market: string | null; code: string | null; latestDailyDate: string | null; candidateDailyDate: string | null; latestDailyVolume: number | string | null; dailyHistoryCount: number | string | null; dailyRvol: number | string | null }>;
      latestDailyDateFromDatabase = candidateRows.find((row) => row.latestDailyDate != null)?.latestDailyDate ?? null;
      const scopesByKey = new Map(candidateUniverseScopes.map((scope) => [`${scope.market}:${scope.code}`, scope]));
      candidateScopeRows = candidateRows.flatMap((row) => {
        if (row.market == null || row.code == null || row.candidateDailyDate == null) return [];
        const scope = scopesByKey.get(`${row.market}:${row.code}`);
        if (!scope) return [];
        const key = `${row.market}:${row.code}`;
        const historyCount = Number(row.dailyHistoryCount ?? 0);
        const rvolValue = row.dailyRvol == null ? null : Number(row.dailyRvol);
        candidateDailySignals.set(key, {
          date: row.candidateDailyDate,
          latestVolume: row.latestDailyVolume == null ? null : Number(row.latestDailyVolume),
          historyCount,
          rvol: rvolValue != null && Number.isFinite(rvolValue) ? rvolValue : null,
        });
        return [scope];
      });
      const dailySignalScopes = candidateScopeRows.filter((scope) => {
        const candidate = candidateDailySignals.get(`${scope.market}:${scope.code}`);
        return candidate?.historyCount === 21 && candidate.date === latestDailyDateFromDatabase && candidate.rvol != null && candidate.rvol >= dailyRvolPrefilterThreshold;
      });
      dailySignalPairRows = sql`SELECT eligible.market, eligible.code FROM unnest(${sql.param(dailySignalScopes.map((scope) => scope.market))}::text[], ${sql.param(dailySignalScopes.map((scope) => scope.code))}::text[]) AS eligible(market, code)`;
    }
  }
  const dailyCandleSelection = `(SELECT c.market, c.code, c.timeframe, c.candle_date AS date, c.open, c.high, c.low, c.close, c.volume, c.fetched_at AS "updatedAt" FROM ${scalpDailyCandlesTable} c WHERE c.market = u.market AND c.code = u.code AND c.timeframe = 'D' ${completedDailyFilter} AND ${validDailyCandleSql("c")} ORDER BY c.candle_date DESC LIMIT ${dailyHistoryBars})`;
  const otherCandleSelections = mode === "scalp" ? "" : `UNION ALL (SELECT c.market, c.code, c.timeframe, c.candle_date AS date, c.open, c.high, c.low, c.close, c.volume, c.fetched_at AS "updatedAt" FROM ${candlesTable} c WHERE c.market = u.market AND c.code = u.code AND c.timeframe = 'W' AND ${validDailyCandleSql("c")} ORDER BY c.candle_date DESC LIMIT 30) UNION ALL (SELECT c.market, c.code, c.timeframe, c.candle_date AS date, c.open, c.high, c.low, c.close, c.volume, c.fetched_at AS "updatedAt" FROM ${candlesTable} c WHERE c.market = u.market AND c.code = u.code AND c.timeframe = 'M' AND ${validDailyCandleSql("c")} ORDER BY c.candle_date DESC LIMIT 30)`;
  const universeEligibilityFilter = market === "KR"
    ? sql.raw("AND COALESCE(u.is_suspended, false) = false AND COALESCE(u.trading_halt_code, '') NOT IN ('Y','1') AND COALESCE(u.liquidation_code, '') NOT IN ('Y','1') AND COALESCE(u.managed_issue_code, '') <> 'Y'")
    : sql.raw("AND COALESCE(u.is_etf, false) = false AND COALESCE(u.is_warrant, false) = false AND COALESCE(u.is_derivative, false) = false AND COALESCE(u.is_dr, false) = false AND COALESCE(u.is_leveraged, false) = false AND COALESCE(u.is_inverse, false) = false");
  let fundamentals = new Map<string, any>();
  try {
    const snapshotMarkets = market === "KR" ? "'KOSPI','KOSDAQ'" : "'NAS','NYS','AMS'";
    const freshness = market === "KR" ? "AND currency = 'KRW' AND fetched_at >= NOW() - INTERVAL '24 hours' AND fetched_at <= NOW()" : "";
    const rows = await db.execute(sql.raw(`SELECT market, code, price, trading_value AS "tradingValue", market_cap AS "marketCap", currency, volume, observed_at AS "observedAt", fetched_at AS "fetchedAt" FROM instrument_fundamental_snapshots WHERE market IN (${snapshotMarkets}) ${freshness}`));
    for (const row of rows.rows as any[]) fundamentals.set(`${row.market}:${row.code}`, row);
  } catch (error) {
    if (market === "KR") throw error;
    /* US fundamentals remain an enhancement; the KR floor must fail closed. */
  }
  let insufficientTimeframeDataCount = 0;
  let staleDailyDateCount = 0;
  let invalidLatestVolumeCount = 0;
  let dailySignalRejectedCount = 0;
  let rvolBelowThresholdCount = 0;
  let analyzedCount = 0;
  let candidateScanCount = 0;
  let latestDailyDate = latestDailyDateFromDatabase;
  const allConfirmedResults: any[] = [];
  let insufficientSixtyMinuteDataCount = 0;
  let rejectedSixtyMinuteCount = 0;
  let staleSixtyMinuteDataCount = 0;
  let sixtyMinuteApiFailureCount = 0;
  let sixtyMinuteCandidateFetchCount = 0;
  let dailyCandlesQueryDurationMs = 0;
  let sixtyMinuteFetchDurationMs = 0;
  let reachedResultLimitDuringBatch = false;

  const candidateBatches = mode === "scalp"
    ? Array.from({ length: Math.ceil(candidateScopeRows.length / candidateBatchSize) }, (_, index) => candidateScopeRows.slice(index * candidateBatchSize, (index + 1) * candidateBatchSize))
    : [scopes.rows];

  let allScalpCandles = new Map<string, { D: Candle[]; W: Candle[]; M: Candle[] }>();
  if (mode === "scalp" && candidateScopeRows.length) {
    const startedAt = Date.now();
    const candles = await db.execute(sql`SELECT c.market, c.code, c.timeframe, c.date, c.open, c.high, c.low, c.close, c.volume, c."updatedAt" FROM ${sql.raw(universeTable)} u CROSS JOIN LATERAL (${sql.raw(dailyCandleSelection)}) c WHERE u.enabled = true AND u.daily_active = true AND u.instrument_type = 'COMMON_STOCK' ${universeEligibilityFilter} AND (${dailySignalPairRows ? sql`(u.market, u.code) IN (${dailySignalPairRows})` : sql`false`}) ORDER BY c.market, c.code, c.timeframe, c.date`);
    dailyCandlesQueryDurationMs += Date.now() - startedAt;
    allScalpCandles = groupCandleRows(candles.rows as Record<string, unknown>[]);
  }

  for (const candidateBatch of candidateBatches) {
    const candidateScopeFilter = mode === "scalp" && candidateBatch.length
      ? sql`AND (u.market, u.code) IN (${sql.join(candidateBatch.map((scope) => sql`(${scope.market}, ${scope.code})`), sql`, `)})`
      : sql.empty();
    let grouped: Map<string, { D: Candle[]; W: Candle[]; M: Candle[] }>;
    if (mode === "scalp") {
      grouped = new Map(candidateBatch.flatMap((scope) => {
        const key = `${scope.market}:${scope.code}`;
        const data = allScalpCandles.get(key);
        return data ? [[key, data] as const] : [];
      }));
    } else {
      const startedAt = Date.now();
      const candles = candidateBatch.length
        ? await db.execute(sql`SELECT c.market, c.code, c.timeframe, c.date, c.open, c.high, c.low, c.close, c.volume, c."updatedAt" FROM ${sql.raw(universeTable)} u CROSS JOIN LATERAL (${sql.raw(dailyCandleSelection)} ${sql.raw(otherCandleSelections)}) c WHERE u.enabled = true AND u.daily_active = true AND u.instrument_type = 'COMMON_STOCK' ${universeEligibilityFilter} ${candidateScopeFilter} ORDER BY c.market, c.code, c.timeframe, c.date`)
        : { rows: [] as Record<string, unknown>[] };
      dailyCandlesQueryDurationMs += Date.now() - startedAt;
      grouped = groupCandleRows(candles.rows as Record<string, unknown>[]);
    }
    latestDailyDate ??= latestCompletedDailyDate(grouped.values());
    candidateScanCount += candidateBatch.length;

    const dailyResults = candidateBatch
      .map((scope) => {
        const g = grouped.get(`${scope.market}:${scope.code}`);
        if (mode === "scalp") {
          const signal = candidateDailySignals.get(`${scope.market}:${scope.code}`);
          if (!signal || signal.historyCount < 21) { insufficientTimeframeDataCount += 1; return null; }
          if (!Number.isFinite(signal.latestVolume) || (signal.latestVolume ?? 0) <= 0) { invalidLatestVolumeCount += 1; return null; }
          if (latestDailyDate !== null && signal.date !== latestDailyDate) { staleDailyDateCount += 1; return null; }
          if (signal.rvol == null || signal.rvol < dailyRvolPrefilterThreshold) {
            dailySignalRejectedCount += 1;
            if (signal.rvol != null && signal.rvol < minimumDailyRvol) rvolBelowThresholdCount += 1;
            return null;
          }
        }
        if (!g || g.D.length < (mode === "scalp" ? 21 : 20) || (mode !== "scalp" && (g.W.length < 20 || g.M.length < 20))) { insufficientTimeframeDataCount += 1; return null; }
        const f = fundamentals.get(`${scope.market}:${scope.code}`);
        const snapshotCap = market === "KR"
          ? marketCaps.get(`${scope.market}:${scope.code}`) ?? null
          : f?.currency === "USD" ? Number(f.marketCap) : null;
        if (market === "KR" && !meetsKrMarketCapFloorKrw(snapshotCap)) return null;
        const d = g.D;
        const w = g.W;
        const m = g.M;
        const dc = d.at(-1)!;
        const wc = w.at(-1) ?? null;
        const mc = m.at(-1) ?? null;
        if (!Number.isFinite(dc.volume) || dc.volume <= 0) { invalidLatestVolumeCount += 1; return null; }
        if (latestDailyDate !== null && dc.date !== latestDailyDate) { staleDailyDateCount += 1; return null; }

        const technical = analyzeTechnicalEntry(d);
        const dbb = bb(d.map((x) => x.close))!;
        const wbb = bb(w.map((x) => x.close));
        const mbb = bb(m.map((x) => x.close));
        const dE9 = ema(d.map((x) => x.close), 9)!;
        const dE20 = ema(d.map((x) => x.close), 20)!;
        const wE9 = w.length ? ema(w.map((x) => x.close), 9)! : null;
        const wE20 = w.length ? ema(w.map((x) => x.close), 20)! : null;
        const flow = calculateDayTradeFlowState(d);
        const dVol = avg(d.slice(-20).map((x) => x.volume)) ?? 0;
        const volRatio = dVol > 0 ? dc.volume / dVol : 0;
        const tradingValue = Number(f?.tradingValue ?? 0);
        const marketCap = Number(snapshotCap ?? f?.marketCap ?? 0);
        const valuePerCap = marketCap > 0 ? tradingValue / marketCap : 0;
        const dayTrade = evaluateDayTradeSignal(d, { minCandles: mode === "scalp" ? 21 : 35, minRvol: mode === "scalp" ? minimumDailyRvol : 1, qualificationMode: mode === "scalp" ? "rvol-only" : "full-confirmation" });
        if (mode === "scalp" && !dayTrade.qualifies) {
          dailySignalRejectedCount += 1;
          if (dayTrade.indicators?.rvol != null && dayTrade.indicators.rvol < minimumDailyRvol) rvolBelowThresholdCount += 1;
          return null;
        }

        const trend = (dc.close > dE9 ? 10 : 0) + (dE9 > dE20 ? 10 : 0) + (wc && wE9 && wE20 && wc.close > wE9 && wE9 > wE20 ? 15 : 0) + (mc && mbb && mc.close >= mbb.mid ? 10 : 0);
        const momentum = dc.close >= dbb.mid && dc.close <= dbb.upper ? 10 : dc.close > dbb.upper ? 5 : 0;
        const liquidity = volRatio >= 1.5 ? 15 : volRatio >= 1 ? 8 : 0;
        const turnover = valuePerCap >= 0.03 ? 10 : valuePerCap >= 0.01 ? 5 : 0;
        const pullback = dc.close <= dbb.mid && dc.close >= dbb.lower ? 10 : 0;
        const flowScore = flow.obvAboveSignal && flow.adlAboveSignal ? 10 : flow.obvAboveSignal || flow.adlAboveSignal ? 5 : 0;
        const score = mode === "scalp" ? trend + momentum + liquidity + turnover + flowScore : mode === "swing" ? trend + pullback + (mc && mbb && mc.close >= mbb.mid ? 10 : 0) + turnover + flowScore : trend + momentum + liquidity + pullback + turnover + flowScore;
        if (mode === "scalp" && liquidity === 0) return null;
        if (mode === "swing" && !(wc && wbb && mc && mbb && wc.close >= wbb.mid && mc.close >= mbb.mid)) return null;

        return {
          market: scope.market,
          code: scope.code,
          name: scope.name,
          score,
          dayTrade,
          technical,
          latest: { date: dc.date, updatedAt: dc.updatedAt, close: dc.close, volume: dc.volume },
          fundamentals: f ? { price: Number(f.price ?? dc.close), tradingValue, marketCap, observedAt: f.observedAt ?? null, fetchedAt: f.fetchedAt ?? null } : null,
          averages: { volume20: dVol, volumeRatio: volRatio, tradingValueToMarketCap: valuePerCap },
          trend: { dailyEma9: dE9, dailyEma20: dE20, weeklyEma9: wE9, weeklyEma20: wE20 },
          bollinger: { daily: dbb, weekly: wbb, monthly: mbb },
          flow,
          timeframeMeta: { daily: { date: dc.date, updatedAt: dc.updatedAt }, weekly: wc ? { date: wc.date, updatedAt: wc.updatedAt } : null, monthly: mc ? { date: mc.date, updatedAt: mc.updatedAt } : null },
          reasons: [trend >= 25 ? "다중 시간봉 상승 추세" : null, mode === "scalp" ? "단타 신호 조건 충족" : null, flowScore >= 5 ? "OBV·ADL 자금 흐름 양호" : null, liquidity >= 8 ? "일봉 거래량 증가" : null, turnover >= 5 ? "시총 대비 거래대금 양호" : null, momentum > 0 ? "일봉 BB 상단 접근" : null, pullback > 0 ? "일봉 눌림목" : null].filter(Boolean),
        };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => b.score - a.score);
    analyzedCount += dailyResults.length;

    if (mode === "scalp" && dailyResults.length) {
      const minuteInputs = (dailyResults as any[]).map((result) => ({ market, code: result.code, exchange: result.market, dailyDates: grouped.get(`${result.market}:${result.code}`)?.D.map((bar) => bar.date) ?? [] }));
      for (let offset = 0; offset < minuteInputs.length;) {
        const remainingResults = resultLimit - allConfirmedResults.length;
        const fetchCount = Math.min(10, remainingResults, minuteInputs.length - offset);
        const inputBatch = minuteInputs.slice(offset, offset + fetchCount);
        const minuteStartedAt = Date.now();
        const minuteCandles = await fetchKisSixtyMinuteCandlesBatch(inputBatch);
        sixtyMinuteCandidateFetchCount += inputBatch.length;
        sixtyMinuteFetchDurationMs += Date.now() - minuteStartedAt;
        for (let index = 0; index < inputBatch.length; index += 1) {
          const result = dailyResults[offset + index] as any;
          const candles60m = minuteCandles[index]?.candles;
          if (!candles60m) {
            sixtyMinuteApiFailureCount += 1;
            insufficientSixtyMinuteDataCount += 1;
            continue;
          }
          const evaluated = evaluateSixtyMinuteEma10(candles60m);
          const stale = evaluated.qualifies && evaluated.signalDate != null && evaluated.signalDate < result.latest.date;
          const confirmation = stale ? { ...evaluated, qualifies: false, status: "STALE_DATA" as const } : evaluated;
          if (confirmation.status === "INSUFFICIENT_HISTORY") insufficientSixtyMinuteDataCount += 1;
          else if (confirmation.status === "STALE_DATA") staleSixtyMinuteDataCount += 1;
          else if (!confirmation.qualifies) rejectedSixtyMinuteCount += 1;
          if (!confirmation.qualifies) continue;
          allConfirmedResults.push({
            ...result,
            sixtyMinute: confirmation,
            timeframeMeta: { ...result.timeframeMeta, sixtyMinute: { source: "KIS", date: confirmation.signalDate, time: confirmation.signalTime, timezone: market === "KR" ? "Asia/Seoul" : "America/New_York", updatedAt: confirmation.dataUpdatedAt, period: 10, averageType: "EMA", intervalMinutes: 60, bars: confirmation.usedBars.map((bar) => ({ date: bar.date, time: bar.time, close: bar.close, updatedAt: bar.updatedAt, observationCount: bar.observationCount })) } },
            reasons: [...result.reasons, "60분봉 종가가 EMA(10) 이상"],
          });
          if (allConfirmedResults.length >= resultLimit) {
            reachedResultLimitDuringBatch = true;
            break;
          }
        }
        offset += inputBatch.length;
        if (reachedResultLimitDuringBatch) break;
      }
      if (reachedResultLimitDuringBatch) break;
    } else if (mode !== "scalp") {
      allConfirmedResults.push(...dailyResults);
    }
  }

  const results = allConfirmedResults.sort((a, b) => b.score - a.score).slice(0, resultLimit);
  const generatedAt = new Date().toISOString();
  const allCandidatesScanned = mode !== "scalp" || candidateScanCount >= candidateScopeRows.length;
  const resultLimitReached = mode === "scalp" && allConfirmedResults.length >= resultLimit;
  const missingDailyCandidateCount = mode === "scalp" ? Math.max(0, candidateUniverseScopes.length - candidateScopeRows.length) : 0;
  const policy = { source: "DB_DAILY_CACHE+KIS_LIVE_60M", timeframes: mode === "scalp" ? ["D", "60m"] : ["D", "W", "M"], dailyHistoryBars, minimumDailyRvol: mode === "scalp" ? minimumDailyRvol : null, sixtyMinuteGate: mode === "scalp" ? { condition: "latest completed 60-minute close >= EMA(10)", source: "KIS live per request", minimumBars: 10, emaHistory: "all complete KIS 60-minute bars returned in the 120-row window; KR bars aggregate KIS minute data", failClosed: true } : null, requestedResultLimit: resultLimit, candidateBatchSize: mode === "scalp" ? candidateBatchSize : null, candidateSelection: mode === "scalp" ? "eligible COMMON_STOCK candidates ranked by latest completed daily volume; scanned in bounded batches until result limit or candidate exhaustion" : null, candidateUniverseCount: mode === "scalp" ? candidateUniverseScopes.length : null, candidateScopeCount: mode === "scalp" ? candidateScopeRows.length : null, maxResults: 100, eligibility: "official COMMON_STOCK/product/status filter", marketCapFloorKrw: market === "KR" ? { minimumExclusive: 30_000_000_000, unknownOrStale: "excluded", maxSnapshotAgeHours: KR_MARKET_CAP_MAX_AGE_HOURS } : null, disclaimer: "기술적 조건 기반 후보이며 투자 수익을 보장하지 않음" };
  const insufficientDataCount = missingDailyCandidateCount + insufficientTimeframeDataCount + staleDailyDateCount + invalidLatestVolumeCount + insufficientSixtyMinuteDataCount + staleSixtyMinuteDataCount;
  const eligibleInstrumentCount = scopes.rows.length;
  const dataComplete = eligibleInstrumentCount > 0 && (mode !== "scalp" || (candidateScopeRows.length > 0 && (allCandidatesScanned || resultLimitReached))) && insufficientDataCount === 0;
  const status = !eligibleInstrumentCount ? "FAILED" : dataComplete ? "COMPLETED" : "PARTIAL";
  const output = { ok: dataComplete, status, market, mode, instrumentCount: eligibleInstrumentCount, analyzedCount, candidateScanCount, allCandidatesScanned, resultLimitReached, dailySignalRejectedCount, rvolBelowThresholdCount, missingDailyCandidateCount, insufficientDataCount, insufficientTimeframeDataCount, staleDailyDateCount, invalidLatestVolumeCount, insufficientSixtyMinuteDataCount, sixtyMinuteApiFailureCount, sixtyMinuteCandidateFetchCount, sixtyMinuteFetchDurationMs, dailyCandlesQueryDurationMs, candidateSelectionDurationMs, staleSixtyMinuteDataCount, rejectedSixtyMinuteCount, qualifiedCount: results.length, latestDailyDate, tickers: results.map((result: any) => result.code).join(","), results, policy, marketCapSnapshotCoverage: krMarketCapSnapshotCoverage, responseMeta: { generatedAt, generatedAtTimeZone: "Asia/Seoul", durationMs: Date.now() - scanStartedAt, dataSource: mode === "scalp" ? "DB_DAILY_CACHE+KIS_LIVE_60M" : "DB_CACHE_ONLY", signalBasis: mode === "scalp" ? "latest completed daily signal plus latest completed KIS 60-minute close >= EMA(10); see timeframeMeta.sixtyMinute" : "latest completed daily candle only; next session open required", executionKey: `technical-entry-analysis:${market}:${mode}`, cacheUpdated: dataComplete } };
  await writeKisCache(`technical-entry-analysis:${market}:${mode}:${resultLimit}`, output);
  return output;
}
