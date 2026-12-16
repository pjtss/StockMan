import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { normalizeNewsTitle, scoreNewsTitle } from "../lib/news-title-filter";

const POSITIVE = [
  { words: ["fda", "승인", "허가", "clearance"], score: 5 },
  { words: ["임상", "clinical", "phase 3", "phase iii", "endpoint"], score: 4 },
  { words: ["계약", "수주", "contract", "agreement", "purchase order"], score: 4 },
  { words: ["인수", "합병", "merger", "acquisition", "m&a"], score: 4 },
  { words: ["파트너십", "partnership", "collaboration", "license"], score: 3 },
  { words: ["실적 개선", "guidance raised", "raises guidance", "record revenue"], score: 3 },
];
const NEGATIVE = ["희석", "공모", "atm", "전환사채", "convertible", "offering", "bankruptcy", "파산", "상장폐지", "delist", "소송", "lawsuit", "going concern"];
const CACHED_POSITIVE = POSITIVE.map((group) => ({ ...group, normalizedWords: group.words.map(normalizeNewsTitle) }));
const CACHED_NEGATIVE = NEGATIVE.map((word) => ({ word, normalized: normalizeNewsTitle(word) }));
const REGEX_POSITIVE = POSITIVE.map((group) => ({
  ...group,
  matcher: new RegExp(group.words.map(normalizeNewsTitle).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")),
}));

// Reproduce the former per-title dictionary normalization for a stable baseline.
function baseline(title: string) {
  const normalized = normalizeNewsTitle(title);
  const positiveMatches = POSITIVE.filter((group) => group.words.some((word) => normalized.includes(normalizeNewsTitle(word))));
  const negativeMatches = NEGATIVE.filter((word) => normalized.includes(normalizeNewsTitle(word)));
  const positiveScore = positiveMatches.reduce((sum, group) => sum + group.score, 0);
  const negativeScore = negativeMatches.length * 5;
  return { normalized, positiveScore, negativeScore, score: positiveScore - negativeScore, positiveMatches: positiveMatches.flatMap((group) => group.words), negativeMatches, eligible: positiveScore - negativeScore >= 3 && negativeMatches.length === 0 };
}

// Previous optimized path: static terms are normalized once, then checked with includes.
function cachedIncludes(title: string) {
  const normalized = normalizeNewsTitle(title);
  const positiveMatches = CACHED_POSITIVE.filter((group) => group.normalizedWords.some((word) => normalized.includes(word)));
  const negativeMatches = CACHED_NEGATIVE.filter((entry) => normalized.includes(entry.normalized)).map((entry) => entry.word);
  const positiveScore = positiveMatches.reduce((sum, group) => sum + group.score, 0);
  const negativeScore = negativeMatches.length * 5;
  return { normalized, positiveScore, negativeScore, score: positiveScore - negativeScore, positiveMatches: positiveMatches.flatMap((group) => group.words), negativeMatches, eligible: positiveScore - negativeScore >= 3 && negativeMatches.length === 0 };
}

// Previous regex version retained as an allocation-heavy reference.
function regexArrays(title: string) {
  const normalized = normalizeNewsTitle(title);
  const positiveMatches = REGEX_POSITIVE.filter((group) => group.matcher.test(normalized));
  const negativeMatches = CACHED_NEGATIVE.filter((entry) => normalized.includes(entry.normalized)).map((entry) => entry.word);
  const positiveScore = positiveMatches.reduce((sum, group) => sum + group.score, 0);
  const negativeScore = negativeMatches.length * 5;
  return { normalized, positiveScore, negativeScore, score: positiveScore - negativeScore, positiveMatches: positiveMatches.flatMap((group) => group.words), negativeMatches, eligible: positiveScore - negativeScore >= 3 && negativeMatches.length === 0 };
}

const examples = [
  "FDA가 승인한 신약, 임상 phase 3 endpoint 달성",
  "Company announces ATM offering and convertible notes",
  "파트너십 계약 체결, record revenue; going concern risk",
  "Ａｃｑｕｉｓｉｔｉｏｎ & M&A: raises guidance",
  "중립적인 컨퍼런스 참석 및 사업 업데이트",
  "소송 합의 이후 신규 purchase order 확보",
  ...POSITIVE.flatMap((group) => group.words.map((word) => `Headline contains ${word} catalyst`)),
  ...NEGATIVE.map((word) => `Headline contains ${word} risk`),
];
const headlines = Array.from({ length: 512 }, (_, index) => `${examples[index % examples.length]} (${index})`);
for (const title of [...examples, ...headlines]) {
  assert.deepEqual(cachedIncludes(title), baseline(title));
  assert.deepEqual(regexArrays(title), baseline(title));
  assert.deepEqual(scoreNewsTitle(title), baseline(title));
}

const iterations = 80;
function measure(scorer: (title: string) => ReturnType<typeof scoreNewsTitle>) {
  const started = performance.now();
  let checksum = 0;
  for (let iteration = 0; iteration < iterations; iteration++) {
    for (const headline of headlines) checksum += scorer(headline).score;
  }
  return { milliseconds: performance.now() - started, checksum };
}
const scorers = [baseline, cachedIncludes, regexArrays, scoreNewsTitle];
scorers.forEach(measure);
const timings = scorers.map(() => [] as number[]);
for (let round = 0; round < 7; round++) {
  const order = scorers.map((_, index) => scorers[(index + round) % scorers.length]);
  const results = order.map((scorer) => measure(scorer));
  assert.equal(new Set(results.map((result) => result.checksum)).size, 1);
  for (let index = 0; index < order.length; index++) timings[scorers.indexOf(order[index])].push(results[index].milliseconds);
}
const median = (values: number[]) => values.sort((left, right) => left - right)[Math.floor(values.length / 2)];
const baselineMs = median(timings[0]);
const cachedIncludesMs = median(timings[1]);
const regexArraysMs = median(timings[2]);
const singlePassMs = median(timings[3]);
console.log(JSON.stringify({
  baselineMs: Number(baselineMs.toFixed(2)),
  cachedIncludesMs: Number(cachedIncludesMs.toFixed(2)),
  regexArraysMs: Number(regexArraysMs.toFixed(2)),
  regexSinglePassMs: Number(singlePassMs.toFixed(2)),
  totalImprovementPercent: Number(((1 - singlePassMs / baselineMs) * 100).toFixed(1)),
  incrementalImprovementPercent: Number(((1 - singlePassMs / regexArraysMs) * 100).toFixed(1)),
  headlinesPerRound: headlines.length * iterations,
  rounds: timings[0].length,
  keywordsNormalizedPerHeadlineBefore: POSITIVE.reduce((sum, group) => sum + group.words.length, 0) + NEGATIVE.length,
  keywordsNormalizedPerHeadlineAfter: 0,
}, null, 2));
