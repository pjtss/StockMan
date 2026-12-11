import { NextResponse } from "next/server";
import { loadFeatureModuleSettings, saveFeatureModuleSettings } from "@/lib/feature-module-settings";
import { loadIntradayMvpPolicy, invalidateIntradayMvpPolicyCache } from "@/lib/intraday-mvp-policy";
import { getIntradayWorkerSnapshot } from "@/lib/intraday-detection-worker";
import { isCronRequestAuthorized } from "@/lib/cron-auth";
import { requireUserSession } from "@/lib/user-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function GET(request: Request) {
  if (!(await requireUserSession()) || !isCronRequestAuthorized(request)) return json({ ok: false, error: "UNAUTHORIZED" }, 401);
  try {
    const [settings, effectivePolicy] = await Promise.all([
      loadFeatureModuleSettings("intraday-mvp"),
      loadIntradayMvpPolicy(),
    ]);
    const saved = settings.featureSettings?.intradayMvpPolicy;
    return json({
      ok: true,
      module: "intraday-mvp",
      enabled: settings.enabled,
      schedule: { startTime: settings.startTime, endTime: settings.endTime, activeDays: settings.activeDays, intervalSeconds: settings.intervalSeconds ?? null },
      policy: {
        stored: { windowMinutes: saved?.windowMinutes ?? null, thresholdPercent: saved?.thresholdPercent ?? null },
        effective: effectivePolicy,
        matchesStored: saved?.windowMinutes === effectivePolicy.windowMinutes && Number(saved?.thresholdPercent) === effectivePolicy.thresholdPercent,
      },
      worker: { ...getIntradayWorkerSnapshot(), lastError: getIntradayWorkerSnapshot().lastError ? "PRESENT" : null },
      discordWebhookConfigured: Boolean(saved?.webhookUrl?.trim() || process.env.INTRADAY_MVP_DISCORD_WEBHOOK_URL?.trim()),
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return json({ ok: false, error: "INTRADAY_MVP_SETTINGS_UNAVAILABLE" }, 503);
  }
}

export async function POST(request: Request) {
  if (!(await requireUserSession()) || !isCronRequestAuthorized(request)) return json({ ok: false, error: "UNAUTHORIZED" }, 401);
  let body: unknown;
  try { body = await request.json(); } catch { return json({ ok: false, error: "INVALID_JSON" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "INVALID_POLICY" }, 400);
  const input = body as Record<string, unknown>;
  if (Object.keys(input).some((key) => !["windowMinutes", "thresholdPercent"].includes(key))) return json({ ok: false, error: "UNSUPPORTED_SETTING" }, 400);
  const windowMinutes = Number(input.windowMinutes);
  const thresholdPercent = Number(input.thresholdPercent);
  if (![1, 5].includes(windowMinutes) || !Number.isFinite(thresholdPercent) || thresholdPercent <= 0 || thresholdPercent > 100) return json({ ok: false, error: "INVALID_POLICY" }, 400);
  try {
    const current = await loadFeatureModuleSettings("intraday-mvp");
    await saveFeatureModuleSettings("intraday-mvp", {
      ...current,
      featureSettings: { ...current.featureSettings, intradayMvpPolicy: { ...current.featureSettings?.intradayMvpPolicy, windowMinutes: windowMinutes as 1 | 5, thresholdPercent } },
    });
    invalidateIntradayMvpPolicyCache();
    const effectivePolicy = await loadIntradayMvpPolicy();
    return json({ ok: true, module: "intraday-mvp", policy: { windowMinutes: effectivePolicy.windowMinutes, thresholdPercent: effectivePolicy.thresholdPercent }, updatedAt: new Date().toISOString() });
  } catch {
    return json({ ok: false, error: "INTRADAY_MVP_SETTINGS_UPDATE_FAILED" }, 503);
  }
}
