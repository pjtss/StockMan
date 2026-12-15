import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { groupAccumulationRows, type AccumulationDriverRow } from "../lib/accumulation-repository";

const packed = process.argv.includes("--packed");
const count = 4820;
const base = Date.parse("2026-12-15T12:00:00Z");
const rows: AccumulationDriverRow[] = Array.from({ length: count }, (_, i) => {
  const candles = Array.from({ length: 120 }, (_, j) => {
    const date = new Date(Date.UTC(2026, 11, 15 - j)).toISOString().slice(0, 10).replaceAll("-", "");
    const fetched = base - (i * 120 + j) * 1000;
    return [date, null, packed ? fetched : new Date(fetched).toISOString(), 123.4567, 125.5, 120.5, 124.125, 1234567] as const;
  });
  return { market: "NAS", code: String(i), name: String(i), market_cap: null, listed_shares: null,
    fundamental_observed_at: null, fundamental_updated_at: null,
    candles: packed ? { v: 1 as const, c: candles.map(c => [...c]) } : candles.map(c => [...c] as [string, null, string, number, number, number, number, number]) };
});
const bytes = Buffer.byteLength(JSON.stringify(rows));
global.gc?.();
const start = performance.now();
const mapped = groupAccumulationRows(rows);
const mappingMs = Math.round(performance.now() - start);
assert.equal(mapped.length, count);
assert.equal(mapped[0].candles[0].updatedAt, new Date(base).toISOString());
console.log(JSON.stringify({ packed, count, bars: 120, bytes, mappingMs }));
