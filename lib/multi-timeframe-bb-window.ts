export type BollingerBandWindow = { middle: number; lower: number; upper: number };
export const MULTI_TIMEFRAME_BB_WINDOW_LENGTH = 20;

/** Compute the existing 20 close SMA and population deviation without slice/map arrays. */
export function calculateMultiTimeframeBbWindow(
  rows: readonly { close: number }[],
  endExclusive = rows.length,
): BollingerBandWindow | null {
  const end = Math.min(rows.length, Math.max(0, endExclusive));
  const start = end - MULTI_TIMEFRAME_BB_WINDOW_LENGTH;
  if (start < 0) return null;

  let sum = 0;
  for (let i = start; i < end; i++) sum += rows[i].close;
  const middle = sum / MULTI_TIMEFRAME_BB_WINDOW_LENGTH;
  let squaredDeviation = 0;
  for (let i = start; i < end; i++) squaredDeviation += (rows[i].close - middle) ** 2;
  const deviation = Math.sqrt(squaredDeviation / MULTI_TIMEFRAME_BB_WINDOW_LENGTH);
  return { middle, lower: middle - 2 * deviation, upper: middle + 2 * deviation };
}
