import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isValidCalendarDate, isValidIsoDateTime, isValidVerifyScopeManifest } from "./verify-scope.mjs";

const scriptPath = join(process.cwd(), "scripts", "compare-verify.mjs");
const tempDirectories = [];

function writeResult(directory, name, gitHead, overrides = {}) {
  const approvedStages = JSON.parse(readFileSync(join(process.cwd(), "config", "verify-scope.json"), "utf8")).approvedStages;
  const result = {
    ok: true,
    environment: { node: process.version, platform: process.platform, arch: process.arch, cpuCount: 8 },
    metadata: { generatedAt: "2026-09-13T00:00:00.000Z", gitHead, workingTreeDirty: false },
    stages: approvedStages.map((stage) => ({ name: stage, status: "passed", durationMs: 100 })),
    ...overrides,
  };
  const path = join(directory, name);
  writeFileSync(path, `${JSON.stringify(result)}\n`);
  return path;
}

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("verify comparison metadata", () => {
  it("accepts only object manifests with valid approval metadata and unique stages", () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), "config", "verify-scope.json"), "utf8"));
    expect(isValidVerifyScopeManifest(manifest)).toBe(true);
    expect(isValidVerifyScopeManifest(null)).toBe(false);
    expect(isValidVerifyScopeManifest({ ...manifest, approvedAt: "2026-02-30" })).toBe(false);
    expect(isValidVerifyScopeManifest({ ...manifest, approvedStages: ["test", "test"] })).toBe(false);
  });

  it.each(["", " ", "0x1", "-0.1", "NaN"])("rejects malformed threshold %j", (threshold) => {
    const result = spawnSync(process.execPath, [scriptPath, "baseline.json", "current.json", threshold], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Threshold must be a non-negative number.");
  });

  it("validates approval dates as real Gregorian calendar dates", () => {
    expect(isValidCalendarDate("2024-02-29")).toBe(true);
    expect(isValidCalendarDate("2026-02-29")).toBe(false);
    expect(isValidCalendarDate("2026-04-31")).toBe(false);
    expect(isValidCalendarDate("2026-4-03")).toBe(false);
  });

  it("reports an unreadable measurement without exposing its file path", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const current = writeResult(directory, "current.json", "same-commit");
    const missing = join(directory, "private-baseline-path.json");
    const result = spawnSync(process.execPath, [scriptPath, missing, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("");
    expect(result.stdout).not.toContain(missing);
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false, measurementStatus: "INVALID", invalidMeasurements: ["baseline file could not be read (ENOENT)"],
    });
  });

  it("reports malformed measurement JSON without a parser stack trace", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const malformed = join(directory, "broken.json");
    writeFileSync(malformed, "{ broken json");
    const current = writeResult(directory, "current.json", "same-commit");
    const result = spawnSync(process.execPath, [scriptPath, malformed, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("");
    expect(result.stdout).not.toContain(malformed);
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false, measurementStatus: "INVALID", invalidMeasurements: ["baseline file is not valid JSON"],
    });
  });

  it.each(["null", "[]"])("rejects parsed measurement value %s because it is not an object", (json) => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const invalid = join(directory, "invalid.json");
    writeFileSync(invalid, json);
    const current = writeResult(directory, "current.json", "same-commit");
    const result = spawnSync(process.execPath, [scriptPath, invalid, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout).invalidMeasurements).toContain("baseline measurement must be a JSON object");
  });

  it("accepts only real UTC ISO timestamps for measurement provenance", () => {
    expect(isValidIsoDateTime("2026-12-02T12:30:45.123Z")).toBe(true);
    expect(isValidIsoDateTime("2026-02-30T12:30:45.123Z")).toBe(false);
    expect(isValidIsoDateTime("2026-12-02")).toBe(false);
    expect(isValidIsoDateTime("2026-12-02T12:30:45Z")).toBe(false);
  });

  it("keeps high confidence for the same commit", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const baseline = writeResult(directory, "baseline.json", "same-commit");
    const current = writeResult(directory, "current.json", "same-commit");
    const result = spawnSync(process.execPath, [scriptPath, baseline, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(0);
    const output = JSON.parse(result.stdout.slice(result.stdout.indexOf("{")).trim());
    expect(output).toMatchObject({ ok: true, codeStatus: "MATCH", confidence: "HIGH", scopeStatus: "APPROVED" });
  });

  it("lowers confidence when commits differ without masking stage results", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const baseline = writeResult(directory, "baseline.json", "old-commit");
    const current = writeResult(directory, "current.json", "new-commit");
    const result = spawnSync(process.execPath, [scriptPath, baseline, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(0);
    const output = JSON.parse(result.stdout.slice(result.stdout.indexOf("{")).trim());
    expect(output).toMatchObject({ ok: true, codeStatus: "CODE_MISMATCH", codeDifference: true, confidence: "LOW", scopeStatus: "APPROVED" });
  });

  it("fails the comparison when execution environments differ", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const baseline = writeResult(directory, "baseline.json", "same-commit");
    const current = writeResult(directory, "current.json", "same-commit", {
      environment: { node: process.version, platform: "different-platform", arch: process.arch, cpuCount: 8 },
    });
    const result = spawnSync(process.execPath, [scriptPath, baseline, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(1);
    const output = JSON.parse(result.stdout);
    expect(output).toMatchObject({ ok: false, environmentStatus: "ENVIRONMENT_MISMATCH", confidence: "LOW" });
    expect(output.recommendation).toContain("재측정");
  });

  it("rejects a failed current verification even when its duration is below the regression threshold", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const baseline = writeResult(directory, "baseline.json", "same-commit");
    const current = writeResult(directory, "current.json", "same-commit", {
      ok: false,
      stages: [{ name: "test", status: "failed", durationMs: 50 }],
    });
    const result = spawnSync(process.execPath, [scriptPath, baseline, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(1);
    const output = JSON.parse(result.stdout);
    expect(output).toMatchObject({ ok: false, measurementStatus: "INVALID" });
    expect(output.invalidMeasurements).toContain("current.ok must be true");
    expect(output.invalidMeasurements).toContain("current.stages.test did not pass");
  });

  it("rejects malformed stage measurements and duplicate names", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const baseline = writeResult(directory, "baseline.json", "same-commit");
    const current = writeResult(directory, "current.json", "same-commit", {
      stages: [
        { name: "test", status: "passed", durationMs: -1 },
        { name: "test", status: "passed", durationMs: Number.NaN },
      ],
    });
    const result = spawnSync(process.execPath, [scriptPath, baseline, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(1);
    const output = JSON.parse(result.stdout);
    expect(output.invalidMeasurements).toContain("current.stages.test.durationMs is invalid");
    expect(output.invalidMeasurements).toContain("current.stages contains duplicate stage 'test'");
  });

  it("lowers confidence for a dirty working tree even when Git HEAD matches", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const baseline = writeResult(directory, "baseline.json", "same-commit");
    const current = writeResult(directory, "current.json", "same-commit", {
      metadata: { generatedAt: "2026-09-13T00:00:00.000Z", gitHead: "same-commit", workingTreeDirty: true },
    });
    const result = spawnSync(process.execPath, [scriptPath, baseline, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(0);
    const output = JSON.parse(result.stdout.slice(result.stdout.indexOf("{")).trim());
    expect(output).toMatchObject({ ok: true, codeStatus: "WORKTREE_DIRTY", codeDifference: false, confidence: "LOW" });
    expect(output.recommendation).toContain("깨끗한 작업 트리");
  });

  it("reports an unknown Git HEAD without claiming a commit mismatch", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const baseline = writeResult(directory, "baseline.json", "same-commit");
    const current = writeResult(directory, "current.json", "UNKNOWN");
    const result = spawnSync(process.execPath, [scriptPath, baseline, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(0);
    const output = JSON.parse(result.stdout.slice(result.stdout.indexOf("{")).trim());
    expect(output).toMatchObject({ ok: true, codeStatus: "CODE_UNKNOWN", codeDifference: false, confidence: "LOW" });
  });

  it("rejects measurement files without provenance metadata", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const baseline = writeResult(directory, "baseline.json", "same-commit");
    const current = writeResult(directory, "current.json", "same-commit", { metadata: undefined });
    const result = spawnSync(process.execPath, [scriptPath, baseline, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(1);
    const output = JSON.parse(result.stdout);
    expect(output.invalidMeasurements).toContain("current.metadata is missing");
  });

  it("rejects measurements that both omit a manifest-approved stage", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const subset = [{ name: "test", status: "passed", durationMs: 100 }];
    const baseline = writeResult(directory, "baseline.json", "same-commit", { stages: subset });
    const current = writeResult(directory, "current.json", "same-commit", { stages: subset });
    const result = spawnSync(process.execPath, [scriptPath, baseline, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(1);
    const output = JSON.parse(result.stdout.slice(result.stdout.indexOf("{")).trim());
    expect(output).toMatchObject({ ok: false, scopeStatus: "REVIEW_REQUIRED" });
    expect(output.missingApprovedStages).toContain("build");
  });

  it("rejects a zero-duration baseline because percentage change is undefined", () => {
    const directory = mkdtempSync(join(tmpdir(), "stockman-compare-"));
    tempDirectories.push(directory);
    const baselineStages = JSON.parse(readFileSync(join(process.cwd(), "config", "verify-scope.json"), "utf8")).approvedStages
      .map((name) => ({ name, status: "passed", durationMs: name === "test" ? 0 : 100 }));
    const baseline = writeResult(directory, "baseline.json", "same-commit", { stages: baselineStages });
    const current = writeResult(directory, "current.json", "same-commit");
    const result = spawnSync(process.execPath, [scriptPath, baseline, current], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(1);
    const output = JSON.parse(result.stdout);
    expect(output.invalidMeasurements).toContain("baseline.stages.test.durationMs must be greater than zero for percentage comparison");
  });
});
