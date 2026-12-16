export type IntradayPriceObservation = { date: string; localTime: string; price: number; volume?: number | null; sourceAt?: string | null; updatedAt: string | null };
export type HourCandle = { date: string; time: string; close: number; observationCount: number; volume?: number | null; sourceAt?: string | null; updatedAt: string | null };
export type StoredHourAggregate = { date: string; time: string; close: number | string; observation_count: number | string; first_minute: number | string; last_minute: number | string; volume: number | string | null; updated_at: Date | string | null };
export type SixtyMinuteConfirmation = {
  qualifies: boolean;
  status: "QUALIFIED" | "REJECTED" | "INSUFFICIENT_HISTORY" | "STALE_DATA";
  close: number | null;
  ema10: number | null;
  signalDate: string | null;
  signalTime: string | null;
  dataUpdatedAt: string | null;
  candleCount: number;
  requiredCandleCount: number;
  observationCount: number;
  usedBars: HourCandle[];
};

const HHMM = /^\d{4}$/;
const minuteOfDay = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(2, 4));

/** Build only fully observed regular-session 60-minute close bars from persisted one-minute observations. */
export function aggregateSixtyMinuteBars(input: {
  market: "KR" | "US";
  observations: IntradayPriceObservation[];
  sessionDateNow: string;
  localMinuteNow: number;
  minObservationsPerBar?: number;
}): HourCandle[] {
  const sessionOpen = input.market === "KR" ? 9 * 60 : 9 * 60 + 30;
  const lastFullHourEnd = (input.market === "KR" ? 15 * 60 + 30 : 16 * 60) - 30;
  const minObservations = input.minObservationsPerBar ?? 45;
  const grouped = new Map<string, IntradayPriceObservation[]>();
  for (const observation of input.observations) {
    const date = String(observation.date ?? "").replace(/\D/g, "").slice(0, 8);
    const localTime = String(observation.localTime ?? "").replace(/\D/g, "").slice(0, 4);
    if (!/^\d{8}$/.test(date) || !HHMM.test(localTime) || !Number.isFinite(observation.price) || observation.price <= 0) continue;
    const minute = minuteOfDay(localTime);
    const bucket = Math.floor((minute - sessionOpen) / 60);
    // Keep the six complete regular-session hours; the final 30-minute segment is excluded.
    if (bucket < 0 || bucket > 5) continue;
    const bucketStart = sessionOpen + bucket * 60;
    const bucketEnd = bucketStart + 60;
    if (bucketEnd > lastFullHourEnd) continue;
    // Never treat the current, still-forming hour as a complete bar.
    if (date === input.sessionDateNow && input.localMinuteNow < bucketEnd) continue;
    const key = `${date}:${bucket}`;
    const rows = grouped.get(key) ?? [];
    rows.push({ ...observation, date, localTime });
    grouped.set(key, rows);
  }
  return [...grouped.entries()].flatMap(([key, rows]) => {
    const unique = new Map(rows.map((row) => [row.localTime, row]));
    const ordered = [...unique.values()].sort((a, b) => a.localTime.localeCompare(b.localTime));
    if (ordered.length < minObservations) return [];
    const bucket = Number(key.split(":").at(-1));
    const bucketStart = sessionOpen + bucket * 60;
    const firstMinute = minuteOfDay(ordered[0].localTime);
    const lastMinute = minuteOfDay(ordered.at(-1)!.localTime);
    if (firstMinute > bucketStart + 5 || lastMinute < bucketStart + 55) return [];
    const [date] = key.split(":");
    const volume = ordered.every((row) => Number.isFinite(row.volume) && Number(row.volume) >= 0)
      ? ordered.reduce((sum, row) => sum + Number(row.volume), 0)
      : null;
    return [{ date, time: `${String(Math.floor((bucketStart + 60) / 60)).padStart(2, "0")}${String((bucketStart + 60) % 60).padStart(2, "0")}`, close: ordered.at(-1)!.price, observationCount: ordered.length, ...(volume === null ? {} : { volume }), sourceAt: ordered.at(-1)!.sourceAt ?? null, updatedAt: ordered.at(-1)!.updatedAt ?? null }];
  }).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
}

/** Validate SQL-grouped 60-minute rows against the same completeness rules as minute aggregation. */
export function selectCompleteStoredSixtyMinuteBars(input: {
  market: "KR" | "US";
  rows: StoredHourAggregate[];
  sessionDateNow: string;
  localMinuteNow: number;
  minObservationsPerBar?: number;
}): HourCandle[] {
  const sessionOpen = input.market === "KR" ? 9 * 60 : 9 * 60 + 30;
  const minObservations = input.minObservationsPerBar ?? 45;
  return input.rows.flatMap((row) => {
    const date = String(row.date).replace(/\D/g, "").slice(0, 8);
    const time = String(row.time).replace(/\D/g, "").padStart(4, "0").slice(-4);
    if (!/^\d{8}$/.test(date) || !/^\d{4}$/.test(time)) return [];
    const endMinute = Number(time.slice(0, 2)) * 60 + Number(time.slice(2, 4));
    const startMinute = endMinute - 60;
    const count = Number(row.observation_count), firstMinute = Number(row.first_minute), lastMinute = Number(row.last_minute), close = Number(row.close);
    if (startMinute < sessionOpen || !Number.isFinite(close) || close <= 0 || !Number.isFinite(count) || count < minObservations || firstMinute > startMinute + 5 || lastMinute < startMinute + 55) return [];
    if (date === input.sessionDateNow && input.localMinuteNow < endMinute) return [];
    const updatedAt = row.updated_at ? new Date(row.updated_at).toISOString() : null;
    return [{ date, time, close, observationCount: count, volume: row.volume == null ? null : Number(row.volume), updatedAt }];
  }).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
}

export function evaluateSixtyMinuteEma10(candles: HourCandle[], minCandles = 10): SixtyMinuteConfirmation {
  // SQL aggregation and the KIS parser already emit valid bars chronologically.
  // Reuse that array on the common path; retain filter/sort for other callers.
  let ordered = candles;
  let previousKey = "";
  let alreadyOrdered = true;
  for (const bar of candles) {
    if (!Number.isFinite(bar.close) || bar.close <= 0) { alreadyOrdered = false; break; }
    const key = `${bar.date}${bar.time}`;
    if (previousKey && previousKey.localeCompare(key) > 0) { alreadyOrdered = false; break; }
    previousKey = key;
  }
  if (!alreadyOrdered) {
    ordered = candles.filter((bar) => Number.isFinite(bar.close) && bar.close > 0)
      .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  }
  const latest = ordered.at(-1);
  const observationCount = latest?.observationCount ?? 0;
  if (ordered.length < minCandles) return { qualifies: false, status: "INSUFFICIENT_HISTORY", close: latest?.close ?? null, ema10: null, signalDate: latest?.date ?? null, signalTime: latest?.time ?? null, dataUpdatedAt: latest?.updatedAt ?? null, candleCount: ordered.length, requiredCandleCount: minCandles, observationCount, usedBars: ordered };
  // Seed from the oldest available complete bar and warm the EMA across the full
  // retained history. Using only the latest 10 closes makes an EMA(10) behave
  // like a short, unstable initialization near its signal point.
  const usedBars = ordered.slice(-minCandles);
  const k = 2 / 11;
  let ema10 = ordered[0].close;
  for (let i = 1; i < ordered.length; i++) ema10 = ordered[i].close * k + ema10 * (1 - k);
  const lastUsed = ordered.at(-1)!;
  const qualifies = lastUsed.close >= ema10;
  return { qualifies, status: qualifies ? "QUALIFIED" : "REJECTED", close: lastUsed.close, ema10, signalDate: lastUsed.date, signalTime: lastUsed.time, dataUpdatedAt: lastUsed.updatedAt ?? null, candleCount: ordered.length, requiredCandleCount: minCandles, observationCount, usedBars };
}
