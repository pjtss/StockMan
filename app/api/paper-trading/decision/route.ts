import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";
import { US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL } from "@/lib/us-depositary-receipt-classification";
import { validDailyCandleSql } from "@/lib/candle-sql-quality";
import { loadKrMarketCapSnapshots, meetsKrMarketCapFloorKrw } from "@/lib/kr-market-cap";
import { evaluatePaperTradingDecision, preparePaperIntradayData, type PaperDailyCandle, type StoredPaperIntradayObservation } from "@/lib/paper-trading-decision";
import { safeErrorMetadata } from "@/lib/error-diagnostics";
import { fetchPaperCurrentQuote } from "@/lib/paper-trading-current-quote";
import { isDomesticScannerOpen, isUsScannerOpen } from "@/lib/scanner-hours";
import { fetchPaperIntradayObservations } from "@/lib/paper-trading-intraday-source";

export const dynamic = "force-dynamic";

function marketClock(timeZone: string, now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).reduce<Record<string, string>>((result, part) => { result[part.type] = part.value; return result; }, {});
  return { sessionDate: `${parts.year}${parts.month}${parts.day}`, localMinute: Number(parts.hour) * 60 + Number(parts.minute) };
}

type CandleRow = { date: string; open: number | string; high: number | string; low: number | string; close: number | string; volume: number | string; updated_at: Date | string | null };
type MinuteRow = { date: string; local_time: string; price: number | string; volume: number | string | null; source_at: Date | string; updated_at: Date | string | null };

export async function GET(request: Request) {
  const checkedAt = new Date();
  const params = new URL(request.url).searchParams;
  const market = params.get("market")?.trim().toUpperCase() ?? "";
  const code = params.get("code")?.trim().toUpperCase() ?? "";
  if (!["KR", "US"].includes(market) || (market === "KR" ? !/^\d{6}$/.test(code) : !/^[A-Z][A-Z0-9.-]{0,14}$/.test(code))) {
    return NextResponse.json({ ok: false, error: "INVALID_MARKET_OR_CODE" }, { status: 400 });
  }
  const region = market as "KR" | "US";
  const universe = region === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
  const candlesTable = region === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
  const timeZone = region === "KR" ? "Asia/Seoul" : "America/New_York";
  const marketScope = region === "KR" ? "u.market IN ('KOSPI','KOSDAQ')" : "u.market IN ('NAS','NYS','AMS')";
  const eligibility = region === "KR"
    ? commonStockEligibilitySql("KR", "u", { requireDailyActive: false })
    : `${commonStockEligibilitySql("US", "u", { requireDailyActive: false })} AND ${US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL}`;

  try {
    const pool = getPool();
    const instrument = await pool.query<{ market: string; code: string; name: string }>(
      `SELECT u.market,u.code,u.name FROM ${universe} u WHERE ${marketScope} AND UPPER(u.code)=UPPER($1) AND ${eligibility} ORDER BY u.market LIMIT 2`, [code],
    );
    if (instrument.rows.length !== 1) return NextResponse.json({ ok: false, error: instrument.rows.length ? "AMBIGUOUS_INSTRUMENT" : "INSTRUMENT_NOT_ELIGIBLE" }, { status: instrument.rows.length ? 409 : 422 });
    const item = instrument.rows[0];
    let marketCap: number | null = null;
    if (region === "KR") {
      const caps = await loadKrMarketCapSnapshots([{ market: item.market, code: item.code }]);
      marketCap = caps.get(`${item.market}:${item.code}`) ?? null;
      if (!meetsKrMarketCapFloorKrw(marketCap)) return NextResponse.json({ ok: false, error: "KR_MARKET_CAP_UNAVAILABLE_OR_BELOW_FLOOR", marketCapFloorKrw: 30_000_000_000 }, { status: 422 });
    }
    const clock = marketClock(timeZone, checkedAt);
    const dailyRows = await pool.query<CandleRow>(
      `WITH ranked AS (SELECT c.candle_date AS date,c.open,c.high,c.low,c.close,c.volume,c.fetched_at AS updated_at, ROW_NUMBER() OVER (PARTITION BY c.candle_date ORDER BY c.fetched_at DESC) rn FROM ${candlesTable} c WHERE c.market=$1 AND c.code=$2 AND c.timeframe='D' AND c.candle_date < $3 AND ${validDailyCandleSql("c")}) SELECT date,open,high,low,close,volume,updated_at FROM ranked WHERE rn=1 ORDER BY date DESC LIMIT 140`,
      [item.market, item.code, clock.sessionDate],
    );
    const daily: PaperDailyCandle[] = dailyRows.rows.reverse().map((row) => ({ date: String(row.date), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume), updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null }));

    const observationRows = await pool.query<MinuteRow>(
      `SELECT i.session_date AS date,to_char(i.bucket_at AT TIME ZONE '${timeZone}','HH24MI') AS local_time,i.price,i.volume,i.bucket_at AS source_at,i.observed_at AS updated_at FROM intraday_turnover_observations i WHERE i.market=$1 AND i.code=$2 AND i.observed_at >= NOW()-INTERVAL '30 days' AND i.price>0 ORDER BY i.session_date,i.bucket_at`,
      [item.market, item.code],
    );
    const storedObservations = observationRows.rows.map((row) => ({ date: String(row.date), localTime: String(row.local_time), price: Number(row.price), volume: row.volume == null ? null : Number(row.volume), sourceAt: new Date(row.source_at).toISOString(), updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null }));
    const marketOpen = region === "KR" ? await isDomesticScannerOpen(checkedAt) : await isUsScannerOpen(checkedAt);
    const [liveQuote, liveMinuteObservations] = marketOpen
      ? await Promise.all([
          fetchPaperCurrentQuote({ market: region, code: item.code, exchange: item.market }).catch(() => null),
          fetchPaperIntradayObservations({ market: region, code: item.code, exchange: item.market }).catch(() => []),
        ])
      : [null, []];
    const observationsByMinute = new Map<string, StoredPaperIntradayObservation>(storedObservations.map((observation) => [`${observation.date}:${observation.localTime}`, observation]));
    for (const observation of liveMinuteObservations) {
      const key = `${observation.date}:${observation.localTime}`;
      const previous = observationsByMinute.get(key);
      if (!previous || Date.parse(observation.sourceAt) >= Date.parse(previous.sourceAt)) observationsByMinute.set(key, observation);
    }
    const intraday = preparePaperIntradayData({ market: region, observations: [...observationsByMinute.values()], now: checkedAt });
    const currentPrice = liveQuote
      ? { price: liveQuote.price, sourceAt: liveQuote.receivedAt, updatedAt: null, timestampBasis: liveQuote.timestampBasis, volume: liveQuote.volume, cumulativeTradingValue: liveQuote.cumulativeTradingValue }
      : intraday.currentPrice;
    const evaluatedAt = new Date();
    const decision = evaluatePaperTradingDecision({ dailyCandles: daily, hourlyCandles: intraday.hourlyCandles, currentPrice, now: evaluatedAt });
    const sources = [liveQuote ? "KIS_CURRENT_PRICE" : null, liveMinuteObservations.length ? "KIS_MINUTE_BARS" : null, "OPERATING_DB_CACHE"].filter(Boolean);
    return NextResponse.json({ ok: true, source: sources.join("+"), checkedAt: evaluatedAt.toISOString(), instrument: { ...item, marketCapKrw: marketCap }, timeZone, quote: liveQuote ? { currency: liveQuote.currency, timestampBasis: liveQuote.timestampBasis, receivedAt: liveQuote.receivedAt } : null, intradayData: { liveObservationCount: liveMinuteObservations.length, source: liveMinuteObservations.length ? "KIS_MINUTE_BARS+OPERATING_DB_CACHE" : "OPERATING_DB_CACHE" }, decision, orderSubmissionEnabled: false }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ ok: false, checkedAt: checkedAt.toISOString(), error: safeErrorMetadata(error).errorCode }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
