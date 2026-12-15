import { getAccumulationSourceLoadTimings, loadAccumulationInstruments } from "./accumulation-repository";
import type { AccumulationLoadSnapshot } from "./accumulation-load-metrics";
import { createAccumulationLoadCache } from "./accumulation-load-cache";
import { createAccumulationReportCache } from "./accumulation-report-cache";
import { evaluateAccumulationScan, normalizeAccumulationOptions, type AccumulationOptions } from "./accumulation-scan";
import type { AccumulationRegion } from "./accumulation-session";

type AccumulationRun = ReturnType<typeof evaluateAccumulationScan> & { timings: { loadMs: number; evaluateMs: number; totalMs: number; sourceLoad?: AccumulationLoadSnapshot } };
const activeScans = new Map<string, Promise<AccumulationRun>>();
const loadSharedInstruments = createAccumulationLoadCache(loadAccumulationInstruments, process.env.NODE_ENV === "test" ? 0 : 15_000);

const RESULT_CACHE_TTL_MS = 15_000;
const RESULT_CACHE_MAX_ENTRIES = 32;
const RESULT_CACHE_MAX_CANDLES = 240_000;
const completedScans = createAccumulationReportCache<AccumulationRun>({
  ttlMs: RESULT_CACHE_TTL_MS, maxEntries: RESULT_CACHE_MAX_ENTRIES, maxWeight: RESULT_CACHE_MAX_CANDLES,
  weight: report => Math.max(1, report.results.reduce((sum, row) => sum + row.timeframeMeta.daily.usedCandles.length, 0)),
});

function scanKey(region: AccumulationRegion, settings: ReturnType<typeof normalizeAccumulationOptions>, explicitAsOf: boolean) {
  // Explicit historical checks must never share a report with a different instant.
  const timeKey = explicitAsOf ? "at:" + settings.asOf.getTime() : "minute:" + Math.floor(settings.asOf.getTime() / 60000);
  return [region, settings.limit, settings.minRvol, settings.minScore, timeKey].join(":");
}

export async function runAccumulationScreener(region: AccumulationRegion, options: AccumulationOptions = {}): Promise<AccumulationRun> {
  const settings = normalizeAccumulationOptions(options);
  const key = scanKey(region, settings, options.asOf !== undefined);
  if (process.env.NODE_ENV !== "test") {
    const cached = completedScans.get(key);
    if (cached) return cached;
  }
  const existing = activeScans.get(key);
  if (existing) return existing;
  const started = performance.now();
  const work = (async () => {
    const instruments = await loadSharedInstruments(region, settings.asOf);
    const loaded = performance.now();
    const sourceLoad = getAccumulationSourceLoadTimings(instruments);
    const report = evaluateAccumulationScan(region, instruments, settings);
    const finished = performance.now();
    return { ...report, timings: { loadMs: Math.round(loaded - started), evaluateMs: Math.round(finished - loaded), totalMs: Math.round(finished - started), ...(sourceLoad ? { sourceLoad } : {}) } };
  })();
  activeScans.set(key, work);
  try {
    const report = await work;
    if (process.env.NODE_ENV !== "test") {
      completedScans.set(key, report);
    }
    return report;
  } finally { activeScans.delete(key); }
}
