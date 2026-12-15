/** Population variance, accumulated in the same order as the original window reductions. */
export function bollingerWindowStatistics(rows: ReadonlyArray<{ close: number }>, end: number, period: number) {
  // Preserve Array.slice semantics for non-integer periods passed to the KR helper.
  if (!Number.isInteger(period) || period < 1 || !Number.isInteger(end)) {
    const window = rows.slice(end - period + 1, end + 1).map((row) => row.close);
    const middle = window.reduce((sum, value) => sum + value, 0) / period;
    return { middle, variance: window.reduce((sum, value) => sum + (value - middle) ** 2, 0) / period };
  }
  const start = end - period + 1;
  let sum = 0;
  for (let i = start; i <= end; i++) sum += rows[i].close;
  const middle = sum / period;
  let squaredDeviations = 0;
  for (let i = start; i <= end; i++) squaredDeviations += (rows[i].close - middle) ** 2;
  return { middle, variance: squaredDeviations / period };
}
