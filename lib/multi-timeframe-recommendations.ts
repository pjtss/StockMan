import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { queryEligibleUniverse } from "@/lib/instrument-eligibility";
import { writeKisCache } from "@/lib/kis-cache";
import { analyzeTechnicalEntry } from "@/lib/technical-entry-analysis";
import { evaluateDayTradeSignal, type DayTradeCandle } from "@/lib/daytrade-signal";
import { aggregateSixtyMinuteBars, evaluateSixtyMinuteEma10, type IntradayPriceObservation } from "@/lib/daytrade-60m-confirmation";
import { validDailyCandleSql } from "@/lib/candle-sql-quality";
import { KR_MARKET_CAP_MAX_AGE_HOURS, loadKrMarketCapSnapshots, meetsKrMarketCapFloorKrw } from "@/lib/kr-market-cap";

type Mode = "scalp" | "swing" | "all";
type Candle = DayTradeCandle & { updatedAt: string | null };
const ema = (values: number[], period: number) => { if (!values.length) return null; const k = 2 / (period + 1); let out = values[0]; for (const value of values.slice(1)) out = value * k + out * (1 - k); return out; };
const bb = (values: number[]) => { if (values.length < 20) return null; const w = values.slice(-20); const mid = w.reduce((a, b) => a + b, 0) / w.length; const sd = Math.sqrt(w.reduce((a, b) => a + (b - mid) ** 2, 0) / w.length); return { mid, lower: mid - 2 * sd, upper: mid + 2 * sd }; };
const avg = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
const signal = (values: number[], period = 20) => ema(values, period);
export const calculateDayTradeFlowState = (rows: Candle[]) => {
  let obv = 0, adl = 0;
  const obvs: number[] = [], adls: number[] = [];
  rows.forEach((row, index) => { if (index && row.close !== rows[index - 1].close) obv += row.volume * Math.sign(row.close - rows[index - 1].close); if (index) { const range = row.high - row.low; adl += range > 0 ? row.volume * ((row.close - row.low) - (row.high - row.close)) / range : 0; } obvs.push(obv); adls.push(adl); });
  const obvSignal = signal(obvs), adlSignal = signal(adls);
  return { obv: obvs.at(-1) ?? null, obvSignal: obvSignal ?? 0, adl: adls.at(-1) ?? null, adlSignal: adlSignal ?? 0, obvAboveSignal: (obvs.at(-1) ?? 0) > (obvSignal ?? 0), adlAboveSignal: (adls.at(-1) ?? 0) > (adlSignal ?? 0) };
};
export const latestCompletedDailyDate = (groups: Iterable<{ D: Candle[] }>) => [...groups].flatMap((item) => item.D.map((row) => row.date)).sort().at(-1) ?? null;

export async function recommendMultiTimeframe(market: "KR" | "US", mode: Mode = "all", limit = 30) {
  const resultLimit = Math.max(1, Math.min(Math.trunc(limit) || 30, 100));
  const dailyCandidateLimit = resultLimit;
  const dailyHistoryBars = mode === "scalp" ? 35 : 140;
  const candlesTable = market === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
  const universeTable = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
  const db = getDb();
  const eligibility = await queryEligibleUniverse(db, market);
  const scopes = { rows: eligibility.rows };
  const marketCaps = market === "KR" ? await loadKrMarketCapSnapshots(scopes.rows as Array<{ market: string; code: string }>) : new Map<string, number | null>();
  const completedDailyFilter = mode === "scalp" ? `AND c.candle_date < to_char((CURRENT_TIMESTAMP AT TIME ZONE '${market === "KR" ? "Asia/Seoul" : "America/New_York"}')::date, 'YYYYMMDD')` : "";
  const candidateUniverseScopes = mode === "scalp" && market === "KR"
    ? scopes.rows.filter((scope) => meetsKrMarketCapFloorKrw(marketCaps.get(`${scope.market}:${scope.code}`) ?? null))
    : scopes.rows;
  let candidateScopeRows = scopes.rows;
  let latestDailyDateFromDatabase: string | null = null;
  if (mode === "scalp") {
    candidateScopeRows = [];
    if (candidateUniverseScopes.length) {
      const eligiblePairs = sql.join(candidateUniverseScopes.map((scope) => sql`(${scope.market}, ${scope.code})`), sql`, `);
      const candidateSelection = await db.execute(sql`WITH eligible (market, code) AS (VALUES ${eligiblePairs}), latest_daily AS (SELECT MAX(latest.candle_date) AS "latestDailyDate" FROM eligible e CROSS JOIN LATERAL (SELECT c.candle_date FROM ${sql.raw(candlesTable)} c WHERE c.market = e.market AND c.code = e.code AND c.timeframe = 'D' ${sql.raw(completedDailyFilter)} AND ${sql.raw(validDailyCandleSql("c"))} ORDER BY c.candle_date DESC LIMIT 1) latest), recent_intraday AS (SELECT e.market, e.code, latest.observed_at AS "latestObservedAt" FROM eligible e CROSS JOIN LATERAL (SELECT i.observed_at FROM intraday_turnover_observations i WHERE i.market = e.market AND i.code = e.code AND i.observed_at >= NOW() - INTERVAL '30 days' AND i.price > 0 ORDER BY i.observed_at DESC LIMIT 1) latest ORDER BY latest.observed_at DESC, e.code ASC LIMIT ${resultLimit}) SELECT candidate.market, candidate.code, candidate."latestObservedAt", latest_daily."latestDailyDate" FROM latest_daily LEFT JOIN recent_intraday candidate ON true ORDER BY candidate."latestObservedAt" DESC NULLS LAST, candidate.code`);
      const candidateRows = candidateSelection.rows as Array<{ market: string | null; code: string | null; latestDailyDate: string | null }>;
      latestDailyDateFromDatabase = candidateRows[0]?.latestDailyDate == null ? null : String(candidateRows[0].latestDailyDate);
      const selectedKeys = new Set(candidateRows.filter((row) => row.market != null && row.code != null).map((row) => `${row.market}:${row.code}`));
      candidateScopeRows = candidateUniverseScopes.filter((scope) => selectedKeys.has(`${scope.market}:${scope.code}`));
    }
  }
  const dailyCandleSelection = `(SELECT c.market, c.code, c.timeframe, c.candle_date AS date, c.open, c.high, c.low, c.close, c.volume, c.fetched_at AS "updatedAt" FROM ${candlesTable} c WHERE c.market = u.market AND c.code = u.code AND c.timeframe = 'D' ${completedDailyFilter} AND ${validDailyCandleSql("c")} ORDER BY c.candle_date DESC LIMIT ${dailyHistoryBars})`;
  const otherCandleSelections = mode === "scalp" ? "" : `UNION ALL (SELECT c.market, c.code, c.timeframe, c.candle_date AS date, c.open, c.high, c.low, c.close, c.volume, c.fetched_at AS "updatedAt" FROM ${candlesTable} c WHERE c.market = u.market AND c.code = u.code AND c.timeframe = 'W' AND ${validDailyCandleSql("c")} ORDER BY c.candle_date DESC LIMIT 30) UNION ALL (SELECT c.market, c.code, c.timeframe, c.candle_date AS date, c.open, c.high, c.low, c.close, c.volume, c.fetched_at AS "updatedAt" FROM ${candlesTable} c WHERE c.market = u.market AND c.code = u.code AND c.timeframe = 'M' AND ${validDailyCandleSql("c")} ORDER BY c.candle_date DESC LIMIT 30)`;
  const candidateScopeFilter = mode === "scalp" && candidateScopeRows.length
    ? sql`AND (u.market, u.code) IN (${sql.join(candidateScopeRows.map((scope) => sql`(${scope.market}, ${scope.code})`), sql`, `)})`
    : sql.empty();
  const universeEligibilityFilter = market === "KR"
    ? sql.raw("AND COALESCE(u.is_suspended, false) = false AND COALESCE(u.trading_halt_code, '') NOT IN ('Y','1') AND COALESCE(u.liquidation_code, '') NOT IN ('Y','1') AND COALESCE(u.managed_issue_code, '') <> 'Y'")
    : sql.raw("AND COALESCE(u.is_etf, false) = false AND COALESCE(u.is_warrant, false) = false AND COALESCE(u.is_derivative, false) = false AND COALESCE(u.is_dr, false) = false AND COALESCE(u.is_leveraged, false) = false AND COALESCE(u.is_inverse, false) = false");
  const candles = mode === "scalp" && candidateScopeRows.length === 0
    ? { rows: [] as Record<string, unknown>[] }
    : await db.execute(sql`SELECT c.market, c.code, c.timeframe, c.date, c.open, c.high, c.low, c.close, c.volume, c."updatedAt" FROM ${sql.raw(universeTable)} u CROSS JOIN LATERAL (${sql.raw(dailyCandleSelection)} ${sql.raw(otherCandleSelections)}) c WHERE u.enabled = true AND u.daily_active = true AND u.instrument_type = 'COMMON_STOCK' ${universeEligibilityFilter} ${candidateScopeFilter} ORDER BY c.market, c.code, c.timeframe, c.date`);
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
  const grouped = new Map<string, { D: Candle[]; W: Candle[]; M: Candle[] }>();
  for (const row of candles.rows as any[]) { const key = `${row.market}:${row.code}`; const item = grouped.get(key) ?? { D: [], W: [], M: [] }; item[row.timeframe as "D" | "W" | "M"].push({ date: String(row.date), open: Number(row.open ?? row.close), high: Number(row.high ?? row.close), low: Number(row.low ?? row.close), close: Number(row.close), volume: Number(row.volume ?? 0), updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null }); grouped.set(key, item); }
  const latestDailyDate = latestDailyDateFromDatabase ?? latestCompletedDailyDate(grouped.values());
  let insufficientTimeframeDataCount = 0;
  let staleDailyDateCount = 0;
  let invalidLatestVolumeCount = 0;
  const dailyResults = (candidateScopeRows as any[])
    .map((scope) => {
      const g = grouped.get(`${scope.market}:${scope.code}`);
      if (!g || g.D.length < 20 || (mode !== "scalp" && (g.W.length < 20 || g.M.length < 20))) { insufficientTimeframeDataCount += 1; return null; }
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
      const dayTrade = evaluateDayTradeSignal(d, { minRvol: 1 });
      if (mode === "scalp" && !dayTrade.qualifies) return null;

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
    .sort((a: any, b: any) => b.score - a.score)
    .slice(0, dailyCandidateLimit);
  let insufficientSixtyMinuteDataCount = 0;
  let rejectedSixtyMinuteCount = 0;
  let staleSixtyMinuteDataCount = 0;
  const sixtyMinuteByCode = new Map<string, ReturnType<typeof evaluateSixtyMinuteEma10>>();
  if (mode === "scalp" && dailyResults.length) {
    const pairs = sql.join(dailyResults.map((result: any) => sql`(${result.market}, ${result.code})`), sql`, `);
    const timeZone = market === "KR" ? "Asia/Seoul" : "America/New_York";
    const observed = await db.execute(sql`SELECT market, code, session_date AS date, to_char(bucket_at AT TIME ZONE ${timeZone}, 'HH24MI') AS "localTime", price, observed_at AS "updatedAt" FROM intraday_turnover_observations WHERE (market, code) IN (${pairs}) AND observed_at >= NOW() - INTERVAL '30 days' AND price > 0 ORDER BY market, code, session_date, bucket_at`);
    const observationsByCode = new Map<string, IntradayPriceObservation[]>();
    for (const row of observed.rows as any[]) {
      const key = `${row.market}:${row.code}`;
      const values = observationsByCode.get(key) ?? [];
      values.push({ date: String(row.date), localTime: String(row.localTime), price: Number(row.price), updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null });
      observationsByCode.set(key, values);
    }
    const nowParts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).reduce<Record<string, string>>((parts, part) => { parts[part.type] = part.value; return parts; }, {});
    const sessionDateNow = `${nowParts.year}${nowParts.month}${nowParts.day}`;
    const localMinuteNow = Number(nowParts.hour) * 60 + Number(nowParts.minute);
    for (const result of dailyResults as any[]) {
      const candles60m = aggregateSixtyMinuteBars({ market, observations: observationsByCode.get(`${result.market}:${result.code}`) ?? [], sessionDateNow, localMinuteNow });
      const evaluated = evaluateSixtyMinuteEma10(candles60m);
      const stale = evaluated.qualifies && evaluated.signalDate != null && evaluated.signalDate < result.latest.date;
      const confirmation = stale ? { ...evaluated, qualifies: false, status: "STALE_DATA" as const } : evaluated;
      sixtyMinuteByCode.set(`${result.market}:${result.code}`, confirmation);
      if (confirmation.status === "INSUFFICIENT_HISTORY") insufficientSixtyMinuteDataCount += 1;
      else if (confirmation.status === "STALE_DATA") staleSixtyMinuteDataCount += 1;
      else if (!confirmation.qualifies) rejectedSixtyMinuteCount += 1;
    }
  }
  const confirmedResults = mode === "scalp" ? dailyResults.filter((result: any) => sixtyMinuteByCode.get(`${result.market}:${result.code}`)?.qualifies).map((result: any) => {
    const confirmation = sixtyMinuteByCode.get(`${result.market}:${result.code}`)!;
    return {
      ...result,
      sixtyMinute: confirmation,
      timeframeMeta: { ...result.timeframeMeta, sixtyMinute: { date: confirmation.signalDate, time: confirmation.signalTime, timezone: market === "KR" ? "Asia/Seoul" : "America/New_York", updatedAt: confirmation.dataUpdatedAt, period: 10, averageType: "EMA", intervalMinutes: 60, bars: confirmation.usedBars.map((bar) => ({ date: bar.date, time: bar.time, close: bar.close, updatedAt: bar.updatedAt, observationCount: bar.observationCount })) } },
      reasons: [...result.reasons, "60분봉 종가가 EMA(10) 이상"],
    };
  }) : dailyResults;
  const results = confirmedResults.slice(0, resultLimit);
  const generatedAt = new Date().toISOString();
  const policy = { source: "*_instrument_universe_candles + intraday_turnover_observations", timeframes: mode === "scalp" ? ["D", "60m"] : ["D", "W", "M"], dailyHistoryBars, sixtyMinuteGate: mode === "scalp" ? { condition: "latest completed 60-minute close >= EMA(10)", minimumBars: 10, minimumObservedMinutesPerBar: 45, emaHistory: "all complete 60-minute bars in the retained 30-day window", failClosed: true } : null, dailyCandidateLimit, candidateSelection: mode === "scalp" ? "most recently updated eligible COMMON_STOCK with positive intraday observations in the retained 30-day window; capped at the requested limit before daily history retrieval" : null, candidateUniverseCount: mode === "scalp" ? candidateUniverseScopes.length : null, candidateScopeCount: mode === "scalp" ? candidateScopeRows.length : null, maxResults: 100, eligibility: "official COMMON_STOCK/product/status filter", marketCapFloorKrw: market === "KR" ? { minimumExclusive: 30_000_000_000, unknownOrStale: "excluded", maxSnapshotAgeHours: KR_MARKET_CAP_MAX_AGE_HOURS } : null, disclaimer: "기술적 조건 기반 후보이며 투자 수익을 보장하지 않음" };
  const insufficientDataCount = insufficientTimeframeDataCount + staleDailyDateCount + invalidLatestVolumeCount + insufficientSixtyMinuteDataCount + staleSixtyMinuteDataCount;
  const eligibleInstrumentCount = scopes.rows.length;
  const dataComplete = eligibleInstrumentCount > 0 && (mode !== "scalp" || candidateScopeRows.length > 0) && insufficientDataCount === 0;
  const status = !eligibleInstrumentCount ? "FAILED" : dataComplete ? "COMPLETED" : "PARTIAL";
  const output = { ok: dataComplete, status, market, mode, instrumentCount: eligibleInstrumentCount, analyzedCount: dailyResults.length, insufficientDataCount, insufficientTimeframeDataCount, staleDailyDateCount, invalidLatestVolumeCount, insufficientSixtyMinuteDataCount, staleSixtyMinuteDataCount, rejectedSixtyMinuteCount, qualifiedCount: results.length, latestDailyDate, tickers: results.map((result: any) => result.code).join(","), results, policy, responseMeta: { generatedAt, generatedAtTimeZone: "Asia/Seoul", dataSource: mode === "scalp" ? "DB_DAILY_CACHE+DB_INTRADAY_OBSERVATIONS" : "DB_CACHE_ONLY", signalBasis: mode === "scalp" ? "latest completed daily signal plus latest completed fully observed 60-minute close >= EMA(10); see timeframeMeta.sixtyMinute" : "latest completed daily candle only; next session open required", executionKey: `technical-entry-analysis:${market}:${mode}`, cacheUpdated: dataComplete } };
  if (dataComplete) await writeKisCache(`technical-entry-analysis:${market}:${mode}`, output);
  return output;
}
