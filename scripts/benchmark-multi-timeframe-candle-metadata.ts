import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { normalizeCandleFetchedAt } from "../lib/multi-timeframe-candle-metadata";

const symbols = 4820;
const dates = {
  daily: new Date("2026-12-16T06:00:00.000Z"),
  weekly: new Date("2026-12-16T06:00:00.000Z"),
  monthly: new Date("2026-12-16T06:00:00.000Z"),
};
const histories = Array.from({ length: symbols }, () => ({
  daily: Array.from({ length: 120 }, () => dates.daily),
  weekly: Array.from({ length: 52 }, () => dates.weekly),
  monthly: Array.from({ length: 24 }, () => dates.monthly),
}));

function legacy() {
  return histories.map(({ daily, weekly, monthly }) => ({
    daily: daily.map(value => new Date(value.getTime()).toISOString()).at(-1) ?? null,
    weekly: weekly.map(value => new Date(value.getTime()).toISOString()).at(-1) ?? null,
    monthly: monthly.map(value => new Date(value.getTime()).toISOString()).at(-1) ?? null,
  }));
}

function deferred() {
  return histories.map(({ daily, weekly, monthly }) => ({
    daily: normalizeCandleFetchedAt(daily.at(-1) ?? null),
    weekly: normalizeCandleFetchedAt(weekly.at(-1) ?? null),
    monthly: normalizeCandleFetchedAt(monthly.at(-1) ?? null),
  }));
}

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const expected = digest(legacy());
assert.equal(digest(deferred()), expected, "selected candle timestamps must preserve exact output");

function measure(run: () => unknown) {
  const started = performance.now();
  const result = run();
  const elapsed = performance.now() - started;
  assert.equal(digest(result), expected);
  return elapsed;
}

measure(legacy);
measure(deferred);
const before: number[] = [], after: number[] = [];
for (let round = 0; round < 7; round++) {
  if (round % 2 === 0) {
    before.push(measure(legacy));
    after.push(measure(deferred));
  } else {
    after.push(measure(deferred));
    before.push(measure(legacy));
  }
}
const median = (samples: number[]) => samples.sort((left, right) => left - right)[3];
const legacyMs = median(before), deferredMs = median(after);
console.log(JSON.stringify({
  node: process.version,
  symbols,
  historiesPerSymbol: { daily: 120, weekly: 52, monthly: 24 },
  totalInputTimestamps: symbols * (120 + 52 + 24),
  emittedTimestamps: symbols * 3,
  rounds: 7,
  legacyMedianMs: Number(legacyMs.toFixed(2)),
  deferredMedianMs: Number(deferredMs.toFixed(2)),
  improvementPercent: Number(((1 - deferredMs / legacyMs) * 100).toFixed(1)),
  sha256: expected,
  parity: true,
}, null, 2));
