import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";
import { aggregateSixtyMinuteBars, evaluateSixtyMinuteEma10, type IntradayPriceObservation } from "@/lib/daytrade-60m-confirmation";
import { calculateDailyRvol, type DailyVolumeCandle } from "@/lib/intraday-rvol-ema10";
import { safeErrorMetadata } from "@/lib/error-diagnostics";

export const dynamic = "force-dynamic";

type ObservationRow = { market: string; code: string; name: string; date: string; local_time: string; price: number | string; volume: number | string | null; updated_at: Date | string | null; daily_date: string; daily_volume: number | string; daily_updated_at: Date | string | null };

function marketClock(timeZone: string, now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).reduce<Record<string, string>>((result, part) => { result[part.type] = part.value; return result; }, {});
  return { sessionDate: `${parts.year}${parts.month}${parts.day}`, localMinute: Number(parts.hour) * 60 + Number(parts.minute) };
}

export async function GET(request: Request) {
  const checkedAt = new Date();
  const requestedMarket = new URL(request.url).searchParams.get("market")?.toUpperCase() ?? "ALL";
  if (!["ALL", "KR", "US"].includes(requestedMarket)) return NextResponse.json({ ok: false, error: "INVALID_MARKET", allowed: ["ALL", "KR", "US"] }, { status: 400 });
  const markets = requestedMarket === "KR" ? ["KR"] : requestedMarket === "US" ? ["US"] : ["KR", "US"];
  const results: Array<Record<string, unknown>> = [];
  const coverage: Record<string, number> = {};

  try {
    for (const region of markets as Array<"KR" | "US">) {
      const universe = region === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
      const timeZone = region === "KR" ? "Asia/Seoul" : "America/New_York";
      const krFundamentalJoin = region === "KR" ? `JOIN LATERAL (SELECT market_cap,currency,fetched_at FROM instrument_fundamental_snapshots f WHERE f.market=u.market AND f.code=u.code ORDER BY f.observed_at DESC,f.fetched_at DESC LIMIT 1) f ON true` : "";
      const krCapFilter = region === "KR" ? "AND f.market_cap > 30000000000 AND f.currency='KRW' AND f.fetched_at >= NOW()-INTERVAL '24 hours'" : "";
      const sql = `WITH eligible AS (
        SELECT u.market,u.code,u.name FROM ${universe} u ${krFundamentalJoin}
        WHERE ${commonStockEligibilitySql(region, "u")} ${krCapFilter}
      ), candidates AS (
        SELECT e.market,e.code,e.name,MAX(i.observed_at) AS latest_observed_at
        FROM eligible e JOIN intraday_turnover_observations i ON i.market=e.market AND i.code=e.code
        WHERE i.observed_at >= NOW()-INTERVAL '30 days' AND i.price>0
        GROUP BY e.market,e.code,e.name ORDER BY latest_observed_at DESC,e.code LIMIT 500
      )
      , daily AS (
        SELECT x.market,x.code,daily.candle_date::text AS daily_date,daily.volume AS daily_volume,daily.fetched_at AS daily_updated_at
        FROM candidates x JOIN LATERAL (
          SELECT c.candle_date,c.volume,c.fetched_at FROM ${region === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles"} c
          WHERE c.market=x.market AND c.code=x.code AND c.timeframe='D' AND c.volume >= 0 AND c.close > 0
          ORDER BY c.candle_date DESC LIMIT 21
        ) daily ON true
      )
      SELECT c.market,c.code,c.name,i.session_date AS date,
        to_char(i.bucket_at AT TIME ZONE '${timeZone}','HH24MI') AS local_time,
        i.price,i.volume,i.observed_at AS updated_at,d.daily_date,d.daily_volume,d.daily_updated_at
      FROM candidates c JOIN daily d ON d.market=c.market AND d.code=c.code JOIN intraday_turnover_observations i ON i.market=c.market AND i.code=c.code
      WHERE i.observed_at >= NOW()-INTERVAL '30 days' AND i.price>0
      ORDER BY c.market,c.code,i.session_date,i.bucket_at`;
      const rows = (await getPool().query<ObservationRow>(sql)).rows;
      const grouped = new Map<string, { instrument: { market: string; code: string; name: string }; observations: IntradayPriceObservation[]; dailyCandles: Map<string, DailyVolumeCandle> }>();
      for (const row of rows) {
        const key = `${row.market}:${row.code}`;
        const item = grouped.get(key) ?? { instrument: { market: row.market, code: row.code, name: row.name }, observations: [] as IntradayPriceObservation[], dailyCandles: new Map<string, DailyVolumeCandle>() };
        item.observations.push({ date: String(row.date), localTime: String(row.local_time), price: Number(row.price), volume: row.volume == null ? null : Number(row.volume), updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null });
        item.dailyCandles.set(String(row.daily_date).replace(/\D/g, "").slice(0, 8), { date: String(row.daily_date).replace(/\D/g, "").slice(0, 8), volume: Number(row.daily_volume), updatedAt: row.daily_updated_at ? new Date(row.daily_updated_at).toISOString() : null });
        grouped.set(key, item);
      }
      coverage[region] = grouped.size;
      const clock = marketClock(timeZone, checkedAt);
      for (const { instrument, observations, dailyCandles } of grouped.values()) {
        const bars = aggregateSixtyMinuteBars({ market: region, observations, sessionDateNow: clock.sessionDate, localMinuteNow: clock.localMinute });
        const rvol = calculateDailyRvol([...dailyCandles.values()]);
        if (!rvol || rvol.rvol < 2) continue;
        const confirmation = evaluateSixtyMinuteEma10(bars, 10);
        if (!confirmation.qualifies) continue;
        results.push({ ...instrument, rvol: Number(rvol.rvol.toFixed(4)), rvolTimeframe: "D", dailyVolume: rvol.latest.volume, prior20DailyAverageVolume: Number(rvol.averageVolume.toFixed(2)), dailyCandle: { tradingDate: rvol.latest.date, updatedAt: rvol.latest.updatedAt }, close: confirmation.close, ema10: Number(confirmation.ema10!.toFixed(4)), timeframe: "60m", candle: { tradingDate: confirmation.signalDate, tradingTime: confirmation.signalTime, timeZone, updatedAt: confirmation.dataUpdatedAt }, historyBars: confirmation.candleCount });
      }
    }
    results.sort((a, b) => Number(b.rvol) - Number(a.rvol) || String(a.code).localeCompare(String(b.code)));
    return NextResponse.json({ ok: true, source: "official_common_stock_master_daily_candles_and_intraday_turnover_observations", checkedAt: checkedAt.toISOString(), criteria: { markets, rvol: "latest daily candle volume / average volume of prior 20 daily candles; >= 2", movingAverage: "latest completed 60m close >= EMA10", sessionAlignment: "KR 09:00 / US 09:30 local exchange time; at least 45 observed minutes per complete bar", history: "at least 21 daily candles for RVOL and 10 completed 60m bars for EMA10", marketCapFloor: "KRW 30 billion; KR fundamental snapshot age <= 24h", order: "daily RVOL descending", failClosed: true }, universeCoverage: coverage, candidateCount: results.length, results });
  } catch (error) {
    return NextResponse.json({ ok: false, checkedAt: checkedAt.toISOString(), error: safeErrorMetadata(error).errorCode }, { status: 503 });
  }
}
