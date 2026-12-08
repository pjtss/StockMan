import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { acquireAutomationLock } from "@/lib/automation-lock";
import { withAutomationRun } from "@/lib/automation-run";
import { loadLatestExecutedAutomationRun } from "@/lib/automation-run-repository";
import { loadFeatureModuleSettings } from "@/lib/feature-module-settings";
import { runKrDailyCacheNow } from "@/lib/kr-daily-cache-job";
import { parseManualCandleCacheRequest } from "@/lib/manual-candle-cache-request";
import { isDailyCandleAutomationEnabled } from "@/lib/us-daily-global-gate";
import { warmUsDailyPriceCache } from "@/lib/us-daily-price-cache-warm";

export const runtime = "nodejs";
export const maxDuration = 5_400;

const NO_STORE = { "cache-control": "no-store" };
const MANUAL_REFRESH_MIN_INTERVAL_SECONDS = 3_600;

function moduleKey(market: "KR" | "US") {
  return market === "KR" ? "kr-daily-cache" : "us-daily-cache";
}

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400, headers: NO_STORE }); }
  const input = parseManualCandleCacheRequest(body);
  if (!input) return NextResponse.json({ ok: false, error: "INVALID_REFRESH_REQUEST", supportedMarkets: ["KR", "US"], supportedTimeframes: ["D", "W", "M"] }, { status: 400, headers: NO_STORE });

  const key = moduleKey(input.market);
  let intervalSeconds = MANUAL_REFRESH_MIN_INTERVAL_SECONDS;
  try {
    if (!(await isDailyCandleAutomationEnabled())) return NextResponse.json({ ok: false, error: "DAILY_CACHE_AUTOMATION_DISABLED" }, { status: 409, headers: NO_STORE });
    const settings = await loadFeatureModuleSettings(key);
    if (!settings.enabled) return NextResponse.json({ ok: false, error: "DAILY_CACHE_MODULE_DISABLED" }, { status: 409, headers: NO_STORE });
    intervalSeconds = Math.max(MANUAL_REFRESH_MIN_INTERVAL_SECONDS, settings.intervalSeconds ?? MANUAL_REFRESH_MIN_INTERVAL_SECONDS);
  } catch (error) {
    console.error("[API /public/daily-cache/refresh] feature gate unavailable:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ ok: false, error: "REFRESH_GATE_UNAVAILABLE" }, { status: 503, headers: NO_STORE });
  }

  let lease: Awaited<ReturnType<typeof acquireAutomationLock>>;
  try { lease = await acquireAutomationLock(`public-daily-cache-refresh:${key}`); }
  catch (error) {
    console.error("[API /public/daily-cache/refresh] refresh lock unavailable:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ ok: false, error: "REFRESH_LOCK_UNAVAILABLE" }, { status: 503, headers: NO_STORE });
  }
  if (lease === null) return NextResponse.json({ ok: true, accepted: false, skipped: true, reason: "already_running", market: input.market, timeframe: input.timeframe }, { status: 202, headers: { ...NO_STORE, "retry-after": "60" } });

  try {
    const latestRun = await loadLatestExecutedAutomationRun(key);
    const latestStartedAt = latestRun?.started_at ? new Date(latestRun.started_at).getTime() : null;
    const elapsedSeconds = latestStartedAt == null ? null : Math.max(0, Math.floor((Date.now() - latestStartedAt) / 1_000));
    if (elapsedSeconds != null && elapsedSeconds < intervalSeconds) {
      const retryAfterSeconds = intervalSeconds - elapsedSeconds;
      await lease.release();
      return NextResponse.json({ ok: false, error: "DAILY_CACHE_REFRESH_COOLDOWN", retryAfterSeconds, intervalSeconds }, { status: 429, headers: { ...NO_STORE, "retry-after": String(retryAfterSeconds) } });
    }
  } catch (error) {
    await lease.release();
    console.error("[API /public/daily-cache/refresh] cooldown lookup unavailable:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ ok: false, error: "REFRESH_COOLDOWN_UNAVAILABLE" }, { status: 503, headers: NO_STORE });
  }

  const requestId = randomUUID();
  const jobType = `manual-candle-cache:${requestId}`;
  let transferred = false;
  try {
    after(async () => {
      try {
        const dimensions = { triggerType: "MANUAL", market: input.market, timeframe: input.timeframe, jobType } as const;
        const result = input.market === "KR"
          ? await withAutomationRun(key, () => runKrDailyCacheNow({ timeframes: [input.timeframe], force: true }), dimensions)
          : await withAutomationRun(key, (reportProgress) => warmUsDailyPriceCache({ timeframes: [input.timeframe], force: true, onProgress: reportProgress as ((progress: import("@/lib/us-daily-price-cache-warm").WarmProgress) => void) | undefined }), dimensions);
        console.info(`[ManualCandleCache] requestId=${requestId} market=${input.market} timeframe=${input.timeframe} instruments=${result.instrumentCount} success=${result.successCount} failures=${result.failureCount} saved=${result.savedCandleCount}`);
      } catch (error) {
        console.error(`[ManualCandleCache] requestId=${requestId} failed:`, error instanceof Error ? error.name : "unknown error");
      } finally {
        await lease.release();
      }
    });
    transferred = true;
    const statusUrl = `/api/public/daily-cache/refresh/status?requestId=${requestId}`;
    return NextResponse.json({ ok: true, accepted: true, status: "RUNNING", requestId, market: input.market, timeframe: input.timeframe, statusUrl, requestedAt: new Date().toISOString(), intervalSeconds }, { status: 202, headers: { ...NO_STORE, "retry-after": String(intervalSeconds) } });
  } catch (error) {
    console.error("[API /public/daily-cache/refresh] unable to queue refresh:", error instanceof Error ? error.name : "unknown error");
    return NextResponse.json({ ok: false, error: "REFRESH_QUEUE_FAILED" }, { status: 503, headers: NO_STORE });
  } finally {
    if (!transferred) await lease.release();
  }
}
