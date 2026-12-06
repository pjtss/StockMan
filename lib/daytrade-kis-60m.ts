import { fetchTimeDailyChartPrice } from "@/lib/kis-investor-flow";
import { getAccessToken } from "@/lib/kis";
import { fetchKisUsMinuteChart, fetchKisUsMinuteCharts, type KisUsTradeMarket } from "@/lib/kis-us-trade-trend";
import { aggregateSixtyMinuteBars, type HourCandle, type IntradayPriceObservation } from "@/lib/daytrade-60m-confirmation";

const number = (value: unknown) => {
  const parsed = Number(String(value ?? "").replace(/,/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};
const exchangeForCode = (market: string) => market.toUpperCase() === "NAS" || market.toUpperCase() === "NYS" || market.toUpperCase() === "AMS" ? market.toUpperCase() : "NAS";
const parts = (date: Date, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date).reduce<Record<string, string>>((out, part) => { out[part.type] = part.value; return out; }, {});
const ymd = (p: Record<string, string>) => `${p.year}${p.month}${p.day}`;
const hm = (value: unknown) => String(value ?? "").replace(/\D/g, "").slice(0, 4).padStart(4, "0");

export function nextKrMinuteCursor(current: string, returnedTimes: string[]) {
  const earliest = returnedTimes.map((value) => String(value ?? "").replace(/\D/g, "")).filter((time) => /^\d{6}$/.test(time)).sort()[0];
  if (!earliest || earliest <= "090000" || earliest >= current) return null;
  return earliest;
}

export function parseKisUsSixtyMinuteRows(rows: Record<string, unknown>[], now = new Date(), updatedAt = new Date().toISOString()): HourCandle[] {
  const local = parts(now, "America/New_York");
  const today = ymd(local);
  const currentMinute = Number(local.hour) * 60 + Number(local.minute);
  const deduped = new Map<string, HourCandle>();
  for (const row of rows) {
    const exchangeDate = String(row.xymd ?? row.tymd ?? "").replace(/\D/g, "").slice(0, 8);
    const exchangeTime = String(row.xhms ?? row.thms ?? "").replace(/\D/g, "").padStart(6, "0").slice(0, 6);
    const koreaDate = String(row.kymd ?? "").replace(/\D/g, "").slice(0, 8);
    const koreaTime = String(row.khms ?? "").replace(/\D/g, "").padStart(6, "0").slice(0, 6);
    const date = /^\d{8}$/.test(exchangeDate) ? exchangeDate : koreaDate;
    const time = /^\d{6}$/.test(exchangeTime) ? exchangeTime.slice(0, 4) : koreaTime.slice(0, 4);
    const close = number(row.last ?? row.close ?? row.clos ?? row.cprc ?? row.stck_prpr);
    const minute = Number(time.slice(0, 2)) * 60 + Number(time.slice(2));
    // KIS timestamps the interval start; 09:00 overlaps premarket, and 15:00 completes at 16:00 ET.
    if (!/^\d{8}$/.test(date) || !/^\d{4}$/.test(time) || close == null || minute < 10 * 60 || minute > 15 * 60) continue;
    if (date === today && currentMinute < minute + 60) continue;
    deduped.set(`${date}${time}`, { date, time, close, observationCount: 1, updatedAt });
  }
  return [...deduped.values()].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
}

const dateMinusDays = (date: string, days: number) => {
  const d = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8)) - days));
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
};
const krRowsToObservations = (rows: Record<string, unknown>[], date: string, updatedAt: string): IntradayPriceObservation[] => rows.flatMap((row) => {
  const time = hm(row.stck_cntg_hour ?? row.xhms);
  const price = number(row.stck_prpr ?? row.last ?? row.close);
  return /^\d{4}$/.test(time) && price != null ? [{ date, localTime: time, price, updatedAt }] : [];
});

async function fetchKrSixtyMinuteCandles(code: string, dailyDates: string[], now: Date): Promise<HourCandle[]> {
  const token = await getAccessToken();
  if (!token) throw new Error("KIS_TOKEN_UNAVAILABLE");
  const today = ymd(parts(now, "Asia/Seoul"));
  const dates = [...new Set([today, ...dailyDates.slice().sort().reverse().slice(0, 3), ...[1, 2, 3, 4, 5, 6, 7].map((days) => dateMinusDays(today, days))])].sort().reverse().slice(0, 10);
  const observations: IntradayPriceObservation[] = [];
  const completedBars = () => aggregateSixtyMinuteBars({ market: "KR", observations, sessionDateNow: "00000000", localMinuteNow: 24 * 60, minObservationsPerBar: 45 });
  for (const date of dates) {
    let cursor = "153000";
    for (let page = 0; page < 10; page += 1) {
      const result = await fetchTimeDailyChartPrice(token, code, date, cursor, "Y", "", "J");
      if (!result.ok) throw new Error(`KIS_KR_MINUTE_FAILED:${result.status}:${result.msgCd ?? ""}`);
      const receivedAt = new Date().toISOString();
      const pageRows = result.rows as Record<string, unknown>[];
      if (!pageRows.length) break;
      observations.push(...krRowsToObservations(pageRows, date, receivedAt));
      if (completedBars().length >= 10) return completedBars();
      if (pageRows.length < 120) break;
      if (pageRows.length < 120) break;
      const nextCursor = nextKrMinuteCursor(cursor, pageRows.map((row) => String(row.stck_cntg_hour ?? "")));
      if (!nextCursor) break;
      cursor = nextCursor;
    }
  }
  const local = parts(now, "Asia/Seoul");
  return aggregateSixtyMinuteBars({ market: "KR", observations, sessionDateNow: ymd(local), localMinuteNow: Number(local.hour) * 60 + Number(local.minute), minObservationsPerBar: 45 });
}

export async function fetchKisSixtyMinuteCandles(input: { market: "KR" | "US"; code: string; exchange?: string; dailyDates: string[]; now?: Date }): Promise<HourCandle[]> {
  const now = input.now ?? new Date();
  if (input.market === "KR") return fetchKrSixtyMinuteCandles(input.code, input.dailyDates, now);
  const exchange = exchangeForCode(input.exchange ?? "NAS") as KisUsTradeMarket;
  const response = await fetchKisUsMinuteChart({ code: input.code, market: exchange, minute: "60", includePrevious: "1", count: "120" });
  if (!response?.ok) throw new Error(`KIS_US_MINUTE_FAILED:${response?.status ?? 0}:${response?.diagnostics.msg_cd ?? ""}`);
  return parseKisUsSixtyMinuteRows(response.rows, now, new Date().toISOString());
}

export async function fetchKisSixtyMinuteCandlesBatch(inputs: Array<{ market: "KR" | "US"; code: string; exchange?: string; dailyDates: string[]; now?: Date }>): Promise<Array<{ candles: HourCandle[] | null }>> {
  if (inputs.length === 0) return [];
  if (inputs.every((input) => input.market === "US")) {
    const responses = await fetchKisUsMinuteCharts(inputs.map((input) => ({ code: input.code, market: exchangeForCode(input.exchange ?? "NAS") as KisUsTradeMarket, minute: "60", includePrevious: "1", count: "120" })));
    return responses.map((response, index) => response?.ok
      ? { candles: parseKisUsSixtyMinuteRows(response.rows, inputs[index].now ?? new Date(), new Date().toISOString()) }
      : { candles: null });
  }
  return Promise.all(inputs.map(async (input) => {
    try { return { candles: await fetchKisSixtyMinuteCandles(input) }; }
    catch { return { candles: null }; }
  }));
}
