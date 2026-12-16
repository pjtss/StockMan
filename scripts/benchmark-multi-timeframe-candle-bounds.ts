import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { calculateLatestFlowEmaSignals } from "../lib/multi-timeframe-bb-flow";
import { calculateMultiTimeframeBbWindow } from "../lib/multi-timeframe-bb-window";
import { calculateLatestDailyRvol } from "../lib/multi-timeframe-bb-rvol";
import { groupMultiTimeframeCandleRows } from "../lib/multi-timeframe-candle-grouping";

type Timeframe = "D" | "W" | "M";
type Row = { market: string; code: string; timeframe: Timeframe; date: number; open: string; high: string; low: string; close: string; volume: string; fetchedAt: string };
const timeframeLengths: Record<Timeframe, number> = { D: 420, W: 260, M: 120 };
const markets = ["NAS", "NYS"];
const symbolsPerMarket = 300;
const rows: Row[] = [];

for (const market of markets) for (let symbol = 0; symbol < symbolsPerMarket; symbol++) {
  const code = `T${String(symbol).padStart(5, "0")}`;
  for (const timeframe of ["D", "W", "M"] as const) for (let date = 0; date < timeframeLengths[timeframe]; date++) {
    const close = 100 + date * 0.02 + Math.sin(date / 7);
    rows.push({ market, code, timeframe, date, open: String(close - 0.2), high: String(close + 1), low: String(close - 1), close: String(close), volume: String(100 + (date % 17) * 9), fetchedAt: "2026-12-16T00:00:00.000Z" });
  }
}

const boundedRows = rows.filter((row) => row.timeframe === "D" || row.date >= timeframeLengths[row.timeframe] - 20);
const toCandle = (row: Row) => ({ date: String(row.date), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume), fetchedAt: row.fetchedAt });

function indicatorDigest(input: Row[]) {
  const groups = groupMultiTimeframeCandleRows(input, toCandle);
  const hash = createHash("sha256");
  for (const [market, instruments] of groups) for (const [code, candles] of instruments) {
    const daily = candles.D, weekly = candles.W, monthly = candles.M;
    const currentDaily = calculateMultiTimeframeBbWindow(daily);
    const previousDaily = calculateMultiTimeframeBbWindow(daily, daily.length - 1);
    const currentWeekly = calculateMultiTimeframeBbWindow(weekly);
    const currentMonthly = calculateMultiTimeframeBbWindow(monthly);
    const flow = calculateLatestFlowEmaSignals(daily);
    hash.update(JSON.stringify({ market, code, daily: currentDaily, previousDaily, weekly: currentWeekly, monthly: currentMonthly, rvol: calculateLatestDailyRvol(daily), flow }));
  }
  return hash.digest("hex");
}

function groupingMs(input: Row[]) {
  const started = performance.now();
  const grouped = groupMultiTimeframeCandleRows(input, toCandle);
  assert.ok(grouped.size > 0);
  return performance.now() - started;
}

assert.equal(indicatorDigest(boundedRows), indicatorDigest(rows), "full daily and trailing 20 W/M history must preserve all latest scan indicators");
groupingMs(rows); groupingMs(boundedRows);
const fullSamples: number[] = [], boundedSamples: number[] = [];
for (let round = 0; round < 7; round++) {
  if (round % 2 === 0) { fullSamples.push(groupingMs(rows)); boundedSamples.push(groupingMs(boundedRows)); }
  else { boundedSamples.push(groupingMs(boundedRows)); fullSamples.push(groupingMs(rows)); }
}
const median = (values: number[]) => values.sort((a, b) => a - b)[3];
const countByTimeframe = (input: Row[]) => Object.fromEntries((["D", "W", "M"] as const).map((timeframe) => [timeframe, input.reduce((count, row) => count + Number(row.timeframe === timeframe), 0)]));
const fullMedianMs = median(fullSamples), boundedMedianMs = median(boundedSamples);
console.log(JSON.stringify({
  node: process.version,
  markets: markets.length,
  instruments: markets.length * symbolsPerMarket,
  fullRows: rows.length,
  boundedRows: boundedRows.length,
  rowsByTimeframe: { full: countByTimeframe(rows), bounded: countByTimeframe(boundedRows) },
  resultRowsReducedPercent: Number(((1 - boundedRows.length / rows.length) * 100).toFixed(1)),
  groupingMedianMs: { full: Number(fullMedianMs.toFixed(2)), bounded: Number(boundedMedianMs.toFixed(2)) },
  groupingTimeReducedPercent: Number(((1 - boundedMedianMs / fullMedianMs) * 100).toFixed(1)),
  indicatorSha256: indicatorDigest(rows),
  parity: true,
}, null, 2));
