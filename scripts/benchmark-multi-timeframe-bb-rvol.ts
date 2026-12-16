import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { calculateLatestDailyRvol, type RelativeVolumeCandle } from "../lib/multi-timeframe-bb-rvol";

const symbols = 4820;
const barsPerSymbol = 420;
const histories = Array.from({ length: symbols }, (_, symbol) => Array.from({ length: barsPerSymbol }, (_, index): RelativeVolumeCandle => ({
  volume: 100_000 + symbol * 7 + index * 101 + Math.floor(Math.sin(index / 7) * 10_000),
})));

function legacy(rows: RelativeVolumeCandle[]) {
  if (rows.length < 21) return 0;
  const baseline = rows.slice(-21, -1);
  const averageVolume = baseline.reduce((sum, row) => sum + row.volume, 0) / baseline.length;
  return averageVolume > 0 ? (rows.at(-1)?.volume ?? 0) / averageVolume : 0;
}

const fast = (rows: RelativeVolumeCandle[]) => calculateLatestDailyRvol(rows);
const digest = (values: number[]) => createHash("sha256").update(JSON.stringify(values)).digest("hex");
const expected = digest(histories.map(legacy));
assert.equal(digest(histories.map(fast)), expected, "latest daily RVOL output must preserve exact parity");

function measure(run: (rows: RelativeVolumeCandle[]) => number) {
  const started = performance.now();
  const outputs = histories.map(run);
  const elapsed = performance.now() - started;
  assert.equal(digest(outputs), expected);
  return elapsed;
}

measure(legacy);
measure(fast);
const before: number[] = [], after: number[] = [];
for (let round = 0; round < 9; round++) {
  if (round % 2 === 0) {
    before.push(measure(legacy));
    after.push(measure(fast));
  } else {
    after.push(measure(fast));
    before.push(measure(legacy));
  }
}
const median = (samples: number[]) => samples.sort((left, right) => left - right)[4];
const legacyMs = median(before), streamingMs = median(after);
console.log(JSON.stringify({
  node: process.version,
  symbols,
  barsPerSymbol,
  rounds: 9,
  legacyMedianMs: Number(legacyMs.toFixed(2)),
  streamingMedianMs: Number(streamingMs.toFixed(2)),
  improvementPercent: Number(((1 - streamingMs / legacyMs) * 100).toFixed(1)),
  sha256: expected,
  parity: true,
}, null, 2));
