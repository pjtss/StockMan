import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";
import { evaluateSixtyMinuteEma10, selectCompleteStoredSixtyMinuteBars, type StoredHourAggregate } from "@/lib/daytrade-60m-confirmation";
import { calculateDailyRvol, type DailyVolumeCandle } from "@/lib/intraday-rvol-ema10";
import { safeErrorMetadata } from "@/lib/error-diagnostics";

export const dynamic = "force-dynamic";

type ObservationRow = { market: string; code: string; name: string; date: string; time: string; close: number | string; observation_count: number | string; first_minute: number | string; last_minute: number | string; volume: number | string | null; updated_at: Date | string | null };
type DailyRow = { market: string; code: string; date: string; volume: number | string; updated_at: Date | string | null };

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
      const sessionOpen = region === "KR" ? 9 * 60 : 9 * 60 + 30;
      const lastFullHourEnd = region === "KR" ? 15 * 60 : 15 * 60 + 30;
      const clock = marketClock(timeZone, checkedAt);
      const sql = `WITH eligible AS (
        SELECT u.market,u.code,u.name FROM ${universe} u ${krFundamentalJoin}
        WHERE ${commonStockEligibilitySql(region, "u")} ${krCapFilter}
      ), candidates AS (
        SELECT e.market,e.code,e.name,latest.observed_at AS latest_observed_at
        FROM eligible e JOIN LATERAL (
          SELECT i.observed_at FROM intraday_turnover_observations i
          WHERE i.market=e.market AND i.code=e.code AND i.observed_at >= NOW()-INTERVAL '7 days' AND i.price>0
          ORDER BY i.observed_at DESC LIMIT 1
        ) latest ON true
        ORDER BY latest_observed_at DESC,e.code LIMIT 500
      )
      , minute_rows AS (
        SELECT c.market,c.code,c.name,i.session_date AS date,
          (EXTRACT(HOUR FROM i.bucket_at AT TIME ZONE '${timeZone}')::int * 60 + EXTRACT(MINUTE FROM i.bucket_at AT TIME ZONE '${timeZone}')::int) AS local_minute,
          FLOOR(((EXTRACT(HOUR FROM i.bucket_at AT TIME ZONE '${timeZone}')::int * 60 + EXTRACT(MINUTE FROM i.bucket_at AT TIME ZONE '${timeZone}')::int) - $3) / 60.0)::int AS hour_bucket,
          i.price,i.volume,i.observed_at
        FROM candidates c JOIN intraday_turnover_observations i ON i.market=c.market AND i.code=c.code
        WHERE i.observed_at >= NOW()-INTERVAL '7 days' AND i.price>0
      ), session_rows AS (
        SELECT *, $3 + (hour_bucket + 1) * 60 AS hour_end
        FROM minute_rows WHERE hour_bucket BETWEEN 0 AND 5
      )
      SELECT market,code,name,date,
        LPAD((hour_end / 60)::int::text,2,'0') || LPAD((hour_end % 60)::int::text,2,'0') AS time,
        (ARRAY_AGG(price ORDER BY local_minute DESC))[1] AS close,
        COUNT(*)::int AS observation_count,MIN(local_minute)::int AS first_minute,MAX(local_minute)::int AS last_minute,
        CASE WHEN COUNT(volume)=COUNT(*) THEN SUM(volume) ELSE NULL END AS volume,
        MAX(observed_at) AS updated_at
      FROM session_rows
      WHERE hour_end <= $4 AND (date <> $1 OR hour_end <= $2)
      GROUP BY market,code,name,date,hour_bucket,hour_end
      ORDER BY market,code,date,time`;
      const rows = (await getPool().query<ObservationRow>(sql, [clock.sessionDate, clock.localMinute, sessionOpen, lastFullHourEnd])).rows;
      const instrumentKeys = [...new Map(rows.map((row) => [`${row.market}:${row.code}`, { market: row.market, code: row.code }])).values()];
      const dailyTable = region === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
      const dailyRows = instrumentKeys.length === 0 ? [] : (await getPool().query<DailyRow>(
        `WITH requested AS (SELECT * FROM unnest($1::text[],$2::text[]) AS r(market,code)), ranked AS (
          SELECT c.market,c.code,c.candle_date::text AS date,c.volume,c.fetched_at AS updated_at,
            ROW_NUMBER() OVER (PARTITION BY c.market,c.code ORDER BY c.candle_date DESC) AS rn
          FROM requested r JOIN ${dailyTable} c ON c.market=r.market AND c.code=r.code
          WHERE c.timeframe='D' AND c.volume >= 0 AND c.close > 0
        ) SELECT market,code,date,volume,updated_at FROM ranked WHERE rn<=21 ORDER BY market,code,date`,
        [instrumentKeys.map((item) => item.market), instrumentKeys.map((item) => item.code)],
      )).rows;
      const grouped = new Map<string, { instrument: { market: string; code: string; name: string }; hourlyRows: StoredHourAggregate[]; dailyCandles: Map<string, DailyVolumeCandle> }>();
      for (const row of rows) {
        const key = `${row.market}:${row.code}`;
        const item = grouped.get(key) ?? { instrument: { market: row.market, code: row.code, name: row.name }, hourlyRows: [] as StoredHourAggregate[], dailyCandles: new Map<string, DailyVolumeCandle>() };
        item.hourlyRows.push(row);
        grouped.set(key, item);
      }
      for (const row of dailyRows) {
        const item = grouped.get(`${row.market}:${row.code}`);
        if (!item) continue;
        const date = String(row.date).replace(/\D/g, "").slice(0, 8);
        item.dailyCandles.set(date, { date, volume: Number(row.volume), updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null });
      }
      coverage[region] = grouped.size;
      for (const { instrument, hourlyRows, dailyCandles } of grouped.values()) {
        const bars = selectCompleteStoredSixtyMinuteBars({ market: region, rows: hourlyRows, sessionDateNow: clock.sessionDate, localMinuteNow: clock.localMinute });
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
