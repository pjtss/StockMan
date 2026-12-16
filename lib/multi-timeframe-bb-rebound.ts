import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { commonStockEligibilitySql, queryEligibleUniverse } from "@/lib/instrument-eligibility";
import { validDailyCandleSql } from "@/lib/candle-sql-quality";
import { KR_MARKET_CAP_MAX_AGE_HOURS, loadKrMarketCapSnapshots, meetsKrMarketCapFloorKrw } from "@/lib/kr-market-cap";
import { calculateLatestFlowEmaSignals } from "@/lib/multi-timeframe-bb-flow";
import { calculateMultiTimeframeBbWindow } from "@/lib/multi-timeframe-bb-window";
import { calculateLatestDailyRvol } from "@/lib/multi-timeframe-bb-rvol";
import { normalizeCandleFetchedAt, type RawFetchedAt } from "@/lib/multi-timeframe-candle-metadata";
import { groupMultiTimeframeCandleRows } from "@/lib/multi-timeframe-candle-grouping";
import { collectRankedResults } from "@/lib/multi-timeframe-bb-ranking";

type Candle = { date: string; open: number; high: number; low: number; close: number; volume: number; fetchedAt: RawFetchedAt };
type Scope = { market: string; code: string; name: string };

export async function scanMultiTimeframeBbRebound(market: "KR" | "US", limit = 30) {
  const candlesTable = market === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
  const universeTable = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
  const db = getDb();
  const eligibility = await queryEligibleUniverse(db, market);
  const scopes = { rows: eligibility.rows };
  const marketCaps = market === "KR" ? await loadKrMarketCapSnapshots(scopes.rows as Scope[]) : new Map<string, number | null>();
  const marketCapEligibleScopes = market === "KR" ? (scopes.rows as Scope[]).filter((scope) => meetsKrMarketCapFloorKrw(marketCaps.get(`${scope.market}:${scope.code}`) ?? null)) : scopes.rows as any[];
  const rows = await db.execute(sql.raw(`SELECT c.market, c.code, c.timeframe, c.candle_date AS date, c.open, c.high, c.low, c.close, c.volume, c.fetched_at AS "fetchedAt" FROM ${candlesTable} c JOIN ${universeTable} u ON u.market = c.market AND u.code = c.code WHERE c.timeframe IN ('D','W','M') AND ${validDailyCandleSql("c")} AND ${commonStockEligibilitySql(market, "u")} ORDER BY c.market, c.code, c.timeframe, c.candle_date`));
  const grouped = groupMultiTimeframeCandleRows(rows.rows as Array<{ market: string; code: string; timeframe: "D" | "W" | "M"; date: unknown; open: unknown; high: unknown; low: unknown; close: unknown; volume: unknown; fetchedAt?: RawFetchedAt }>, (r) => ({ date: String(r.date), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume), fetchedAt: r.fetchedAt ?? null }));
  const results = collectRankedResults(marketCapEligibleScopes, (s) => {
    const g = grouped.get(s.market)?.get(s.code);
    if (!g || g.D.length < 22 || g.W.length < 20 || g.M.length < 20) return null;
    const d = g.D, w = g.W, m = g.M;
    const db = calculateMultiTimeframeBbWindow(d), wb = calculateMultiTimeframeBbWindow(w), mb = calculateMultiTimeframeBbWindow(m);
    if (!db || !wb || !mb) return null;
    const latest = d.at(-1)!, previous = d.at(-2)!;
    const previousBand = calculateMultiTimeframeBbWindow(d, d.length - 1);
    const touchedPreviously = Boolean(previousBand && previous.close <= previousBand.lower);
    const bullishRebound = latest.close > latest.open && latest.close >= db.lower;
    const currentRvol = calculateLatestDailyRvol(d);
    const flow = calculateLatestFlowEmaSignals(d);
    const obvSignalRising = (flow.obvSignal ?? 0) > (flow.previousObvSignal ?? 0);
    const adlSignalRising = (flow.adlSignal ?? 0) > (flow.previousAdlSignal ?? 0);
    if (!touchedPreviously || !bullishRebound || currentRvol < 1.5 || !obvSignalRising || !adlSignalRising || w.at(-1)!.close < wb.middle || m.at(-1)!.close < mb.middle) return null;
    return {
      market: s.market,
      code: s.code,
      name: s.name,
      marketCap: market === "KR" ? marketCaps.get(`${s.market}:${s.code}`) ?? null : null,
      latest: { date: latest.date, updatedAt: normalizeCandleFetchedAt(latest.fetchedAt), open: latest.open, close: latest.close, volume: latest.volume },
      daily: { middle: db.middle, lower: db.lower, touchedDate: previous.date, reboundCandle: true as const, lowerBandRecovered: true as const },
      weekly: { date: w.at(-1)!.date, updatedAt: normalizeCandleFetchedAt(w.at(-1)!.fetchedAt), close: w.at(-1)!.close, middle: wb.middle },
      monthly: { date: m.at(-1)!.date, updatedAt: normalizeCandleFetchedAt(m.at(-1)!.fetchedAt), close: m.at(-1)!.close, middle: mb.middle },
      signals: { obvSignal: flow.obvSignal, previousObvSignal: flow.previousObvSignal, adlSignal: flow.adlSignal, previousAdlSignal: flow.previousAdlSignal, obvSignalRising, adlSignalRising },
      rvol: { current: currentRvol, minimum: 1.5 as const },
    };
  }, (a, b) => b.rvol.current - a.rvol.current, Math.max(1, Math.min(limit, 100)));
  return { ok: true, market, instrumentCount: scopes.rows.length, marketCapEligibleCount: marketCapEligibleScopes.length, qualifiedCount: results.length, results, policy: { daily: "직전 일봉 BB 하단 터치 후 최신 일봉 양봉·하단선 회복", weeklyMonthly: "BB 중단선 이상", obvAdl: "OBV·ADL Signal 상승", rvol: "최신 반등봉 RVOL 1.5x 이상", marketCapFloorKrwExclusive: market === "KR" ? 30_000_000_000 : null, marketCapSnapshotMaxAgeHours: market === "KR" ? KR_MARKET_CAP_MAX_AGE_HOURS : null, unknownOrStaleMarketCap: market === "KR" ? "excluded" : null, eligibility: "official COMMON_STOCK/product/status filter", compatibilityFallback: eligibility.compatibilityFallback } };
}
