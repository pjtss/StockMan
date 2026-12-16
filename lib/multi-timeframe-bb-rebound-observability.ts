export const MULTI_TIMEFRAME_BB_SLOW_SCAN_THRESHOLD_MS = 5_000;

export function shouldLogMultiTimeframeBbSlowScan(durationMs: number) {
  return Number.isFinite(durationMs) && durationMs >= MULTI_TIMEFRAME_BB_SLOW_SCAN_THRESHOLD_MS;
}
