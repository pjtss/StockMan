import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { groupMultiTimeframeCandleRows } from "../lib/multi-timeframe-candle-grouping";

type RawRow = {
  market: string;
  code: string;
  timeframe: "D" | "W" | "M";
  date: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  fetchedAt: string;
};
type Candle = { date: string; open: number; high: number; low: number; close: number; volume: number; fetchedAt: string | null };
type Groups = Record<"D" | "W" | "M", Candle[]>;

const symbolsPerMarket = 300;
const markets = ["NAS", "NYS"];
const lengths = { D: 420, W: 260, M: 120 } as const;
const rows: RawRow[] = [];
for (const market of markets) {
  for (let symbol = 0; symbol < symbolsPerMarket; symbol += 1) {
    const code = `T${String(symbol).padStart(5, "0")}`;
    for (const timeframe of ["D", "W", "M"] as const) {
      for (let index = 0; index < lengths[timeframe]; index += 1) {
        rows.push({ market, code, timeframe, date: index, open: "10", high: "12", low: "9", close: "11", volume: "100", fetchedAt: "2026-12-16T00:00:00.000Z" });
      }
    }
  }
}

const toCandle = (row: RawRow): Candle => ({
  date: String(row.date), open: Number(row.open), high: Number(row.high), low: Number(row.low),
  close: Number(row.close), volume: Number(row.volume), fetchedAt: row.fetchedAt ?? null,
});

function legacyGrouping() {
  const groups = new Map<string, Groups>();
  for (const row of rows) {
    const key = `${row.market}:${row.code}`;
    const group = groups.get(key) ?? { D: [], W: [], M: [] };
    group[row.timeframe].push(toCandle(row));
    groups.set(key, group);
  }
  return groups;
}

function currentGrouping() {
  return groupMultiTimeframeCandleRows(rows, toCandle);
}

function digest(groups: Map<string, Groups> | ReturnType<typeof currentGrouping>) {
  const hash = createHash("sha256");
  const add = (market: string, code: string, group: Groups) => {
    hash.update(`${market}:${code}\n`);
    for (const timeframe of ["D", "W", "M"] as const) {
      hash.update(`${timeframe}:${group[timeframe].length}\n`);
      for (const candle of group[timeframe]) hash.update(JSON.stringify(candle));
    }
  };

  if (groups.size === 0) return hash.digest("hex");
  const first = groups.values().next().value;
  if (first instanceof Map) {
    for (const [market, instruments] of groups as ReturnType<typeof currentGrouping>) {
      for (const [code, group] of instruments) add(market, code, group);
    }
  } else {
    for (const [key, group] of groups as Map<string, Groups>) {
      const separator = key.indexOf(":");
      add(key.slice(0, separator), key.slice(separator + 1), group);
    }
  }
  return hash.digest("hex");
}

const expected = digest(legacyGrouping());
assert.equal(digest(currentGrouping()), expected, "nested grouping must preserve full candle output and order");

function measure(group: () => Map<string, Groups> | ReturnType<typeof currentGrouping>) {
  const started = performance.now();
  const result = group();
  assert.ok(result.size > 0);
  return performance.now() - started;
}

measure(legacyGrouping);
measure(currentGrouping);
const legacy: number[] = [], optimized: number[] = [];
for (let round = 0; round < 7; round += 1) {
  if (round % 2 === 0) {
    legacy.push(measure(legacyGrouping));
    optimized.push(measure(currentGrouping));
  } else {
    optimized.push(measure(currentGrouping));
    legacy.push(measure(legacyGrouping));
  }
}
const median = (samples: number[]) => samples.sort((left, right) => left - right)[3];
const legacyMs = median(legacy), optimizedMs = median(optimized);
console.log(JSON.stringify({
  node: process.version,
  markets: markets.length,
  instruments: markets.length * symbolsPerMarket,
  rows: rows.length,
  rounds: 7,
  legacyMs: Number(legacyMs.toFixed(2)),
  optimizedMs: Number(optimizedMs.toFixed(2)),
  improvementPercent: Number(((1 - optimizedMs / legacyMs) * 100).toFixed(1)),
  sha256: expected,
  parity: true,
}, null, 2));
