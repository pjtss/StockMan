import { NextResponse } from "next/server";

import { acquireAutomationLock } from "@/lib/automation-lock";
import { loadFeatureModuleSettings } from "@/lib/feature-module-settings";
import { runKrDailyCacheNow } from "@/lib/kr-daily-cache-job";
import { withAutomationRun } from "@/lib/automation-run";
import { failOrphanedAutomationRun, loadLatestExecutedAutomationRun, recordSkippedAutomationRun } from "@/lib/automation-run-repository";
import { isDailyCandleAutomationEnabled } from "@/lib/us-daily-global-gate";
import { notifyDailyCacheRefreshIssue } from "@/lib/automation-completion-discord";

const ORPHANED_RUN_RECOVERY_MIN_AGE_SECONDS = 120;

export async function POST(request: Request) {
  let lease: Awaited<ReturnType<typeof acquireAutomationLock>> = null;
  try {
  lease = await acquireAutomationLock("public-daily-cache-refresh:kr-daily-cache");
  if (lease === null) return NextResponse.json({ ok: true, skipped: true, reason: "already_running" }, { status: 202, headers: { "retry-after": "60" } });
  const settings = await loadFeatureModuleSettings("kr-daily-cache");
  const intervalSeconds = Math.max(60, settings.intervalSeconds ?? 3_600);
  const schedule = { enabled: settings.enabled, intervalSeconds };
  if (!(await isDailyCandleAutomationEnabled())) { await recordSkippedAutomationRun("kr-daily-cache", "daily_automation_disabled", { schedule }); return NextResponse.json({ ok: true, skipped: true, reason: "daily_automation_disabled", schedule }); }
  if (!settings.enabled) { await recordSkippedAutomationRun("kr-daily-cache", "disabled", { schedule }); return NextResponse.json({ ok: true, skipped: true, reason: "disabled", schedule }); }
  // Daily cache cron invocations are not restricted to configured market hours
  // or active days. A lockless RUNNING row is recovered only after the worker
  // advisory lock proves the old worker is no longer active.
  let latestRun;
  try {
    latestRun = await loadLatestExecutedAutomationRun("kr-daily-cache");
  } catch (error) {
    console.error("[API /cron/kr-daily-cache] interval gate history unavailable:", error instanceof Error ? error.message.slice(0, 1000) : "unknown error");
    return NextResponse.json({ ok: false, stage: "interval-gate", error: "KR_DAILY_CACHE_INTERVAL_CHECK_UNAVAILABLE", schedule }, { status: 503 });
  }
  const latestStartedAt = latestRun?.started_at ? new Date(latestRun.started_at).getTime() : null;
  const elapsedSeconds = latestStartedAt == null ? null : Math.max(0, (Date.now() - latestStartedAt) / 1000);
  let recoveredOrphanRun = false;
  if (latestRun?.status === "RUNNING") {
    if (elapsedSeconds != null && elapsedSeconds >= ORPHANED_RUN_RECOVERY_MIN_AGE_SECONDS) {
      const workerLease = await acquireAutomationLock("kr-daily-cache-worker");
      if (workerLease) {
        try {
          recoveredOrphanRun = await failOrphanedAutomationRun(latestRun.id);
        } finally {
          await workerLease.release();
        }
      }
    }
    if (!recoveredOrphanRun) {
      await recordSkippedAutomationRun("kr-daily-cache", "already_running", { schedule, elapsedSeconds: elapsedSeconds == null ? null : Math.round(elapsedSeconds) });
      return NextResponse.json({ ok: true, skipped: true, reason: "already_running", schedule, elapsedSeconds: elapsedSeconds == null ? null : Math.round(elapsedSeconds) });
    }
  }
  if (latestRun?.status !== "RUNNING" && elapsedSeconds != null && elapsedSeconds < intervalSeconds) {
    const reason = latestRun?.status === "RUNNING" ? "already_running" : "outside_interval";
    await recordSkippedAutomationRun("kr-daily-cache", reason, { schedule, intervalSeconds, elapsedSeconds: Math.round(elapsedSeconds), latestRunStatus: latestRun?.status });
    return NextResponse.json({ ok: true, skipped: true, reason, schedule, intervalSeconds, elapsedSeconds: Math.round(elapsedSeconds), latestRunStatus: latestRun?.status });
  }
  const result = await withAutomationRun("kr-daily-cache", (reportProgress) => runKrDailyCacheNow({ onProgress: reportProgress }));
  return NextResponse.json({ ok: true, intervalSeconds, recoveredOrphanRun, ...result });
  } catch (error) { console.error("[API /cron/kr-daily-cache] Error:", error instanceof Error ? error.message.slice(0, 1000) : "unknown error"); await notifyDailyCacheRefreshIssue("KR", "cron-handler", "KR_DAILY_CACHE_FAILED").catch(() => undefined); return NextResponse.json({ ok: false, stage: "kr-daily-cache-cron", error: "KR_DAILY_CACHE_FAILED" }, { status: 502 }); }
  finally { await lease?.release(); }
}
