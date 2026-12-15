import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { pathToFileURL } from "node:url";

const areas = ["lib", "app", "components"];

export function summarizeCoverage(report, root = process.cwd()) {
  if (!report || typeof report !== "object" || !report.total) throw new Error("INVALID_COVERAGE_SUMMARY");
  const groups = Object.fromEntries(areas.map(area => [area, { files: 0, zeroLineFiles: 0, lines: { total: 0, covered: 0 }, branches: { total: 0, covered: 0 } }]));
  const uncovered = [];
  for (const [file, metrics] of Object.entries(report)) {
    if (file === "total") continue;
    const path = relative(root, file).replaceAll("\\", "/");
    const area = path.split("/")[0];
    if (!areas.includes(area)) continue;
    for (const metric of ["lines", "branches"]) {
      const value = metrics?.[metric];
      if (!value || !Number.isSafeInteger(value.total) || !Number.isSafeInteger(value.covered) ||
          value.total < 0 || value.covered < 0 || value.covered > value.total) throw new Error("INVALID_COVERAGE_METRIC");
      groups[area][metric].total += value.total;
      groups[area][metric].covered += value.covered;
    }
    groups[area].files++;
    if (metrics.lines.total > 0 && metrics.lines.covered === 0) {
      groups[area].zeroLineFiles++;
      uncovered.push({ path, lines: metrics.lines.total });
    }
  }
  for (const group of Object.values(groups)) {
    for (const metric of [group.lines, group.branches]) {
      metric.percent = metric.total ? Math.round(10000 * metric.covered / metric.total) / 100 : null;
    }
  }
  uncovered.sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path));
  return { areas: groups, largestUncoveredFiles: uncovered.slice(0, 20) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (!process.argv[2]) throw new Error("Usage: node scripts/summarize-coverage.mjs <coverage-summary.json>");
  console.log(JSON.stringify(summarizeCoverage(JSON.parse(readFileSync(process.argv[2], "utf8"))), null, 2));
}
