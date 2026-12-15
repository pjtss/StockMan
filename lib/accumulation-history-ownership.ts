import type { AccumulationCandle } from "./accumulation-screener-core";

// Repository-owned revision histories are immutable after publication.
const ownedHistories = new WeakSet<AccumulationCandle[]>();
export function markRevisionHistory(candles: AccumulationCandle[]) {
  if (ownedHistories.has(candles)) return;
  for (const candle of candles) Object.freeze(candle);
  Object.freeze(candles);
  ownedHistories.add(candles);
}
export function isRevisionHistory(candles: AccumulationCandle[]) {
  return ownedHistories.has(candles);
}
