import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";
import { aggregateSixtyMinuteBars, evaluateSixtyMinuteEma10, type IntradayPriceObservation } from "@/lib/daytrade-60m-confirmation";
import { calculateIntradayRvol } from "@/lib/intraday-rvol-ema10";
import { safeErrorMetadata } from "@/lib/error-diagnostics";

export const dynamic = "force-dynamic";

type ObservationRow = { market: string; code: string; name: string; date: string; local_time: string; price: number | string; volume: number | string | null; updated_at: Date | string | null };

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
      SELECT c.market,c.code,c.name,i.session_date AS date,
        to_char(i.bucket_at AT TIME ZONE '${timeZone}','HH24MI') AS local_time,
        i.price,i.volume,i.observed_at AS updated_at
      FROM candidates c JOIN intraday_turnover_observations i ON i.market=c.market AND i.code=c.code
      WHERE i.observed_at >= NOW()-INTERVAL '30 days' AND i.price>0
      ORDER BY c.market,c.code,i.session_date,i.bucket_at`;
      const rows = (await getPool().query<ObservationRow>(sql)).rows;
      const grouped = new Map<string, { instrument: { market: string; code: string; name: string }; observations: IntradayPriceObservation[] }>();
      for (const row of rows) {
        const key = `${row.market}:${row.code}`;
        const item = grouped.get(key) ?? { instrument: { market: row.market, code: row.code, name: row.name }, observations: [] };
        item.observations.push({ date: String(row.date), localTime: String(row.local_time), price: Number(row.price), volume: row.volume == null ? null : Number(row.volume), updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null });
        grouped.set(key, item);
      }
      coverage[region] = grouped.size;
      const clock = marketClock(timeZone, checkedAt);
      for (const { instrument, observations } of grouped.values()) {
        const bars = aggregateSixtyMinuteBars({ market: region, observations, sessionDateNow: clock.sessionDate, localMinuteNow: clock.localMinute });
        const rvol = calculateIntradayRvol(bars);
        if (!rvol || rvol.rvol < 2) continue;
        const confirmation = evaluateSixtyMinuteEma10(bars, 11);
        if (!confirmation.qualifies) continue;
        results.push({ ...instrument, rvol: Number(rvol.rvol.toFixed(4)), close: confirmation.close, ema10: Number(confirmation.ema10!.toFixed(4)), timeframe: "60m", candle: { tradingDate: confirmation.signalDate, tradingTime: confirmation.signalTime, timeZone, updatedAt: confirmation.dataUpdatedAt }, latestHourlyVolume: rvol.latest.volume, prior10HourlyAverageVolume: Number(rvol.averageVolume.toFixed(2)), historyBars: confirmation.candleCount });
      }
    }
    results.sort((a, b) => Number(b.rvol) - Number(a.rvol) || String(a.code).localeCompare(String(b.code)));
    return NextResponse.json({ ok: true, source: "official_common_stock_master_and_intraday_turnover_observations", checkedAt: checkedAt.toISOString(), criteria: { markets, rvol: "latest completed 60m volume / average volume of prior 10 completed 60m bars; >= 2", movingAverage: "latest completed 60m close >= EMA10", sessionAlignment: "KR 09:00 / US 09:30 local exchange time; at least 45 observed minutes per complete bar", history: "at least 11 completed 60m bars", marketCapFloor: "KRW 30 billion; KR fundamental snapshot age <= 24h", order: "RVOL descending", failClosed: true }, universeCoverage: coverage, candidateCount: results.length, results });
  } catch (error) {
    return NextResponse.json({ ok: false, checkedAt: checkedAt.toISOString(), error: safeErrorMetadata(error).errorCode }, { status: 503 });
  }
}
