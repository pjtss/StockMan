import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { queryEligibleUniverse, eligibilityPolicy } from "@/lib/instrument-eligibility";
import { validDailyCandleSql } from "@/lib/candle-sql-quality";
import { KR_MARKET_CAP_MAX_AGE_HOURS, loadKrMarketCapSnapshots, meetsKrMarketCapFloorKrw } from "@/lib/kr-market-cap";
import { calculateMultiTimeframeBbWindow } from "@/lib/multi-timeframe-bb-window";
import { normalizeCandleFetchedAt, type RawFetchedAt } from "@/lib/multi-timeframe-candle-metadata";
import { groupMultiTimeframeCandleRows } from "@/lib/multi-timeframe-candle-grouping";

type Candle = { date: string; high: number; low: number; close: number; fetchedAt: RawFetchedAt };
type Scope = { market: string; code: string; name: string };
// 최신 저장 캔들(진행 중인 일·주·월봉 포함)을 판정에 사용한다.
const completed = (rows: Candle[], _tf: string) => rows;

export type MultiTimeframeBbMode = "pullback" | "all-middle-above";

export async function scanMultiTimeframeBbPullback(market: "KR" | "US", mode: MultiTimeframeBbMode = "pullback") {
  const u = market === "US" ? "us_common_stock_universe" : "kr_common_stock_universe"; const c = market === "US" ? "us_instrument_universe_candles" : "kr_instrument_universe_candles";
  const eligibility = await queryEligibleUniverse(getDb(), market);
  const scopes = { rows: eligibility.rows };
  const marketCaps = market === "KR" ? await loadKrMarketCapSnapshots(scopes.rows as Scope[]) : new Map<string, number | null>();
  const marketCapEligibleScopes = market === "KR" ? (scopes.rows as Scope[]).filter((scope) => meetsKrMarketCapFloorKrw(marketCaps.get(`${scope.market}:${scope.code}`) ?? null)) : scopes.rows as Scope[];
  const candles = await getDb().execute(sql.raw(`
    SELECT universe.market, universe.code, lane.timeframe, candles.candle_date AS date,
           candles.high, candles.low, candles.close, candles.fetched_at AS "fetchedAt"
    FROM ${u} universe
    CROSS JOIN (VALUES ('D', ${mode === "pullback" ? 21 : 20}), ('W', 20), ('M', 20)) lane(timeframe, candle_limit)
    CROSS JOIN LATERAL (
      SELECT candles.candle_date, candles.high, candles.low, candles.close, candles.fetched_at
      FROM ${c} candles
      WHERE candles.market = universe.market AND candles.code = universe.code
        AND candles.timeframe = lane.timeframe AND ${validDailyCandleSql("candles")}
      ORDER BY candles.candle_date DESC
      LIMIT lane.candle_limit
    ) candles
    WHERE universe.enabled = true AND universe.instrument_type = 'COMMON_STOCK'
      ${market === "KR" ? "AND COALESCE(universe.is_suspended, false) = false AND COALESCE(universe.trading_halt_code, '') NOT IN ('Y','1') AND COALESCE(universe.liquidation_code, '') NOT IN ('Y','1') AND COALESCE(universe.managed_issue_code, '') <> 'Y'" : "AND COALESCE(universe.is_etf, false) = false AND COALESCE(universe.is_warrant, false) = false AND COALESCE(universe.is_derivative, false) = false AND COALESCE(universe.is_dr, false) = false AND COALESCE(universe.is_leveraged, false) = false AND COALESCE(universe.is_inverse, false) = false"}
    ORDER BY universe.market, universe.code, lane.timeframe, candles.candle_date`));
  const map = groupMultiTimeframeCandleRows(candles.rows as Array<{ market: string; code: string; timeframe: "D" | "W" | "M"; date: unknown; high: unknown; low: unknown; close: unknown; fetchedAt?: RawFetchedAt }>, (r) => ({ date: String(r.date), high: Number(r.high), low: Number(r.low), close: Number(r.close), fetchedAt: r.fetchedAt ?? null }));
  const qualified = marketCapEligibleScopes.map((s) => { const g = map.get(s.market)?.get(s.code); if (!g) return null; const d = completed(g.D, "D"), w = completed(g.W, "W"), m = completed(g.M, "M"); const db = calculateMultiTimeframeBbWindow(d), wb = calculateMultiTimeframeBbWindow(w), mb = calculateMultiTimeframeBbWindow(m), last = d.at(-1), previous = d.at(-2), wLast = w.at(-1), mLast = m.at(-1); if (!last || !wLast || !mLast || !db || !wb || !mb) return null; const weeklyMiddleToUpper = wLast.close >= wb.middle && wLast.close <= wb.upper; const monthlyMiddleToUpper = mLast.close >= mb.middle && mLast.close <= mb.upper; const dailyAtOrBelowMiddle = last.close <= db.middle; const previousDb = mode === "pullback" && previous ? calculateMultiTimeframeBbWindow(d, d.length - 1) : null; const dailyLowerTouch = last.close <= db.lower || Boolean(previous && previousDb && previous.close <= previousDb.lower); const matches = mode === "all-middle-above" ? last.close >= db.middle && wLast.close >= wb.middle && mLast.close >= mb.middle : weeklyMiddleToUpper && monthlyMiddleToUpper && dailyAtOrBelowMiddle && dailyLowerTouch; if (!matches) return null; return { market: s.market, code: s.code, name: s.name, marketCap: market === "KR" ? marketCaps.get(`${s.market}:${s.code}`) ?? null : null, daily: { date: last.date, updatedAt: normalizeCandleFetchedAt(last.fetchedAt), close: last.close, bbMiddle: db.middle, bbLower: db.lower, atOrAboveMiddle: last.close >= db.middle, lowerTouch: last.close <= db.lower, lowerTouchDate: last.close <= db.lower ? last.date : previous?.date ?? null }, weekly: { date: wLast.date, updatedAt: normalizeCandleFetchedAt(wLast.fetchedAt), close: wLast.close, bbMiddle: wb.middle, bbUpper: wb.upper, middleToUpper: weeklyMiddleToUpper }, monthly: { date: mLast.date, updatedAt: normalizeCandleFetchedAt(mLast.fetchedAt), close: mLast.close, bbMiddle: mb.middle, bbUpper: mb.upper, middleToUpper: monthlyMiddleToUpper } }; }).filter(Boolean);
  return { ok: true, market, mode, instrumentCount: scopes.rows.length, marketCapEligibleCount: marketCapEligibleScopes.length, qualifiedCount: qualified.length, qualified, policy: { completedCandlesOnly: false, marketCapFloorKrwExclusive: market === "KR" ? 30_000_000_000 : null, marketCapSnapshotMaxAgeHours: market === "KR" ? KR_MARKET_CAP_MAX_AGE_HOURS : null, unknownOrStaleMarketCap: market === "KR" ? "excluded" : null, weeklyMonthly: mode === "all-middle-above" ? "latest close at or above BB middle" : "latest close between BB middle and BB upper", daily: mode === "all-middle-above" ? "latest close at or above BB middle" : "latest close <= BB middle AND latest or immediately preceding close touched/broke below its BB lower band", indicators: "BB position only; latest cached close is used as current/last traded price", eligibility: market === "KR" ? eligibilityPolicy.kr : eligibilityPolicy.us } };
}
