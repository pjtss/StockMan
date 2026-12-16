import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { collectRankedResults } from "../lib/multi-timeframe-bb-ranking";

type Candidate = { id: number; qualifies: boolean; score: number; code: string };
const symbols = 4820;
const limit = 30;
const iterations = 1000;
const compare = (left: Candidate, right: Candidate) => right.score - left.score;
const makeRows = (qualifiedPercent: number) => Array.from({ length: symbols }, (_, id): Candidate => ({
  id,
  qualifies: qualifiedPercent === 100 || id % 100 < qualifiedPercent,
  score: id % 97 / 10,
  code: String(id).padStart(6, "0"),
}));
const legacy = (rows: Candidate[]) => rows.map(row => row.qualifies ? { id: row.id, score: row.score, code: row.code } : null)
  .filter((row): row is { id: number; score: number; code: string } => row !== null)
  .sort((left, right) => right.score - left.score)
  .slice(0, limit);
const optimized = (rows: Candidate[]) => collectRankedResults(
  rows,
  row => row.qualifies ? { id: row.id, score: row.score, code: row.code } : null,
  (left, right) => right.score - left.score,
  limit,
);
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function measure(run: (rows: Candidate[]) => unknown, rows: Candidate[], expected: string) {
  const started = performance.now();
  for (let iteration = 0; iteration < iterations; iteration++) assert.equal(digest(run(rows)), expected);
  return performance.now() - started;
}

const profiles = [1, 20, 50].map(qualifiedPercent => {
  const rows = makeRows(qualifiedPercent);
  const expected = digest(legacy(rows));
  assert.equal(digest(optimized(rows)), expected, `result parity at ${qualifiedPercent}% qualified`);
  measure(legacy, rows, expected);
  measure(optimized, rows, expected);
  const before: number[] = [], after: number[] = [];
  for (let round = 0; round < 7; round++) {
    if (round % 2 === 0) {
      before.push(measure(legacy, rows, expected));
      after.push(measure(optimized, rows, expected));
    } else {
      after.push(measure(optimized, rows, expected));
      before.push(measure(legacy, rows, expected));
    }
  }
  const median = (samples: number[]) => samples.sort((left, right) => left - right)[3];
  const legacyMs = median(before), loopMs = median(after);
  return {
    qualifiedPercent,
    legacyMedianMs: Number(legacyMs.toFixed(2)),
    loopMedianMs: Number(loopMs.toFixed(2)),
    improvementPercent: Number(((1 - loopMs / legacyMs) * 100).toFixed(1)),
    sha256: expected,
  };
});

console.log(JSON.stringify({ node: process.version, symbols, limit, iterationsPerSample: iterations, rounds: 7, profiles, parity: true }, null, 2));
