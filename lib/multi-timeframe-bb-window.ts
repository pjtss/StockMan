export type BollingerBandWindow = { middle: number; lower: number; upper: number };

/** Compute the existing 20 close SMA and population deviation without slice/map arrays. */
export function calculateMultiTimeframeBbWindow(
  rows: readonly { close: number }[],
  endExclusive = rows.length,
): BollingerBandWindow | null {
  const end = Math.min(rows.length, Math.max(0, endExclusive));
  const start = end - 20;
  if (start < 0) return null;

  let sum = 0;
  for (let i = start; i < end; i++) sum += rows[i].close;
  const middle = sum / 20;
  let squaredDeviation = 0;
  for (let i = start; i < end; i++) squaredDeviation += (rows[i].close - middle) ** 2;
  const deviation = Math.sqrt(squaredDeviation / 20);
  return { middle, lower: middle - 2 * deviation, upper: middle + 2 * deviation };
}
