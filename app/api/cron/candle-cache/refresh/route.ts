import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { acquireAutomationLock } from "@/lib/automation-lock";
import { withAutomationRun } from "@/lib/automation-run";
import { isCronRequestAuthorized } from "@/lib/cron-auth";
import { loadFeatureModuleSettings } from "@/lib/feature-module-settings";
import { runKrDailyCacheNow } from "@/lib/kr-daily-cache-job";
import { parseManualCandleCacheRequest } from "@/lib/manual-candle-cache-request";
import { getPool } from "@/lib/db";
import { isDailyCandleAutomationEnabled } from "@/lib/us-daily-global-gate";
import { warmUsDailyPriceCache } from "@/lib/us-daily-price-cache-warm";

export const runtime = "nodejs";
export const maxDuration = 5_400;

const NO_STORE = { "cache-control": "no-store" };

function moduleKey(market: "KR" | "US") {
  return market === "KR" ? "kr-daily-cache" : "us-daily-cache";
}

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

export async function POST(request: Request) {
  if (!isCronRequestAuthorized(request)) return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: NO_STORE });

  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400, headers: NO_STORE }); }
  const input = parseManualCandleCacheRequest(body);
  if (!input) return NextResponse.json({ ok: false, error: "INVALID_REFRESH_REQUEST", supportedMarkets: ["KR", "US"], supportedTimeframes: ["D", "W", "M"] }, { status: 400, headers: NO_STORE });

  const key = moduleKey(input.market);
  try {
    if (!(await isDailyCandleAutomationEnabled())) return NextResponse.json({ ok: false, error: "DAILY_CACHE_AUTOMATION_DISABLED" }, { status: 409, headers: NO_STORE });
    const settings = await loadFeatureModuleSettings(key);
    if (!settings.enabled) return NextResponse.json({ ok: false, error: "DAILY_CACHE_MODULE_DISABLED" }, { status: 409, headers: NO_STORE });
  } catch (error) {
    console.error("[API /cron/candle-cache/refresh] feature gate unavailable:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ ok: false, error: "REFRESH_GATE_UNAVAILABLE" }, { status: 503, headers: NO_STORE });
  }

  let lease: Awaited<ReturnType<typeof acquireAutomationLock>>;
  try { lease = await acquireAutomationLock(`public-daily-cache-refresh:${key}`); }
  catch (error) {
    console.error("[API /cron/candle-cache/refresh] refresh lock unavailable:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ ok: false, error: "REFRESH_LOCK_UNAVAILABLE" }, { status: 503, headers: NO_STORE });
  }
  if (lease === null) return NextResponse.json({ ok: true, accepted: false, skipped: true, reason: "already_running", market: input.market, timeframe: input.timeframe }, { status: 202, headers: { ...NO_STORE, "retry-after": "60" } });

  const requestId = randomUUID();
  const jobType = `manual-candle-cache:${requestId}`;
  let transferred = false;
  try {
    after(async () => {
      try {
        const dimensions = { triggerType: "MANUAL", market: input.market, timeframe: input.timeframe, jobType } as const;
        const result = input.market === "KR"
          ? await withAutomationRun(key, () => runKrDailyCacheNow({ timeframes: [input.timeframe], force: true }), dimensions)
          : await withAutomationRun(key, () => warmUsDailyPriceCache({ timeframes: [input.timeframe], force: true }), dimensions);
        console.info(`[ManualCandleCache] requestId=${requestId} market=${input.market} timeframe=${input.timeframe} instruments=${result.instrumentCount} success=${result.successCount} failures=${result.failureCount} saved=${result.savedCandleCount}`);
      } catch (error) {
        console.error(`[ManualCandleCache] requestId=${requestId} failed:`, error instanceof Error ? error.name : "unknown error");
      } finally {
        await lease.release();
      }
    });
    transferred = true;
    const statusUrl = `/api/cron/candle-cache/refresh?requestId=${requestId}`;
    return NextResponse.json({ ok: true, accepted: true, status: "RUNNING", requestId, market: input.market, timeframe: input.timeframe, statusUrl, requestedAt: new Date().toISOString() }, { status: 202, headers: NO_STORE });
  } catch (error) {
    console.error("[API /cron/candle-cache/refresh] unable to queue refresh:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ ok: false, error: "REFRESH_QUEUE_FAILED" }, { status: 503, headers: NO_STORE });
  } finally {
    if (!transferred) await lease.release();
  }
}

export async function GET(request: Request) {
  if (!isCronRequestAuthorized(request)) return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: NO_STORE });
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
    console.error("[API /cron/candle-cache/refresh] status lookup failed:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ ok: false, requestId, error: "REFRESH_STATUS_UNAVAILABLE" }, { status: 503, headers: NO_STORE });
  }
}
