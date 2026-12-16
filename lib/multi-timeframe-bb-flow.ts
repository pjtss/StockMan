export type FlowSignalCandle = { close: number; high: number; low: number; volume: number };
export type LatestFlowEmaSignals = {
  obvSignal: number | undefined;
  previousObvSignal: number | undefined;
  adlSignal: number | undefined;
  previousAdlSignal: number | undefined;
};

/** Stream OBV/ADL and their EMA states while retaining only the latest two values. */
export function calculateLatestFlowEmaSignals(rows: readonly FlowSignalCandle[], period = 9): LatestFlowEmaSignals {
  if (!Number.isInteger(period) || period < 1) throw new Error("INVALID_EMA_PERIOD");
  const alpha = 2 / (period + 1), complement = 1 - alpha;
  let obv = 0, adl = 0;
  let obvEma: number | undefined, previousObvEma: number | undefined;
  let adlEma: number | undefined, previousAdlEma: number | undefined;

  for (let i = 0; i < rows.length; i++) {
    const candle = rows[i];
    if (i > 0) {
      const previousClose = rows[i - 1].close;
      obv += candle.close > previousClose ? candle.volume : candle.close < previousClose ? -candle.volume : 0;
    }
    const range = candle.high - candle.low;
    adl += range > 0
      ? (((candle.close - candle.low) - (candle.high - candle.close)) / range) * candle.volume
      : 0;

    if (i > 0) {
      previousObvEma = obvEma;
      previousAdlEma = adlEma;
    }
    obvEma = i === 0 ? obv : obv * alpha + obvEma! * complement;
    adlEma = i === 0 ? adl : adl * alpha + adlEma! * complement;
  }

  return {
    obvSignal: obvEma,
    previousObvSignal: previousObvEma,
    adlSignal: adlEma,
    previousAdlSignal: previousAdlEma,
  };
}
