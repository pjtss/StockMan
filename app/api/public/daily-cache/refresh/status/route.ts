import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";

const NO_STORE = { "cache-control": "no-store" };

function summaryMetrics(value: unknown) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const metrics: Record<string, unknown> = {};
  for (const key of ["instrumentCount", "processedCount", "successCount", "failureCount", "dailySavedCandleCount", "savedCandleCount", "durationMs", "dueTimeframes"]) {
    if (source[key] !== undefined) metrics[key] = source[key];
  }
  const progress = source.progress;
  if (progress && typeof progress === "object" && !Array.isArray(progress)) {
    const item = progress as Record<string, unknown>;
    metrics.progress = Object.fromEntries(["stage", "processedCount", "totalCount", "successCount", "failureCount", "savedCandleCount", "elapsedMs", "etaMs", "heartbeatAt"].filter((key) => item[key] !== undefined).map((key) => [key, item[key]]));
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
