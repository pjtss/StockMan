import { NextResponse } from "next/server";
import { isCronRequestAuthorized } from "@/lib/cron-auth";
import { getPool } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeErrorClass(value: unknown): string | null {
  if (value == null || String(value).trim() === "") return null;
  const message = String(value).slice(0, 500);
  const http = message.match(/\bDiscord HTTP (\d{3})\b/i);
  if (http) return `discord_http_${http[1]}`;
  if (/mapToDriverValue is not a function/i.test(message)) return "drizzle_timestamp_mapper";
  if (message.startsWith("webhook_missing:")) return "webhook_missing";
  if (message.includes("claim_lost_before_send")) return "claim_lost_before_send";
  if (message.includes("claim_lost_before_outcome_persist")) return "claim_lost_before_outcome_persist";
  if (/timeout|abort/i.test(message)) return "timeout";
  if (/fetch failed|socket|network/i.test(message)) return "network";
  if (message.startsWith("stale_")) return "stale_recovery";
  return "other";
}

function safeRunSummary(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  const output: Record<string, number | boolean | string> = {};
  for (const key of ["rules", "eligibleRules", "checked", "quoteFailures", "matched"]) {
    const item = source[key];
    if (typeof item === "number" && Number.isSafeInteger(item) && item >= 0) output[key] = item;
  }
  const delivery = source.delivery;
  if (delivery && typeof delivery === "object" && !Array.isArray(delivery)) {
    for (const key of ["claimed", "sent", "failed", "permanentFailed", "persistenceFailed", "uncertain"]) {
      const item = (delivery as Record<string, unknown>)[key];
      if (typeof item === "number" && Number.isSafeInteger(item) && item >= 0) output[`delivery.${key}`] = item;
    }
    const classes = (delivery as Record<string, unknown>).persistenceErrorClasses;
    if (classes && typeof classes === "object" && !Array.isArray(classes)) {
      for (const [key, item] of Object.entries(classes)) {
        if (/^(?:snapshot|supersede|outcome)_(?:claim_lost|postgres_[0-9A-Z]{5}|node_(?:econnreset|econnrefused|etimedout|epipe|ehostunreach|enetunreach)|error_type_[a-z0-9_]{1,32}(?:(?:_at_(?:queue|message|drizzle|pg|fetch))|(?:_fn_[a-z0-9_$<>.]{1,32}))?)$/.test(key) && typeof item === "number" && Number.isSafeInteger(item) && item >= 0) output[`delivery.persistence.${key}`] = item;
      }
    }
  }
  if (source.skipped === true) output.skipped = true;
  if (typeof source.reason === "string" && /^[a-z0-9_]{1,64}$/i.test(source.reason)) output.reason = source.reason;
  return output;
}

export async function GET(request: Request) {
  if (!isCronRequestAuthorized(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: { "cache-control": "no-store" } });
  }

  try {
    const pool = getPool();
    const [queueResult, recentResult, runsResult, messageLogsResult] = await Promise.all([
      pool.query(
        `SELECT status, COUNT(*)::int AS count, MAX(updated_at) AS latest_updated_at
           FROM discord_delivery_queue
          WHERE channel_key = 'PRICE_DETECTION'
          GROUP BY status ORDER BY status`,
      ),
      pool.query(
        `SELECT status, attempts, last_error, updated_at
           FROM discord_delivery_queue
          WHERE channel_key = 'PRICE_DETECTION'
          ORDER BY updated_at DESC, id DESC LIMIT 20`,
      ),
      pool.query(
        `SELECT status, started_at, finished_at, duration_ms, summary
           FROM automation_runs
          WHERE module_key = 'price-detection'
          ORDER BY started_at DESC, id DESC LIMIT 10`,
      ),
      pool.query(
        `SELECT status, http_status, error_message, updated_at
           FROM discord_message_logs
          WHERE channel_key = 'PRICE_DETECTION'
          ORDER BY created_at DESC, id DESC LIMIT 10`,
      ),
    ]);

    const observedAt = new Date();
    return NextResponse.json({
      ok: true,
      observedAt: observedAt.toISOString(),
      queue: queueResult.rows.map((row: Record<string, unknown>) => ({
        status: String(row.status),
        count: Number(row.count),
        latestUpdatedAt: row.latest_updated_at instanceof Date ? row.latest_updated_at.toISOString() : row.latest_updated_at,
      })),
      recentDeliveries: recentResult.rows.map((row: Record<string, unknown>) => ({
        status: String(row.status),
        attempts: Number(row.attempts),
        ageSeconds: row.updated_at == null ? null : Math.max(0, Math.floor((observedAt.getTime() - new Date(String(row.updated_at)).getTime()) / 1000)),
        errorClass: safeErrorClass(row.last_error),
      })),
      recentScans: runsResult.rows.map((row: Record<string, unknown>) => ({
        status: String(row.status),
        startedAt: row.started_at instanceof Date ? row.started_at.toISOString() : row.started_at,
        finishedAt: row.finished_at instanceof Date ? row.finished_at.toISOString() : row.finished_at,
        durationMs: row.duration_ms == null ? null : Number(row.duration_ms),
        summary: safeRunSummary(row.summary),
      })),
      recentMessageLogs: messageLogsResult.rows.map((row: Record<string, unknown>) => ({
        status: ["SENDING", "SENT", "FAILED"].includes(String(row.status)) ? String(row.status) : "UNKNOWN",
        httpStatus: typeof row.http_status === "number" && Number.isInteger(row.http_status) && row.http_status >= 100 && row.http_status <= 599 ? row.http_status : null,
        errorClass: safeErrorClass(row.error_message),
        ageSeconds: row.updated_at == null ? null : Math.max(0, Math.floor((observedAt.getTime() - new Date(String(row.updated_at)).getTime()) / 1000)),
      })),
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("[API /debug/price-detection-status] Error:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ ok: false, error: "PRICE_DETECTION_STATUS_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
