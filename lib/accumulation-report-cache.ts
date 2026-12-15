/** Expire retained reports promptly and bound their combined candle metadata. */
export function createAccumulationReportCache<T>(options: {
  ttlMs: number; maxEntries: number; maxWeight: number; weight: (value: T) => number;
}) {
  type Entry = { value: T; weight: number; expiresAt: number; timer: ReturnType<typeof setTimeout> };
  const entries = new Map<string, Entry>();
  let totalWeight = 0;
  const remove = (key: string) => {
    const entry = entries.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    totalWeight -= entry.weight;
    entries.delete(key);
  };
  return {
    get(key: string): T | undefined {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= Date.now()) { remove(key); return undefined; }
      return entry.value;
    },
    set(key: string, value: T) {
      remove(key);
      const weight = options.weight(value);
      if (!Number.isFinite(weight) || weight < 1 || weight > options.maxWeight || options.maxEntries < 1 || options.ttlMs <= 0) return;
      while (entries.size >= options.maxEntries || totalWeight + weight > options.maxWeight) remove(entries.keys().next().value!);
      const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
        if (entries.get(key)?.timer === timer) remove(key);
      }, options.ttlMs);
      timer.unref?.();
      entries.set(key, { value, weight, expiresAt: Date.now() + options.ttlMs, timer });
      totalWeight += weight;
    },
  };
}
