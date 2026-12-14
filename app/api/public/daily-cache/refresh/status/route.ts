import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";

const NO_STORE = { "cache-control": "no-store" };

function summaryMetrics(value: unknown) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const metrics: Record<string, unknown> = {};
  for (const key of [
    "instrumentCount", "processedCount", "successCount", "failureCount", "dailySuccessCount",
    "dailySavedCandleCount", "savedCandleCount", "writtenCandleCount", "discardedOrDuplicateCandleCount",
    "durationMs", "durationSeconds", "concurrency", "fetchDurationMs", "fetchDurationP50Ms", "fetchDurationP95Ms",
    "dbWriteDurationMs", "dbWriteDurationP50Ms", "dbWriteDurationP95Ms", "followupDurationMs", "planningDurationMs",
    "scopeLoadDurationMs", "retryLookupDurationMs", "staleScanDurationMs", "underfilledLookupDurationMs", "dueTimeframes",
  ]) {
    if (typeof source[key] === "number" && Number.isFinite(source[key])) metrics[key] = source[key];
  }
  if (Array.isArray(source.dueTimeframes)) metrics.dueTimeframes = source.dueTimeframes.filter((value): value is string => typeof value === "string" && ["D", "W", "M"].includes(value));
  const coverageValue = source.dailyCoverage;
  const coverageEntries = Array.isArray(coverageValue)
    ? coverageValue
    : coverageValue && typeof coverageValue === "object" && !Array.isArray(coverageValue) && Array.isArray((coverageValue as Record<string, unknown>).sample)
      ? (coverageValue as { sample: unknown[] }).sample
      : null;
  if (coverageEntries) {
    metrics.dailyCoverage = coverageEntries.slice(0, 3).flatMap((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
      const item = entry as Record<string, unknown>;
      if (typeof item.market !== "string" || !["NAS", "NYS", "AMS"].includes(item.market)) return [];
      const coverage: Record<string, string | number | null> = { market: item.market };
      for (const key of ["eligibleCount", "cachedCount", "latestDateCount", "gapCount"]) {
        if (typeof item[key] === "number" && Number.isFinite(item[key])) coverage[key] = item[key];
      }
      if (typeof item.latestMarketDate === "string" && /^\d{8}$/.test(item.latestMarketDate)) coverage.latestMarketDate = item.latestMarketDate;
      if (typeof item.latestFetchedAt === "string" && !Number.isNaN(Date.parse(item.latestFetchedAt))) coverage.latestFetchedAt = new Date(item.latestFetchedAt).toISOString();
      return [coverage];
    });
  }
  const progress = source.progress;
  if (progress && typeof progress === "object" && !Array.isArray(progress)) {
    const item = progress as Record<string, unknown>;
    const safeProgress: Record<string, string | number> = {};
    if (typeof item.stage === "string" && ["starting", "planning", "fetch_save", "followups", "coverage"].includes(item.stage)) safeProgress.stage = item.stage;
    if (typeof item.planningPhase === "string" && ["scope", "retries", "stale_scan", "underfilled_scan", "ready"].includes(item.planningPhase)) safeProgress.planningPhase = item.planningPhase;
    for (const key of ["processedCount", "totalCount", "inFlightCount", "successCount", "failureCount", "savedCandleCount", "phaseElapsedMs", "elapsedMs", "etaMs"]) {
      if (typeof item[key] === "number" && Number.isFinite(item[key])) safeProgress[key] = item[key] as number;
    }
    if (typeof item.heartbeatAt === "string" && !Number.isNaN(Date.parse(item.heartbeatAt))) safeProgress.heartbeatAt = new Date(item.heartbeatAt).toISOString();
    metrics.progress = safeProgress;
  }
  return metrics;
}

export async function GET(request: Request) {
  const requestId = new URL(request.url).searchParams.get("requestId") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) return NextResponse.json({ ok: false, error: "INVALID_REQUEST_ID" }, { status: 400, headers: NO_STORE });
  try {
    const result = await getPool().query<{ id: number; status: string; started_at: Date | string; finished_at: Date | string | null; summary: unknown }>(
      `SELECT id, status, started_at, finished_at, summary FROM automation_runs WHERE job_type = $1 ORDER BY started_at DESC LIMIT 1`,
      [`manual-candle-cache:${requestId}`],
    );
    const run = result.rows[0];
    if (!run) return NextResponse.json({ ok: true, requestId, status: "STARTING" }, { headers: NO_STORE });
    const summary = typeof run.summary === "string" ? (() => { try { return JSON.parse(run.summary); } catch { return {}; } })() : run.summary;
    return NextResponse.json({ ok: run.status === "SUCCESS", requestId, runId: Number(run.id), status: run.status, startedAt: run.started_at, finishedAt: run.finished_at, metrics: summaryMetrics(summary) }, { headers: NO_STORE });
  } catch (error) {
    console.error("[API /public/daily-cache/refresh/status] lookup failed:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ ok: false, requestId, error: "REFRESH_STATUS_UNAVAILABLE" }, { status: 503, headers: NO_STORE });
  }
}
