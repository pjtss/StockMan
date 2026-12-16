import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { normalizeNewsTitle, scoreNewsTitle } from "../lib/news-title-filter";

function twoPassNormalizer(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();
}

const punctuation = ["—", "＆", "/", "：", "…", "\t", "  ", "\n", "　"];
const terms = ["ＦＤＡ", "임상", "PHASE 3", "purchase order", "going concern", "ＡＴＭ", "회사의  실적", "M&A", "합병", "중립적"];
const headlines = Array.from({ length: 512 }, (_, index) => `  ${terms[index % terms.length]}${punctuation[(index * 3) % punctuation.length]} FDA  ${terms[(index * 7 + 2) % terms.length]}!!! ${punctuation[(index * 5 + 4) % punctuation.length]} update (${index})  `);

const positive = [
  { words: ["fda", "승인", "허가", "clearance"], score: 5 },
  { words: ["임상", "clinical", "phase 3", "phase iii", "endpoint"], score: 4 },
  { words: ["계약", "수주", "contract", "agreement", "purchase order"], score: 4 },
  { words: ["인수", "합병", "merger", "acquisition", "m&a"], score: 4 },
  { words: ["파트너십", "partnership", "collaboration", "license"], score: 3 },
  { words: ["실적 개선", "guidance raised", "raises guidance", "record revenue"], score: 3 },
].map((group) => ({ ...group, matcher: new RegExp(group.words.map(normalizeNewsTitle).join("|")) }));
const negative = ["희석", "공모", "atm", "전환사채", "convertible", "offering", "bankruptcy", "파산", "상장폐지", "delist", "소송", "lawsuit", "going concern"].map((word) => [word, normalizeNewsTitle(word)]);

function scoreWithNormalizer(title: string, normalizer: (value: string) => string) {
  const normalized = normalizer(title);
  let positiveScore = 0;
  const positiveMatches: string[] = [];
  for (const group of positive) {
    if (!group.matcher.test(normalized)) continue;
    positiveScore += group.score;
    positiveMatches.push(...group.words);
  }
  const negativeMatches = negative.filter(([, word]) => normalized.includes(word)).map(([word]) => word);
  const negativeScore = negativeMatches.length * 5;
  return { normalized, positiveScore, negativeScore, score: positiveScore - negativeScore, positiveMatches, negativeMatches, eligible: positiveScore - negativeScore >= 3 && negativeMatches.length === 0 };
}

for (const headline of headlines) {
  assert.equal(normalizeNewsTitle(headline), twoPassNormalizer(headline));
  assert.deepEqual(scoreWithNormalizer(headline, twoPassNormalizer), scoreNewsTitle(headline));
}

function measure(normalizer: (value: string) => string, includeScoring: boolean) {
  const started = performance.now();
  let checksum = 0;
  for (let iteration = 0; iteration < 80; iteration++) {
    for (const headline of headlines) checksum += includeScoring ? scoreWithNormalizer(headline, normalizer).score : normalizer(headline).length;
  }
  return { milliseconds: performance.now() - started, checksum };
}

const normalizers = [twoPassNormalizer, normalizeNewsTitle];
for (const normalizer of normalizers) {
  measure(normalizer, false);
  measure(normalizer, true);
}
const normalizeTimings = normalizers.map(() => [] as number[]);
const scoreTimings = normalizers.map(() => [] as number[]);
for (let round = 0; round < 7; round++) {
  const order = normalizers.map((_, index) => normalizers[(index + round) % normalizers.length]);
  const normalized = order.map((normalizer) => measure(normalizer, false));
  const scored = order.map((normalizer) => measure(normalizer, true));
  assert.equal(new Set(normalized.map((result) => result.checksum)).size, 1);
  assert.equal(new Set(scored.map((result) => result.checksum)).size, 1);
  for (let index = 0; index < order.length; index++) {
    const scorerIndex = normalizers.indexOf(order[index]);
    normalizeTimings[scorerIndex].push(normalized[index].milliseconds);
    scoreTimings[scorerIndex].push(scored[index].milliseconds);
  }
}

const median = (values: number[]) => values.sort((left, right) => left - right)[Math.floor(values.length / 2)];
const twoPassMs = median(normalizeTimings[0]);
const singlePassMs = median(normalizeTimings[1]);
const twoPassScoreMs = median(scoreTimings[0]);
const singlePassScoreMs = median(scoreTimings[1]);
console.log(JSON.stringify({
  normalizeTwoPassMs: Number(twoPassMs.toFixed(2)),
  normalizeCombinedMs: Number(singlePassMs.toFixed(2)),
  normalizeImprovementPercent: Number(((1 - singlePassMs / twoPassMs) * 100).toFixed(1)),
  scoreTwoPassMs: Number(twoPassScoreMs.toFixed(2)),
  scoreCombinedMs: Number(singlePassScoreMs.toFixed(2)),
  scoreImprovementPercent: Number(((1 - singlePassScoreMs / twoPassScoreMs) * 100).toFixed(1)),
  normalizedHeadlinesPerRound: headlines.length * 80,
  rounds: normalizeTimings[0].length,
  parity: true,
}, null, 2));
