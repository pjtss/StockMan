import type { AccumulationInstrument } from "./accumulation-scan";
import type { AccumulationRegion } from "./accumulation-session";

export type AccumulationRevisionEntry = { revision: string; candles: AccumulationInstrument["candles"] };
export type AccumulationRevisionPartitions = Map<string, AccumulationRevisionEntry>[];

/** Retain only revision-verified histories, with a total candle budget. */
export function createAccumulationRevisionCache(ttlMs = 90_000, maxWeight = 800_000) {
  type Entry = { cutoff: string; partitions: AccumulationRevisionPartitions; weight: number; timer: ReturnType<typeof setTimeout> };
  const entries = new Map<AccumulationRegion, Entry>();
  let weight = 0;
  function remove(region: AccumulationRegion) {
    const entry = entries.get(region);
    if (!entry) return;
    clearTimeout(entry.timer);
    weight -= entry.weight;
    entries.delete(region);
  }
  return {
    get(region: AccumulationRegion, cutoff: string) {
      const entry = entries.get(region);
      return entry?.cutoff === cutoff ? entry.partitions : undefined;
    },
    set(region: AccumulationRegion, cutoff: string, partitions: AccumulationRevisionPartitions) {
      remove(region);
      let size = 0;
      for (const partition of partitions) for (const entry of partition.values()) size += Math.max(1, entry.candles.length);
      if (!size || size > maxWeight || ttlMs <= 0) return;
      while (weight + size > maxWeight && entries.size) remove(entries.keys().next().value!);
      const timer = setTimeout(() => { if (entries.get(region)?.timer === timer) remove(region); }, ttlMs);
      timer.unref?.();
      entries.set(region, { cutoff, partitions, weight: size, timer });
      weight += size;
    },
  };
}

export function accumulationRevisionKey(market: string, code: string) {
  return market + ":" + code;
}
