export type IndicatorCandle = { date: string; close: number; high?: number; low?: number; volume?: number };

export function calculateObvAdlSignal(candles: IndicatorCandle[], obvPeriod = 9, adlPeriod = 9) {
  const rows = candles.filter((row) => Number.isFinite(row.close) && row.close > 0);
  let ascending = true;
  let strictlyDescending = rows.length > 1;
  for (let index = 1; index < rows.length; index++) {
    const order = rows[index - 1].date.localeCompare(rows[index].date);
    if (order > 0) ascending = false;
    else strictlyDescending = false;
  }
  if (strictlyDescending) rows.reverse();
  else if (!ascending) rows.sort((a, b) => a.date.localeCompare(b.date));
  if (rows.length < Math.max(obvPeriod, adlPeriod) + 1) return { ready: false, obv: null, obvSignal: null, adl: null, adlSignal: null, obvAboveSignal: false, adlAboveSignal: false };
  const obvAlpha = 2 / (obvPeriod + 1);
  const adlAlpha = 2 / (adlPeriod + 1);
  let obv = 0, adl = 0, obvSignal = 0, adlSignal = 0;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const volume = Number.isFinite(row.volume) ? Number(row.volume) : 0;
    if (index > 0) {
      if (row.close > rows[index - 1].close) obv += volume;
      else if (row.close < rows[index - 1].close) obv -= volume;
    }
    const high = Number.isFinite(row.high) ? Number(row.high) : row.close;
    const low = Number.isFinite(row.low) ? Number(row.low) : row.close;
    const range = high - low;
    adl += (range === 0 ? 0 : ((row.close - low) - (high - row.close)) / range) * volume;
    obvSignal = index === 0 ? obv : obv * obvAlpha + obvSignal * (1 - obvAlpha);
    adlSignal = index === 0 ? adl : adl * adlAlpha + adlSignal * (1 - adlAlpha);
  }
  return { ready: true, obv, obvSignal, adl, adlSignal, obvAboveSignal: obv > obvSignal, adlAboveSignal: adl > adlSignal };
}
