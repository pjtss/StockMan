import { fetchKrMinuteCandles } from "@/lib/kr-minute-candle-cache";
import { fetchUsMinuteTurnover } from "@/lib/kis-us-minute-turnover";
import type { StoredPaperIntradayObservation } from "@/lib/paper-trading-decision";

const TTL_MS = 15_000;
const MAX_CACHE_ENTRIES = 300;
const cache = new Map<string, { expiresAt: number; observations: StoredPaperIntradayObservation[] }>();
const pending = new Map<string, Promise<StoredPaperIntradayObservation[]>>();

function localDateTime(epoch: number, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(epoch)).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}${parts.month}${parts.day}`, localTime: `${parts.hour}${parts.minute}` };
}

function krSourceAt(date: string, time: string) {
  const normalizedTime = /^\d{4}$/.test(time) ? `${time}00` : time.padStart(6, "0");
  const match = `${date}${normalizedTime}`.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (!match) return null;
  const value = Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}+09:00`);
  return Number.isFinite(value) ? new Date(value).toISOString() : null;
}

async function load(input: { market: "KR" | "US"; code: string; exchange: string }) {
  if (input.market === "KR") {
    const rows = await fetchKrMinuteCandles(input.code, 120, input.exchange, { persistFetchLog: false });
    return rows.flatMap((row) => {
      const sourceAt = krSourceAt(row.date, row.time);
      if (!sourceAt || row.close <= 0) return [];
      const localTime = /^\d{4}$/.test(row.time) ? row.time : row.time.padStart(6, "0").slice(0, 4);
      return [{ date: row.date, localTime, price: row.close, volume: Number.isFinite(row.volume) && row.volume >= 0 ? row.volume : null, sourceAt, updatedAt: null }];
    });
  }
  const result = await fetchUsMinuteTurnover({ code: input.code, market: input.exchange, maxPages: 2, logDiagnostics: false });
  if (!result?.ok) return [];
  return result.points.flatMap((point) => {
    if (point.observedAt === null || point.price <= 0) return [];
    const { date, localTime } = localDateTime(point.observedAt, "America/New_York");
    return [{ date, localTime, price: point.price, volume: point.volume ?? null, sourceAt: new Date(point.observedAt).toISOString(), updatedAt: null }];
  });
}

/** Fetch recent KIS minute bars without the legacy raw-request persistence path. */
export async function fetchPaperIntradayObservations(input: { market: "KR" | "US"; code: string; exchange: string }): Promise<StoredPaperIntradayObservation[]> {
  const code = input.code.trim().toUpperCase();
  const exchange = input.exchange.trim().toUpperCase();
  const key = `${input.market}:${exchange}:${code}`;
  const now = Date.now();
  for (const [entryKey, entry] of cache) if (entry.expiresAt <= now) cache.delete(entryKey);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > now) return cached.observations;
  const active = pending.get(key);
  if (active) return active;
  const request = load({ ...input, code, exchange }).then((observations) => {
    if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(key)) cache.delete(cache.keys().next().value!);
    cache.set(key, { expiresAt: Date.now() + TTL_MS, observations });
    return observations;
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}
