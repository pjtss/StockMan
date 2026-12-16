import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { decodeHTML } from "entities";
import { extractMarketRssCoreSummary, takeFirstMarketRssSentences } from "../lib/market-rss-summary";

const corpus = Array.from({ length: 256 }, (_, index) => Array.from({ length: 180 }, (_, sentence) =>
  `Company ${index} reports quarterly revenue growth of ${sentence + 1} percent. Investors expect continued market expansion in fiscal year ${2026 + sentence}.`
).join(" "));
const reference = (body: string) => body.split(/(?<=[.!?])\s+(?=[A-Z“"'])/).map((part) => part.trim()).filter(Boolean).slice(0, 3);
for (const body of corpus) assert.deepEqual(takeFirstMarketRssSentences(body, 3), reference(body));

const LEGACY_BOILERPLATE_START = /^(?:about (?:the )?(?:company|us)|forward-looking statements|investor relations|media contact|contact information|source:|view source version|to view this release|for more information,? visit)\b/i;
const LEGACY_METADATA_ONLY_SUMMARY = /^(?:Filed:\s*\d{4}-\d{2}-\d{2}\s+Acc(?:ession)?\s*No:|News\s+Category\s+Alert\s+Markets\s+What\s+You\s+Need\s+To\s+Know\s+Trader\s+Alerts\b)/i;
function legacyToPlainText(input: string) {
  let text = input
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  for (let pass = 0; pass < 3; pass++) {
    const decoded = decodeHTML(text);
    if (decoded === text) break;
    text = decoded;
  }
  return text
    .replace(/(\d)\.\s+(?=\d)/g, "$1.")
    .trimStart()
    .replace(/^[A-Z][A-Z .'-]+,\s+[A-Z][a-z]{2,9}\.?\s+\d{1,2},\s+\d{4}\s+\(GLOBE NEWSWIRE\)\s*(?:--|[-–—])\s*/i, "")
    .normalize("NFC");
}
function legacyExtractMarketRssCoreSummary(input: unknown, fallback = "") {
  const fallbackText = () => typeof fallback === "string"
    ? legacyToPlainText(fallback).replace(/\s+\|\s+[A-Z0-9.-]+\s+Stock News$/i, "").replace(/\s+/g, " ").trim()
    : "";
  if (typeof input !== "string" || !input.trim()) return fallbackText();
  const text = legacyToPlainText(input);
  const normalizedInput = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (LEGACY_METADATA_ONLY_SUMMARY.test(normalizedInput)) return fallbackText();
  const lines = normalizedInput.split(/\r?\n/).map((line) => line.replace(/[\t\f\v ]+/g, " ").trim()).filter(Boolean);
  const bodyLines: string[] = [];
  for (const line of lines) {
    if (LEGACY_BOILERPLATE_START.test(line)) break;
    if (bodyLines.at(-1) !== line) bodyLines.push(line);
  }
  const body = bodyLines.join(" ").replace(/\s+/g, " ").trim();
  if (!body) return fallbackText();
  const sentences = body.split(/(?<=[.!?])\s+(?=[A-Z“"'])/).map((part) => part.trim()).filter(Boolean);
  const coreSentences: string[] = [];
  for (const sentence of sentences) {
    if (LEGACY_BOILERPLATE_START.test(sentence)) break;
    coreSentences.push(sentence);
    if (coreSentences.length >= 3) break;
  }
  let result = coreSentences.join(" ");
  if (result.length > 600) {
    const clipped = result.slice(0, 601);
    const boundary = clipped.lastIndexOf(" ");
    result = clipped.slice(0, boundary > 360 ? boundary : 600).trimEnd();
  }
  return result || fallbackText();
}

function measure(run: (body: string) => string[]) {
  let checksum = 0;
  const started = performance.now();
  for (let iteration = 0; iteration < 12; iteration++) for (const body of corpus) checksum += run(body).join(" ").length;
  return { milliseconds: performance.now() - started, checksum };
}
const variants = [(body: string) => reference(body), (body: string) => takeFirstMarketRssSentences(body, 3)];
const timings = variants.map(() => [] as number[]);
for (let round = 0; round < 9; round++) {
  const order = variants.map((_, index) => variants[(index + round) % variants.length]);
  const results = order.map(measure);
  assert.equal(results[0].checksum, results[1].checksum);
  order.forEach((variant, index) => timings[variants.indexOf(variant)].push(results[index].milliseconds));
}
const median = (values: number[]) => values.sort((left, right) => left - right)[4];
const referenceMs = median(timings[0]);
const boundedMs = median(timings[1]);
console.log(JSON.stringify({ summariesPerRound: corpus.length, sentencesPerSummary: 180, iterationsPerRound: 12, rounds: 9, referenceMs: Number(referenceMs.toFixed(2)), boundedMs: Number(boundedMs.toFixed(2)), improvementPercent: Number(((1 - boundedMs / referenceMs) * 100).toFixed(1)), parity: true }, null, 2));

const fullSummaryCorpus = Array.from({ length: 256 }, (_, index) => Array.from({ length: 180 }, (_, sentence) =>
  `<p>Company ${index} reports quarterly revenue growth of ${sentence + 1} percent. Investors expect continued market expansion in fiscal year ${2026 + sentence}.</p>`
).join(" "));
for (const input of fullSummaryCorpus) assert.equal(extractMarketRssCoreSummary(input), legacyExtractMarketRssCoreSummary(input));
function measureFull(run: (input: string) => string) {
  let checksum = 0;
  const started = performance.now();
  for (let iteration = 0; iteration < 6; iteration++) for (const input of fullSummaryCorpus) checksum += run(input).length;
  return { milliseconds: performance.now() - started, checksum };
}
const fullVariants = [legacyExtractMarketRssCoreSummary, extractMarketRssCoreSummary];
const fullTimings = fullVariants.map(() => [] as number[]);
for (let round = 0; round < 9; round++) {
  const order = fullVariants.map((_, index) => fullVariants[(index + round) % fullVariants.length]);
  const results = order.map(measureFull);
  assert.equal(results[0].checksum, results[1].checksum);
  order.forEach((variant, index) => fullTimings[fullVariants.indexOf(variant)].push(results[index].milliseconds));
}
const fullReferenceMs = median(fullTimings[0]);
const fullCurrentMs = median(fullTimings[1]);
console.log(JSON.stringify({ fullExtractor: { summariesPerRound: fullSummaryCorpus.length, markupSentencesPerSummary: 180, iterationsPerRound: 6, rounds: 9, legacyMs: Number(fullReferenceMs.toFixed(2)), currentMs: Number(fullCurrentMs.toFixed(2)), improvementPercent: Number(((1 - fullCurrentMs / fullReferenceMs) * 100).toFixed(1)), fullOutputParity: true } }, null, 2));
