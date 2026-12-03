import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const top100Root = path.join(repoRoot, "docs", "company-analysis", "top100");
const markets = [
  {
    market: "KR",
    snapshot: "KR-2026-11-18.json",
    index: path.join(top100Root, "KR", "README.md"),
    idPattern: /^KR-\d{8}$/,
    sourcePattern: /https:\/\/(?:dart\.fss\.or\.kr|opendart\.fss\.or\.kr)\//,
  },
  {
    market: "US",
    snapshot: "US-2026-11-17-r02.json",
    index: path.join(top100Root, "US", "README.md"),
    idPattern: /^US-\d{10}$/,
    sourcePattern: /https:\/\/(?:www\.)?sec\.gov\//,
  },
];

const errors = [];
const summaries = [];
const fail = (market, message) => errors.push(`${market}: ${message}`);
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const relativeUrl = (from, to) => path.relative(path.dirname(from), to).split(path.sep).join("/");

for (const config of markets) {
  const snapshotPath = path.join(top100Root, "snapshots", config.snapshot);
  if (!fs.existsSync(snapshotPath)) {
    fail(config.market, `snapshot missing: ${config.snapshot}`);
    continue;
  }
  if (!fs.existsSync(config.index)) {
    fail(config.market, `index missing: ${path.relative(repoRoot, config.index)}`);
    continue;
  }

  const snapshot = readJson(snapshotPath);
  const rows = snapshot.rows;
  const indexLines = fs.readFileSync(config.index, "utf8").split(/\r?\n/);
  const issuerIds = new Set();
  const tickers = new Set();
  const statusCounts = { complete: 0, "in-progress": 0, "not-started": 0 };

  if (snapshot.market !== config.market) fail(config.market, `snapshot market is ${snapshot.market}`);
  if (rows.length !== 100) fail(config.market, `expected 100 rows, found ${rows.length}`);

  rows.forEach((row, index) => {
    const rank = index + 1;
    const prefix = `rank ${rank}`;
    if (row.rank !== rank) fail(config.market, `${prefix}: expected contiguous rank ${rank}, found ${row.rank}`);
    if (!config.idPattern.test(row.issuerId ?? "")) fail(config.market, `${prefix}: invalid issuerId ${row.issuerId}`);
    if (issuerIds.has(row.issuerId)) fail(config.market, `${prefix}: duplicate issuerId ${row.issuerId}`);
    issuerIds.add(row.issuerId);
    if (!row.primaryTicker || tickers.has(row.primaryTicker)) fail(config.market, `${prefix}: missing or duplicate primaryTicker ${row.primaryTicker}`);
    tickers.add(row.primaryTicker);
    if (row.securityType !== "COMMON_STOCK" || row.active !== true) fail(config.market, `${prefix}: inactive or non-common instrument`);
    if (!Array.isArray(row.securityClasses) || row.securityClasses.length === 0 || new Set(row.securityClasses).size !== row.securityClasses.length) {
      fail(config.market, `${prefix}: securityClasses missing or duplicated`);
    }
    if (!Number.isFinite(row.marketCap) || row.marketCap <= 0 || !row.currency || !row.priceAsOfDate) {
      fail(config.market, `${prefix}: market-cap fields are incomplete`);
    }
    if (!(row.assessmentStatus in statusCounts)) fail(config.market, `${prefix}: invalid assessmentStatus ${row.assessmentStatus}`);
    else statusCounts[row.assessmentStatus] += 1;
    if (!row.dossierPath) {
      fail(config.market, `${prefix}: dossierPath missing`);
      return;
    }

    const dossierPath = path.resolve(path.dirname(snapshotPath), row.dossierPath);
    const relativeToRepo = path.relative(repoRoot, dossierPath);
    if (relativeToRepo.startsWith("..") || path.isAbsolute(relativeToRepo)) {
      fail(config.market, `${prefix}: dossierPath escapes repository`);
      return;
    }
    if (!fs.existsSync(dossierPath) || !fs.statSync(dossierPath).isFile()) {
      fail(config.market, `${prefix}: dossier not found at ${row.dossierPath}`);
      return;
    }

    const dossier = fs.readFileSync(dossierPath, "utf8");
    if (dossier.includes("\uFFFD") || /[^\x09\x0A\x0D\x20-\uFFFF]/u.test(dossier)) {
      fail(config.market, `${prefix}: dossier has invalid UTF-8 or control characters`);
    }
    if (!config.sourcePattern.test(dossier)) fail(config.market, `${prefix}: official filing source link missing`);
    if (!dossier.includes(row.issuerId)) {
      const isLegacyUsDossier = config.market === "US" && relativeToRepo.includes(`${path.sep}us${path.sep}trillion-dollar${path.sep}`);
      const hasSnapshotCrosswalk = (row.notes ?? []).some((note) => /CIK confirmed|SEC CIK 일치 확인/i.test(note));
      if (!isLegacyUsDossier || !hasSnapshotCrosswalk) fail(config.market, `${prefix}: dossier issuer ID does not match ${row.issuerId}`);
    }
    if (row.assessmentStatus === "complete") {
      const hasCashAssessment = /현금창출력|Cash generation/i.test(dossier);
      const hasSoundnessAssessment = /재무건전성|Financial soundness/i.test(dossier);
      const hasCounterevidence = /반대 근거|counterevidence|counterargument|risk/i.test(dossier);
      if (!hasCashAssessment || !hasSoundnessAssessment || !hasCounterevidence) {
        fail(config.market, `${prefix}: complete status lacks required assessment or counterevidence`);
      }
    }

    const indexLine = config.market === "US"
      ? indexLines.find((line) => line.startsWith(`- ${rank}. `))
      : indexLines.find((line) => line.includes(`rank ${rank};`));
    if (!indexLine) {
      fail(config.market, `${prefix}: index row missing`);
      return;
    }
    if (!indexLine.includes(`(${row.primaryTicker})`)) fail(config.market, `${prefix}: index ticker does not match ${row.primaryTicker}`);
    const linkMatch = indexLine.match(/\]\(([^)]+)\)/);
    if (!linkMatch) {
      fail(config.market, `${prefix}: index dossier link missing`);
      return;
    }
    const indexTarget = path.resolve(path.dirname(config.index), linkMatch[1]);
    if (path.resolve(indexTarget) !== path.resolve(dossierPath)) {
      fail(config.market, `${prefix}: index path does not match snapshot dossierPath`);
    }
  });

  summaries.push({ market: config.market, rows: rows.length, statusCounts });
}

if (errors.length) {
  console.error(`Company top100 validation failed (${errors.length} issues):`);
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  for (const summary of summaries) {
    console.log(`${summary.market} top100 OK: ${summary.rows} rows; ${summary.statusCounts.complete} complete, ${summary.statusCounts["in-progress"]} in-progress, ${summary.statusCounts["not-started"]} not-started`);
  }
}
