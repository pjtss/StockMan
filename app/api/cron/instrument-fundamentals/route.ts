import { NextResponse } from "next/server";

import { refreshInstrumentFundamentalsUnderLock } from "@/lib/instrument-fundamentals";
import { withAutomationRun } from "@/lib/automation-run";
import { acquireAutomationLock } from "@/lib/automation-lock";
import { loadFeatureModuleSettings } from "@/lib/feature-module-settings";
import { isWithinSchedule } from "@/lib/schedule-time";
import { failOrphanedInstrumentFundamentalRun, loadLatestExecutedAutomationRun, loadLatestInstrumentFundamentalBackoffSkip, recordSkippedAutomationRun } from "@/lib/automation-run-repository";
export const runtime = "nodejs";
const MAX_BACKOFF_SCOPE_RECHECK_SECONDS = 60 * 60;
export async function POST(request: Request) {

  const settings = await loadFeatureModuleSettings("instrument-fundamentals");
  if (!settings.enabled || !isWithinSchedule(settings)) {
    await recordSkippedAutomationRun("instrument-fundamentals", settings.enabled ? "outside_schedule" : "disabled");
    return NextResponse.json({ ok: true, skipped: true, reason: "disabled_or_outside_schedule" });
  }
  const intervalSeconds = Math.max(3600, settings.intervalSeconds ?? 86400);
  const latest = await loadLatestExecutedAutomationRun("instrument-fundamentals");
  const latestStatus = String(latest?.status ?? "").toUpperCase();
  const latestStartedAt = latest?.started_at ? new Date(latest.started_at).getTime() : Number.NaN;
  if (latest && !Number.isFinite(latestStartedAt)) return NextResponse.json({ ok: false, error: "INVALID_LAST_RUN_TIMESTAMP" }, { status: 503 });
  const elapsed = latest ? Math.max(0, Math.round((Date.now() - latestStartedAt) / 1000)) : null;
  const retryIntervalSeconds = latestStatus === "SUCCESS" ? intervalSeconds : Math.min(intervalSeconds, 3600);
  if (latestStatus !== "RUNNING" && elapsed != null && elapsed < retryIntervalSeconds) {
    await recordSkippedAutomationRun("instrument-fundamentals", latestStatus === "SUCCESS" ? "outside_interval" : "retry_cooldown", { intervalSeconds: retryIntervalSeconds, elapsedSeconds: elapsed, lastStatus: latestStatus });
    return NextResponse.json({ ok: true, skipped: true, reason: latestStatus === "SUCCESS" ? "outside_interval" : "retry_cooldown", intervalSeconds: retryIntervalSeconds, elapsedSeconds: elapsed, lastStatus: latestStatus });
  }
  let latestBackoffSkip;
  try {
    latestBackoffSkip = await loadLatestInstrumentFundamentalBackoffSkip();
  } catch (error) {
    console.error("[API /cron/instrument-fundamentals] backoff gate history unavailable:", error instanceof Error ? error.message.slice(0, 1000) : "unknown error");
    return NextResponse.json({ ok: false, stage: "backoff-gate", error: "INSTRUMENT_FUNDAMENTALS_BACKOFF_CHECK_UNAVAILABLE" }, { status: 503 });
  }
  if (latestBackoffSkip) {
    const backoffSkipStartedAt = new Date(latestBackoffSkip.started_at).getTime();
    const nextRetryAt = new Date(latestBackoffSkip.next_retry_at).getTime();
    const latestExecutionIsOlder = !Number.isFinite(latestStartedAt) || backoffSkipStartedAt >= latestStartedAt;
    if (Number.isFinite(backoffSkipStartedAt) && Number.isFinite(nextRetryAt) && latestExecutionIsOlder && Date.now() < nextRetryAt) {
      const recheckAt = Math.min(nextRetryAt, backoffSkipStartedAt + MAX_BACKOFF_SCOPE_RECHECK_SECONDS * 1000);
      if (Date.now() < recheckAt) {
        const retryAfterSeconds = Math.max(1, Math.ceil((recheckAt - Date.now()) / 1000));
        const nextRetryAtIso = new Date(nextRetryAt).toISOString();
        await recordSkippedAutomationRun("instrument-fundamentals", "instrument_retry_backoff_cooldown", { nextRetryAt: nextRetryAtIso, retryAfterSeconds });
        return NextResponse.json({ ok: true, skipped: true, reason: "instrument_retry_backoff_cooldown", nextRetryAt: nextRetryAtIso, retryAfterSeconds });
      }
    }
  }
  let lease;
  try {
    lease = await acquireAutomationLock("instrument-fundamentals-refresh");
  } catch (error) {
    console.error("[API /cron/instrument-fundamentals] refresh lock check failed:", error instanceof Error ? error.message.slice(0, 500) : "unknown error");
    return NextResponse.json({ ok: false, error: "INSTRUMENT_FUNDAMENTALS_LOCK_CHECK_UNAVAILABLE" }, { status: 503 });
  }
  if (!lease) {
    await recordSkippedAutomationRun("instrument-fundamentals", "already_running", { lockKey: "instrument-fundamentals-refresh" });
    return NextResponse.json({ ok: true, skipped: true, reason: "already_running" });
  }

  try {
    if (latestStatus === "RUNNING" && latest?.id != null) {
      await failOrphanedInstrumentFundamentalRun(latest.id);
    }
    const result = await withAutomationRun("instrument-fundamentals", () => refreshInstrumentFundamentalsUnderLock({
      onProgress: (progress) => {
        console.info("[API /cron/instrument-fundamentals] progress:", JSON.stringify(progress));
      },
    }));
    return NextResponse.json(result);
  } finally {
    await lease.release();
  }
}
