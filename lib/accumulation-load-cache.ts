import { cacheDateCutoff, type AccumulationRegion } from "./accumulation-session";
import type { loadAccumulationInstruments } from "./accumulation-repository";

type Loader = typeof loadAccumulationInstruments;
type Instruments = Awaited<ReturnType<Loader>>;

/** Share completed database loads across filter changes for a short period. */
export function createAccumulationLoadCache(load: Loader, ttlMs: number) {
  const active = new Map<string, Promise<Instruments>>();
  const completed = new Map<AccumulationRegion, {
    cutoff: string; expiresAt: number; instruments: Instruments; timer: ReturnType<typeof setTimeout>;
  }>();
  return (region: AccumulationRegion, asOf: Date): Promise<Instruments> => {
    const cutoff = cacheDateCutoff(region, asOf);
    const key = region + ":" + cutoff;
    const cached = completed.get(region);
    if (cached && cached.cutoff === cutoff && cached.expiresAt > Date.now()) return Promise.resolve(cached.instruments);
    const existing = active.get(key);
    if (existing) return existing;
    const work = load(region, asOf).then(instruments => {
      if (ttlMs > 0 && instruments.length) {
        const previous = completed.get(region);
        if (previous) clearTimeout(previous.timer);
        const entry = { cutoff, expiresAt: Date.now() + ttlMs, instruments, timer: setTimeout(() => {
          if (completed.get(region) === entry) completed.delete(region);
        }, ttlMs) };
        entry.timer.unref?.();
        completed.set(region, entry);
      }
      return instruments;
    }).finally(() => { active.delete(key); });
    active.set(key, work);
    return work;
  };
}
