import type { OHLCVCandle } from "./kis-chart";

/** 차트 라이브러리에 전달하기 전 봉의 유효성·순서를 정규화한다. */
export function normalizeOHLCVCandles(candles: OHLCVCandle[]): OHLCVCandle[] {
  const valid: OHLCVCandle[] = [];
  let ordered = true;
  for (const candle of candles) {
    if (!/^\d{8}(?:\d{6})?$/.test(candle.date)) continue;
    const open = Number(candle.open), high = Number(candle.high), low = Number(candle.low);
    const close = Number(candle.close), volume = Number(candle.volume);
    if (!Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close) || !Number.isFinite(volume)
      || open < 0 || high < 0 || low < 0 || close < 0 || volume < 0
      || high < Math.max(open, close, low) || low > Math.min(open, close, high)) continue;
    if (valid.length && valid[valid.length - 1].date >= candle.date) ordered = false;
    valid.push({ ...candle, open, high, low, close, volume });
  }
  if (ordered) return valid;
  // Duplicate dates retain the last valid candle, matching the original behavior.
  return Array.from(new Map(valid.map(candle => [candle.date, candle])).values())
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}
