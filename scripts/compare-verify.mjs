import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isValidIsoDateTime, isValidVerifyScopeManifest } from "./verify-scope.mjs";

function main() {
const [baselinePath, currentPath, thresholdArg = "0.2"] = process.argv.slice(2);
if (!baselinePath || !currentPath) {
  console.error("Usage: node scripts/compare-verify.mjs <baseline.json> <current.json> [threshold]");
  process.exitCode = 2;
  return;
}
const threshold = Number(thresholdArg);
if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(thresholdArg) || !Number.isFinite(threshold) || threshold < 0) {
  console.error("Threshold must be a non-negative number.");
  process.exitCode = 2;
  return;
}
function readJsonFile(path, label) {
  let contents;
  try {
    contents = readFileSync(path, "utf8");
  } catch (error) {
    return { error: `${label} file could not be read (${typeof error?.code === "string" ? error.code : "UNKNOWN"})` };
  }
  try {
    return { value: JSON.parse(contents) };
  } catch {
    return { error: `${label} file is not valid JSON` };
  }
}
const baselineRead = readJsonFile(baselinePath, "baseline");
const currentRead = readJsonFile(currentPath, "current");
if (baselineRead.error || currentRead.error) {
  console.log(JSON.stringify({ ok: false, measurementStatus: "INVALID", invalidMeasurements: [baselineRead.error, currentRead.error].filter(Boolean) }, null, 2));
  process.exitCode = 1;
  return;
}
const baseline = baselineRead.value;
const current = currentRead.value;
function measurementIssues(measurement, label) {
  const issues = [];
  if (!measurement || typeof measurement !== "object" || Array.isArray(measurement)) {
    return [`${label} measurement must be a JSON object`];
  }
  if (measurement?.ok !== true) issues.push(`${label}.ok must be true`);
  if (!measurement?.environment || typeof measurement.environment !== "object") {
    issues.push(`${label}.environment is missing`);
  } else {
    for (const key of ["node", "platform", "arch"]) {
      if (typeof measurement.environment[key] !== "string" || !measurement.environment[key]) issues.push(`${label}.environment.${key} is missing`);
    }
    if (!Number.isInteger(measurement.environment.cpuCount) || measurement.environment.cpuCount < 1) issues.push(`${label}.environment.cpuCount is invalid`);
  }
  if (!measurement?.metadata || typeof measurement.metadata !== "object") {
    issues.push(`${label}.metadata is missing`);
  } else {
    if (!isValidIsoDateTime(measurement.metadata.generatedAt)) issues.push(`${label}.metadata.generatedAt is invalid`);
    if (typeof measurement.metadata.gitHead !== "string" || !measurement.metadata.gitHead.trim()) issues.push(`${label}.metadata.gitHead is missing`);
    if (typeof measurement.metadata.workingTreeDirty !== "boolean") issues.push(`${label}.metadata.workingTreeDirty is invalid`);
  }
  if (!Array.isArray(measurement?.stages) || measurement.stages.length === 0) {
    issues.push(`${label}.stages must contain at least one stage`);
    return issues;
  }
  const seenNames = new Set();
  for (const [index, stage] of measurement.stages.entries()) {
    if (!stage || typeof stage.name !== "string" || !stage.name.trim()) {
      issues.push(`${label}.stages[${index}].name is invalid`);
      continue;
    }
    if (seenNames.has(stage.name)) issues.push(`${label}.stages contains duplicate stage '${stage.name}'`);
    seenNames.add(stage.name);
    if (stage.status !== "passed") issues.push(`${label}.stages.${stage.name} did not pass`);
    if (typeof stage.durationMs !== "number" || !Number.isFinite(stage.durationMs) || stage.durationMs < 0) {
      issues.push(`${label}.stages.${stage.name}.durationMs is invalid`);
    } else if (label === "baseline" && stage.durationMs === 0) {
      issues.push(`${label}.stages.${stage.name}.durationMs must be greater than zero for percentage comparison`);
    }
  }
  return issues;
}
const invalidMeasurements = [
  ...measurementIssues(baseline, "baseline"),
  ...measurementIssues(current, "current"),
];
if (invalidMeasurements.length) {
  console.log(JSON.stringify({ ok: false, measurementStatus: "INVALID", invalidMeasurements }, null, 2));
  process.exitCode = 1;
  return;
}
const manifestRead = readJsonFile(resolve(process.cwd(), "config/verify-scope.json"), "verify-scope manifest");
if (manifestRead.error) {
  console.log(JSON.stringify({ ok: false, measurementStatus: "INVALID", invalidMeasurements: [manifestRead.error] }, null, 2));
  process.exitCode = 1;
  return;
}
const scopeManifest = manifestRead.value;
if (!isValidVerifyScopeManifest(scopeManifest)) {
  console.log(JSON.stringify({ ok: false, measurementStatus: "INVALID", invalidMeasurements: ["verify-scope manifest is invalid"] }, null, 2));
  process.exitCode = 1;
  return;
}
const environmentKeys = ["node", "platform", "arch", "cpuCount"];
const environmentDifferences = environmentKeys.filter((key) => baseline.environment?.[key] !== current.environment?.[key]);
const gitHeadsKnown = baseline.metadata.gitHead !== "UNKNOWN" && current.metadata.gitHead !== "UNKNOWN";
const commitDifference = gitHeadsKnown && baseline.metadata.gitHead !== current.metadata.gitHead;
const dirtyWorktree = baseline.metadata.workingTreeDirty || current.metadata.workingTreeDirty;
const codeDifference = commitDifference;
const codeConfidenceIssue = !gitHeadsKnown || commitDifference || dirtyWorktree;
const before = new Map((baseline.stages ?? []).map((stage) => [stage.name, stage.durationMs]));
const baselineNames = [...before.keys()];
const currentNames = (current.stages ?? []).map((stage) => stage.name);
const missingStages = baselineNames.filter((name) => !currentNames.includes(name));
const newStages = currentNames.filter((name) => !baselineNames.includes(name));
const approvedStages = new Set(scopeManifest.approvedStages ?? []);
const unapprovedStages = currentNames.filter((name) => !approvedStages.has(name));
const missingApprovedStages = [...approvedStages].filter((name) => !currentNames.includes(name));
const comparisons = (current.stages ?? []).map((stage) => {
  const baselineMs = before.get(stage.name);
  const changeRatio = typeof baselineMs === "number" && baselineMs > 0 ? (stage.durationMs - baselineMs) / baselineMs : null;
  return { name: stage.name, baselineMs: baselineMs ?? null, currentMs: stage.durationMs, changeRatio, status: changeRatio !== null && changeRatio > threshold ? "REGRESSED" : "OK" };
});
const result = {
  ok: comparisons.every((item) => item.status === "OK") && environmentDifferences.length === 0 && missingStages.length === 0 && newStages.length === 0 && unapprovedStages.length === 0 && missingApprovedStages.length === 0,
  threshold,
  environmentStatus: environmentDifferences.length ? "ENVIRONMENT_MISMATCH" : "MATCH",
  confidence: environmentDifferences.length || codeConfidenceIssue ? "LOW" : "HIGH",
  recommendation: environmentDifferences.length ? "재측정: 기준 결과와 동일한 실행 환경을 사용하세요." : !gitHeadsKnown ? "Git HEAD를 확인할 수 있는 저장소에서 재측정하세요." : dirtyWorktree ? "깨끗한 작업 트리에서 재측정하세요." : commitDifference ? "기준선과 동일한 커밋에서 재측정하거나 코드 변경 영향을 별도로 검토하세요." : "현재 비교 결과를 성능 회귀 판정에 사용할 수 있습니다.",
  environmentDifferences,
  codeStatus: !gitHeadsKnown ? "CODE_UNKNOWN" : dirtyWorktree ? "WORKTREE_DIRTY" : commitDifference ? "CODE_MISMATCH" : "MATCH",
  codeDifference,
  missingStages,
  newStages,
  unapprovedStages,
  missingApprovedStages,
  scopeStatus: missingStages.length || newStages.length || unapprovedStages.length || missingApprovedStages.length ? "REVIEW_REQUIRED" : "APPROVED",
  comparisons,
};
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
}

main();
