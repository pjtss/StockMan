import { desc, eq } from "drizzle-orm";
import { getDb, getPool } from "@/lib/db";
import { automationRuns } from "@/lib/schema";
import type { FeatureModuleKey } from "@/lib/feature-modules";
import { readRequestTrace } from "@/lib/request-trace";
import { notifyAutomationCompletion } from "@/lib/automation-completion-discord";

// Daily candle jobs legitimately run longer than 15 minutes on the full
// universe. Keep stale recovery above the cron request ceiling so an active
// worker is never falsely finalized while it is still processing.
const STALE_RUN_AFTER_SECONDS = 2 * 60 * 60;
export const DAILY_CACHE_STALE_RUN_AFTER_SECONDS = STALE_RUN_AFTER_SECONDS;
// Fundamentals refresh is an isolated, measured long-running systemd job. Other
// automation starts must not mark its live run abandoned at the generic 2-hour
// threshold while the dedicated service is still waiting for its HTTP result.
const FUNDAMENTALS_STALE_RUN_AFTER_SECONDS = 5 * 60 * 60;
const SKIP_OBSERVATION_WINDOW_SECONDS = 5 * 60;

export function buildStaleRunReconciliationQuery() {
  return {
    text: `UPDATE automation_runs
          SET status = 'FAILED',
              finished_at = COALESCE(finished_at, NOW()),
              summary = COALESCE(summary, '{}'::jsonb) || jsonb_build_object(
                'diagnostics', jsonb_build_object(
                  'errorCode', 'AUTOMATION_RUN_STALE',
                  'message', 'The worker stopped before finalizing the run'
                )
              ),
              error_message = 'The worker stopped before finalizing the run'
        WHERE status = 'RUNNING'
          AND started_at < NOW() - (
            CASE WHEN module_key = 'instrument-fundamentals' THEN $2::double precision ELSE $1::double precision END
            * INTERVAL '1 second'
          )
        RETURNING module_key, market, timeframe, started_at`,
    values: [STALE_RUN_AFTER_SECONDS, FUNDAMENTALS_STALE_RUN_AFTER_SECONDS],
  };
}

/** Persist bounded worker progress without replacing the run's existing summary. */
export async function updateAutomationRunProgress(id: number | undefined, progress: Record<string, unknown>) {
  if (!id) return;
  await getPool().query(
    `UPDATE automation_runs
        SET summary = COALESCE(summary, '{}'::jsonb) || jsonb_build_object('progress', $2::jsonb)
      WHERE id = $1 AND status = 'RUNNING'`,
    [id, JSON.stringify({ ...progress, heartbeatAt: new Date().toISOString() })],
  );
}

export type AutomationRunDimensions = {
  jobType?: string;
  market?: "KR" | "US" | string;
  timeframe?: "D" | "W" | "M" | string;
  triggerType?: "AUTOMATION" | "MANUAL" | "RETRY" | string;
  retryCount?: number;
};

function inferRunDimensions(moduleKey: string, dimensions: AutomationRunDimensions) {
  const market = dimensions.market ?? (moduleKey.startsWith("kr-") ? "KR" : moduleKey.startsWith("us-") ? "US" : undefined);
  const timeframe = dimensions.timeframe ?? (moduleKey.includes("minute") ? "1m" : moduleKey.includes("weekly") ? "W" : moduleKey.includes("monthly") ? "M" : moduleKey.includes("daily") || moduleKey.includes("bollinger") || moduleKey.includes("golden-cross") ? "D" : undefined);
  return { jobType: dimensions.jobType ?? moduleKey, market, timeframe, triggerType: dimensions.triggerType ?? "AUTOMATION", retryCount: Math.max(0, Math.floor(dimensions.retryCount ?? 0)) };
}

/** Mark abandoned workers before creating a new run. */
async function reconcileStaleRuns() {
  try {
    const query = buildStaleRunReconciliationQuery();
    const result = await getPool().query<{ module_key: string; market: string | null; timeframe: string | null; started_at: string | Date }>(query.text, query.values);
    for (const stale of result.rows) {
      if (stale.module_key !== "kr-daily-cache" && stale.module_key !== "us-daily-cache") continue;
      try {
        await notifyAutomationCompletion(stale.module_key, "FAILED", {
          diagnostics: { errorCode: "AUTOMATION_RUN_STALE" },
          market: stale.market,
          timeframe: stale.timeframe,
          startedAt: stale.started_at instanceof Date ? stale.started_at.toISOString() : stale.started_at,
          staleAfterSeconds: STALE_RUN_AFTER_SECONDS,
        }, "AUTOMATION_RUN_STALE: 일봉 작업이 제한 시간 내 완료 상태를 기록하지 못했습니다.");
      } catch (notificationError) {
        console.warn(`[Automation] stale completion notification failed for ${stale.module_key}:`, notificationError instanceof Error ? notificationError.message : notificationError);
      }
    }
  } catch (error) {
    // Observability recovery must never prevent the actual feature from
    // running (for example while the database is temporarily unavailable).
    console.warn("[Automation] stale-run reconciliation failed:", error instanceof Error ? error.message : error);
  }
}

export async function startAutomationRun(moduleKey: FeatureModuleKey, dimensions: AutomationRunDimensions = {}) {
  const db = getDb();
  await reconcileStaleRuns();
  const normalized = inferRunDimensions(moduleKey, dimensions);
  const rows = await db.insert(automationRuns).values({
    moduleKey,
    status: "RUNNING",
    startedAt: new Date(),
    jobType: normalized.jobType,
    market: normalized.market ?? null,
    timeframe: normalized.timeframe ?? null,
    triggerType: normalized.triggerType,
    retryCount: normalized.retryCount,
  }).returning({ id: automationRuns.id });
  return rows[0]?.id;
}

/** Persist schedule/feature no-ops so the debug API can distinguish disabled
 * modules from modules that were never wired to the scheduler. */
export async function recordSkippedAutomationRun(moduleKey: FeatureModuleKey, reason: string, details: Record<string, unknown> = {}) {
  try {
    const trace = await readRequestTrace();
    const summary = JSON.stringify({ skipped: true, reason, observationWindowSeconds: SKIP_OBSERVATION_WINDOW_SECONDS, ...details, ...(trace ? { observability: trace } : {}) });
    await getPool().query(
      `INSERT INTO automation_runs (module_key, status, started_at, finished_at, summary)
       SELECT $1, 'SKIPPED', NOW(), NOW(), $3::jsonb
        WHERE NOT EXISTS (
          SELECT 1
            FROM automation_runs
           WHERE module_key = $1
             AND status = 'SKIPPED'
             AND summary->>'reason' = $2
             AND ((summary->'schedule') - 'evaluatedAtKst'::text) IS NOT DISTINCT FROM ((($3::jsonb)->'schedule') - 'evaluatedAtKst'::text)
             AND started_at >= NOW() - ($4 * INTERVAL '1 second')
        )`,
      [moduleKey, reason, summary, SKIP_OBSERVATION_WINDOW_SECONDS],
    );
  } catch (error) {
    console.warn(`[Automation] unable to record skipped run for ${moduleKey}:`, error instanceof Error ? error.message : error);
  }
}

export async function finishAutomationRun(id: number | undefined, status: "SUCCESS" | "PARTIAL" | "FAILED" | "SKIPPED", summary: Record<string, unknown> = {}, errorMessage?: string) {
  if (!id) return;
  const db = getDb();
  const finishedAt = new Date();
  const started = await db.select({ startedAt: automationRuns.startedAt }).from(automationRuns).where(eq(automationRuns.id, id)).limit(1);
  const durationMs = started[0]?.startedAt ? Math.max(0, finishedAt.getTime() - started[0].startedAt.getTime()) : null;
  await db.update(automationRuns).set({ status, finishedAt, durationMs, summary, errorMessage: errorMessage || null }).where(eq(automationRuns.id, id));
}

export async function loadRecentAutomationRuns(moduleKey: FeatureModuleKey, limit = 20) {
  const db = getDb();
  return db.select().from(automationRuns).where(eq(automationRuns.moduleKey, moduleKey)).orderBy(desc(automationRuns.startedAt)).limit(limit);
}

/**
 * Return the latest actual execution while ignoring schedule observations.
 * A scheduler may record many SKIPPED rows between executions; those rows
 * must not reset an interval-based feature's cooldown.
 */
export async function loadLatestExecutedAutomationRun(moduleKey: FeatureModuleKey) {
  const rows = await getPool().query<{
    // node-postgres returns PostgreSQL int8/bigserial values as strings by default.
    id: string;
    status: string;
    started_at: string;
    finished_at: string | null;
  }>(
    `SELECT id, status, started_at, finished_at
       FROM automation_runs
      WHERE module_key = $1
        AND status <> 'SKIPPED'
      ORDER BY started_at DESC
      LIMIT 1`,
    [moduleKey],
  );
  return rows.rows[0] || null;
}

/** Finalize a lockless daily-cache run before a guarded recovery attempt. */
export async function failOrphanedAutomationRun(id: number | string) {
  const idText = String(id);
  if (!/^[1-9]\d*$/.test(idText)) return false;
  const numericId = Number(idText);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) return false;
  const message = "The daily-cache worker lock was free while its run was still marked RUNNING";
  const result = await getPool().query<{ id: number }>(
    `UPDATE automation_runs
        SET status = 'FAILED',
            finished_at = NOW(),
            duration_ms = GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000))::integer,
            summary = COALESCE(summary, '{}'::jsonb) || jsonb_build_object(
              'diagnostics', jsonb_build_object('errorCode', 'AUTOMATION_RUN_ORPHANED', 'message', $2::text)
            ),
            error_message = $2::text
      WHERE id = $1 AND module_key = 'kr-daily-cache' AND status = 'RUNNING'
      RETURNING id`,
    [idText, message],
  );
  return result.rows.length > 0;
}

/** Finalize an interrupted fundamentals run after its refresh advisory lock was acquired. */
export async function failOrphanedInstrumentFundamentalRun(id: number | string) {
  const idText = String(id);
  if (!/^[1-9]\d*$/.test(idText)) return false;
  const numericId = Number(idText);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) return false;
  const message = "The fundamentals refresh lock was free while its run was still marked RUNNING";
  const result = await getPool().query<{ id: number }>(
    `UPDATE automation_runs
        SET status = 'FAILED',
            finished_at = NOW(),
            duration_ms = GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000))::integer,
            summary = COALESCE(summary, '{}'::jsonb) || jsonb_build_object(
              'diagnostics', jsonb_build_object('errorCode', 'AUTOMATION_RUN_ORPHANED', 'message', $2::text)
            ),
            error_message = $2::text
      WHERE id = $1 AND module_key = 'instrument-fundamentals' AND status = 'RUNNING'
      RETURNING id`,
    [idText, message],
  );
  return result.rows.length > 0;
}

/** Last ledger-backoff skip, used to avoid rebuilding the full instrument scope every timer tick. */
export async function loadLatestInstrumentFundamentalBackoffSkip() {
  const rows = await getPool().query<{ started_at: string; next_retry_at: string }>(
    `SELECT started_at, summary->>'nextRetryAt' AS next_retry_at
       FROM automation_runs
      WHERE module_key = 'instrument-fundamentals'
        AND status = 'SKIPPED'
        AND summary->>'reason' = 'instrument_retry_backoff'
        AND summary->>'nextRetryAt' IS NOT NULL
      ORDER BY started_at DESC
      LIMIT 1`,
  );
  return rows.rows[0] || null;
}

/** Return an active worker so expensive scans cannot overlap. */
export async function loadRunningAutomationRun(moduleKey: FeatureModuleKey) {
  const rows = await getPool().query<{
    id: number;
    started_at: string;
  }>(
    `SELECT id, started_at
       FROM automation_runs
      WHERE module_key = $1
        AND status = 'RUNNING'
        AND started_at >= NOW() - (
          CASE WHEN module_key = 'instrument-fundamentals' THEN $3 ELSE $2 END
          * INTERVAL '1 second'
        )
      ORDER BY started_at DESC
      LIMIT 1`,
    [moduleKey, STALE_RUN_AFTER_SECONDS, FUNDAMENTALS_STALE_RUN_AFTER_SECONDS],
  );
  return rows.rows[0] || null;
}
