const POSITIVE = [
  { words: ["fda", "승인", "허가", "clearance"], score: 5 },
  { words: ["임상", "clinical", "phase 3", "phase iii", "endpoint"], score: 4 },
  { words: ["계약", "수주", "contract", "agreement", "purchase order"], score: 4 },
  { words: ["인수", "합병", "merger", "acquisition", "m&a"], score: 4 },
  { words: ["파트너십", "partnership", "collaboration", "license"], score: 3 },
  { words: ["실적 개선", "guidance raised", "raises guidance", "record revenue"], score: 3 },
];
const NEGATIVE = ["희석", "공모", "atm", "전환사채", "convertible", "offering", "bankruptcy", "파산", "상장폐지", "delist", "소송", "lawsuit", "going concern"];

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// The lexicon is fixed for the life of the process, so compile each normalized
// positive group once instead of normalizing and checking every term per title.
const NORMALIZED_POSITIVE = POSITIVE.map((group) => ({
  ...group,
  matcher: new RegExp(group.words.map(normalizeNewsTitle).map(escapeRegExp).join("|")),
}));
const NORMALIZED_NEGATIVE = NEGATIVE.map((word) => ({ word, normalized: normalizeNewsTitle(word) }));

export function normalizeNewsTitle(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, " ").trim();
}

export function scoreNewsTitle(title: string) {
  const normalized = normalizeNewsTitle(title);
  let positiveScore = 0;
  const positiveMatches: string[] = [];
  for (const group of NORMALIZED_POSITIVE) {
    if (!group.matcher.test(normalized)) continue;
    positiveScore += group.score;
    positiveMatches.push(...group.words);
  }
  const negativeMatches: string[] = [];
  for (const entry of NORMALIZED_NEGATIVE) {
    if (normalized.includes(entry.normalized)) negativeMatches.push(entry.word);
  }
  const negativeScore = negativeMatches.length * 5;
  return { normalized, positiveScore, negativeScore, score: positiveScore - negativeScore, positiveMatches, negativeMatches, eligible: positiveScore - negativeScore >= 3 && negativeMatches.length === 0 };
}
