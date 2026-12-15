export type MacdCandle = { date: string; close: number };
export type MacdPoint = { date: string; macd: number; signal: number; histogram: number };

function ema(values: number[], period: number) {
  const alpha = 2 / (period + 1);
  const output: number[] = [];
  values.forEach((value, index) => { output.push(index === 0 ? value : value * alpha + output[index - 1] * (1 - alpha)); });
  return output;
}

function orderedMacdCandles(candles: MacdCandle[], fast: number, slow: number, signalPeriod: number) {
  if (![fast, slow, signalPeriod].every((value) => Number.isInteger(value) && value > 0) || fast >= slow) throw new Error("MACD periods are invalid");
  return [...candles].filter((c) => c.close > 0).sort((a, b) => a.date.localeCompare(b.date));
}

function macdPoint(date: string, macd: number, signal: number): MacdPoint {
  return { date, macd: Number(macd.toFixed(6)), signal: Number(signal.toFixed(6)), histogram: Number((macd - signal).toFixed(6)) };
}

export function calculateMacd(candles: MacdCandle[], fast = 12, slow = 26, signalPeriod = 9): MacdPoint[] {
  const rows = orderedMacdCandles(candles, fast, slow, signalPeriod);
  if (rows.length < slow) return [];
  const closes = rows.map((c) => c.close), fastEma = ema(closes, fast), slowEma = ema(closes, slow);
  const macdValues = closes.map((_, i) => fastEma[i] - slowEma[i]);
  const signals = ema(macdValues, signalPeriod);
  return rows.map((row, i) => macdPoint(row.date, macdValues[i], signals[i]));
}

export function latestMacd(candles: MacdCandle[], fast = 12, slow = 26, signalPeriod = 9) {
  const rows = orderedMacdCandles(candles, fast, slow, signalPeriod);
  if (rows.length < slow) return null;
  const fastAlpha = 2 / (fast + 1), slowAlpha = 2 / (slow + 1), signalAlpha = 2 / (signalPeriod + 1);
  let fastEma = rows[0].close, slowEma = rows[0].close, signal = fastEma - slowEma;
  let current: MacdPoint | undefined, previous: MacdPoint | undefined;
  for (let i = 0; i < rows.length; i++) {
    if (i > 0) {
      fastEma = rows[i].close * fastAlpha + fastEma * (1 - fastAlpha);
      slowEma = rows[i].close * slowAlpha + slowEma * (1 - slowAlpha);
      signal = (fastEma - slowEma) * signalAlpha + signal * (1 - signalAlpha);
    }
    if (i >= rows.length - 2) {
      previous = current;
      current = macdPoint(rows[i].date, fastEma - slowEma, signal);
    }
  }
  if (!current) return null;
  const goldenCross = Boolean(previous && previous.macd <= previous.signal && current.macd > current.signal);
  const histogramIncreasing = Boolean(previous && current.histogram > previous.histogram);
  return { ...current, goldenCross, deathCross: Boolean(previous && previous.macd >= previous.signal && current.macd < current.signal), histogramIncreasing, bullish: current.macd > current.signal };
}
