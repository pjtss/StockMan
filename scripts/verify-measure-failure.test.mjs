import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { createChildStageError, createEmittedMeasurement, createFailedStageResult, persistMeasurement } from "./verify-measure-failure.mjs";

describe("verify measurement failed stage output", () => {
  it.skipIf(process.platform !== "win32")("writes a complete failed measurement before returning a nonzero exit code", () => {
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (key.toUpperCase() === "COMSPEC") delete env[key];
    env.ComSpec = join(tmpdir(), "missing-measure-command.exe");
    const result = spawnSync(process.execPath, [join(process.cwd(), "scripts", "measure-verify.mjs")], {
      cwd: process.cwd(),
      env,
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("");
    const output = JSON.parse(result.stdout);
    expect(output).toMatchObject({ ok: false, stages: [{ name: "test", status: "failed", errorCode: "ENOENT" }] });
    expect(result.stdout.match(/\"ok\"\s*:/g)).toHaveLength(1);
  });

  it("records spawn error codes without exposing command or path details", () => {
    expect(createFailedStageResult("test", 12, {
      code: "ENOENT",
      syscall: "spawn C:\\private\\npm.cmd",
      path: "C:\\private\\npm.cmd",
      spawnargs: ["secret argument"],
    })).toEqual({ name: "test", status: "failed", durationMs: 12, errorCode: "ENOENT" });
  });

  it("records a failed child exit and signal when available", () => {
    expect(createFailedStageResult("build", 25, { status: 2, signal: "SIGTERM" }))
      .toEqual({ name: "build", status: "failed", durationMs: 25, exitCode: 2, signal: "SIGTERM" });
  });

  it("preserves the signal from a child process terminated before exit", () => {
    const error = createChildStageError({ status: null, signal: "SIGTERM" });
    expect(createFailedStageResult("test", 18, error)).toEqual({
      name: "test", status: "failed", durationMs: 18, signal: "SIGTERM",
    });
  });

  it("creates missing output directories and writes UTF-8 JSON", () => {
    const calls = [];
    const resolveTestPath = (value) => resolve(tmpdir(), "verify-measure-failure-test", value);
    const outputPath = resolveTestPath("reports/run.json");
    const result = persistMeasurement("reports/run.json", { ok: true }, {
      mkdir: (...args) => calls.push(["mkdir", ...args]),
      writeFile: (...args) => calls.push(["write", ...args]),
      rename: (...args) => calls.push(["rename", ...args]),
      remove: (...args) => calls.push(["remove", ...args]),
      resolvePath: resolveTestPath,
      dirnamePath: dirname,
    });
    expect(result).toEqual({ saved: true });
    expect(calls[0][0]).toBe("mkdir");
    expect(calls[0][2]).toEqual({ recursive: true });
    expect(calls[1][0]).toBe("write");
    expect(calls[1][1].startsWith(`${outputPath}.`)).toBe(true);
    expect(calls[1][1].slice(outputPath.length + 1)).toMatch(/^[0-9a-f-]+\.tmp$/i);
    expect(calls[1][2]).toBe('{\n  "ok": true\n}\n');
    expect(calls[1][3]).toEqual({ encoding: "utf8", flag: "wx" });
    expect(calls[2]).toEqual(["rename", calls[1][1], outputPath]);
    expect(createEmittedMeasurement({ ok: true }, result)).toEqual({ ok: true });
  });

  it("returns only a safe error code if result persistence fails", () => {
    const result = persistMeasurement("reports/run.json", { ok: false }, {
      mkdir: () => { throw Object.assign(new Error("private path detail"), { code: "EACCES", path: "C:\\secret" }); },
      writeFile: () => {},
      rename: () => {},
      remove: () => {},
      resolvePath: (value) => value,
      dirnamePath: (value) => value,
    });
    expect(result).toEqual({ saved: false, errorCode: "EACCES" });
  });

  it("removes its temporary file when atomic replacement fails", () => {
    let removedPath;
    const resolveTestPath = (value) => resolve(tmpdir(), "verify-measure-failure-test", value);
    const outputPath = resolveTestPath("reports/run.json");
    const result = persistMeasurement("reports/run.json", { ok: true }, {
      mkdir: () => {},
      writeFile: () => {},
      rename: () => { throw Object.assign(new Error("private target path"), { code: "EPERM" }); },
      remove: (value) => { removedPath = value; },
      resolvePath: resolveTestPath,
      dirnamePath: dirname,
    });
    expect(result).toEqual({ saved: false, errorCode: "EPERM" });
    expect(removedPath.startsWith(`${outputPath}.`)).toBe(true);
    expect(removedPath.slice(outputPath.length + 1)).toMatch(/^[0-9a-f-]+\.tmp$/i);
  });

  it("atomically replaces an existing measurement file on the current platform", () => {
    const directory = mkdtempSync(join(tmpdir(), "verify-atomic-output-"));
    try {
      const outputPath = join(directory, "nested", "run.json");
      mkdirSync(dirname(outputPath), { recursive: true });
      writeFileSync(outputPath, '{"ok":false}\n', "utf8");
      const result = persistMeasurement(outputPath, { ok: true, stages: [] }, {
        mkdir: mkdirSync,
        writeFile: writeFileSync,
        rename: renameSync,
        remove: unlinkSync,
        resolvePath: resolve,
        dirnamePath: dirname,
      });
      expect(result).toEqual({ saved: true });
      expect(JSON.parse(readFileSync(outputPath, "utf8"))).toEqual({ ok: true, stages: [] });
      expect(readdirSync(dirname(outputPath))).toEqual(["run.json"]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("marks a console measurement invalid when output persistence fails", () => {
    const result = createEmittedMeasurement({ ok: true, stages: [] }, { saved: false, errorCode: "EACCES" });
    expect(result).toEqual({ ok: false, stages: [], outputFailure: { errorCode: "EACCES" } });
  });
});
