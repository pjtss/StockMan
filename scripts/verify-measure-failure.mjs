import { randomUUID } from "node:crypto";

export function createFailedStageResult(name, durationMs, error) {
  const result = { name, status: "failed", durationMs };
  if (Number.isInteger(error?.exitCode)) result.exitCode = error.exitCode;
  else if (Number.isInteger(error?.status) && !(error?.signal && error.status === 1)) result.exitCode = error.status;
  if (typeof error?.signal === "string" && error.signal) result.signal = error.signal;
  if (typeof error?.code === "string" && error.code) result.errorCode = error.code;
  return result;
}

export function createChildStageError(childResult) {
  const error = new Error(`stage exited with status ${childResult.status}`);
  error.status = Number.isInteger(childResult.status) ? childResult.status : 1;
  if (Number.isInteger(childResult.status)) error.exitCode = childResult.status;
  if (childResult.status === null && childResult.signal) error.signal = childResult.signal;
  return error;
}

export function persistMeasurement(outputPath, result, { mkdir, writeFile, rename, remove, resolvePath, dirnamePath }) {
  const serialized = `${JSON.stringify(result, null, 2)}\n`;
  let temporaryPath;
  try {
    const resolvedOutputPath = resolvePath(outputPath);
    const directory = dirnamePath(resolvedOutputPath);
    mkdir(directory, { recursive: true });
    temporaryPath = `${resolvedOutputPath}.${randomUUID()}.tmp`;
    writeFile(temporaryPath, serialized, { encoding: "utf8", flag: "wx" });
    rename(temporaryPath, resolvedOutputPath);
    return { saved: true };
  } catch (error) {
    if (temporaryPath) {
      try { remove(temporaryPath); } catch {}
    }
    return { saved: false, errorCode: typeof error?.code === "string" ? error.code : "UNKNOWN" };
  }
}

export function createEmittedMeasurement(result, persistence) {
  return persistence?.saved === false
    ? { ...result, ok: false, outputFailure: { errorCode: persistence.errorCode } }
    : result;
}
