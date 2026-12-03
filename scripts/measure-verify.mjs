import { spawnSync } from "node:child_process";
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import os from "node:os";
import { createChildStageError, createEmittedMeasurement, createFailedStageResult, persistMeasurement } from "./verify-measure-failure.mjs";

function main() {
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const stages = [
  ["test", ["test", "--", "--run"]],
  ["typecheck", ["run", "typecheck"]],
  ["docs", ["run", "docs:check"]],
  ["verifyScope", ["run", "audit:verify-scope"]],
  ["kisBoundary", ["run", "audit:kis-boundary"]],
  ["cron", ["run", "cron:check"]],
  ["build", ["run", "build"]],
];
const startedAt = Date.now();
const results = [];
const outputIndex = process.argv.indexOf("--out");
const outputPath = outputIndex >= 0 ? process.argv[outputIndex + 1] : null;
if (outputIndex >= 0 && !outputPath) {
  console.error("measure:verify requires a file path after --out");
  process.exitCode = 2;
  return;
}
function emit(result) {
  let persistence = { saved: true };
  if (outputPath) {
    persistence = persistMeasurement(outputPath, result, {
      mkdir: mkdirSync,
      writeFile: writeFileSync,
      rename: renameSync,
      remove: unlinkSync,
      resolvePath: resolve,
      dirnamePath: dirname,
    });
  }
  const emittedResult = createEmittedMeasurement(result, persistence);
  console.log(JSON.stringify(emittedResult, null, 2));
  return persistence.saved ? null : persistence;
}
function gitValue(args, fallback) {
  try { return execFileSync("git", args, { encoding: "utf8" }).trim() || fallback; } catch { return fallback; }
}
const environment = { node: process.version, platform: process.platform, arch: process.arch, cpuCount: os.cpus().length };
const metadata = {
  generatedAt: new Date().toISOString(),
  gitHead: gitValue(["rev-parse", "HEAD"], "UNKNOWN"),
  workingTreeDirty: Boolean(gitValue(["status", "--porcelain"], "")),
};
for (const [name, args] of stages) {
  const stageStartedAt = Date.now();
  try {
    const command = process.platform === "win32" ? process.env.ComSpec : npm;
    const commandArgs = process.platform === "win32" ? ["/d", "/s", "/c", [npm, ...args].join(" ")] : args;
    const result = spawnSync(command, commandArgs, { stdio: "inherit", env: process.env, shell: false });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw createChildStageError(result);
    }
    results.push({ name, status: "passed", durationMs: Date.now() - stageStartedAt });
  } catch (error) {
    results.push(createFailedStageResult(name, Date.now() - stageStartedAt, error));
    const outputFailure = emit({ ok: false, environment, metadata, totalDurationMs: Date.now() - startedAt, stages: results });
    process.exitCode = outputFailure ? 1 : typeof error?.status === "number" ? error.status : 1;
    return;
  }
}
if (emit({ ok: true, environment, metadata, totalDurationMs: Date.now() - startedAt, stages: results })) process.exitCode = 1;
}

main();
