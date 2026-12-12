import { NextResponse } from "next/server";
import { isCronRequestAuthorized } from "@/lib/cron-auth";
import { loadFeatureModuleSettings, saveFeatureModuleSettings } from "@/lib/feature-module-settings";
import { isOfficialPriceDetectionDiscordWebhook } from "@/lib/price-detection-discord";
import { readBoundedJson } from "@/lib/price-detection-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isCronRequestAuthorized(request)) return json({ ok: false, error: "UNAUTHORIZED" }, 401);
  const body = await readBoundedJson(request, 4_096);
  if (!body.ok) return json({ ok: false, error: body.error }, body.error === "BODY_TOO_LARGE" ? 413 : 400);
  if (!body.value || typeof body.value !== "object" || Array.isArray(body.value)) return json({ ok: false, error: "INVALID_CONFIGURATION" }, 400);
  const input = body.value as Record<string, unknown>;
  if (Object.keys(input).length !== 1 || typeof input.webhookUrl !== "string" || !isOfficialPriceDetectionDiscordWebhook(input.webhookUrl)) {
    return json({ ok: false, error: "INVALID_DISCORD_WEBHOOK" }, 400);
  }
  try {
    const current = await loadFeatureModuleSettings("price-detection");
    await saveFeatureModuleSettings("price-detection", {
      ...current,
      featureSettings: {
        ...current.featureSettings,
        discordFormat: { ...current.featureSettings?.discordFormat, webhookUrl: input.webhookUrl },
      },
    });
    return json({ ok: true, configured: true, updatedAt: new Date().toISOString() });
  } catch {
    return json({ ok: false, error: "PRICE_DETECTION_DISCORD_CONFIGURATION_FAILED" }, 503);
  }
}

export async function GET(request: Request) {
  if (!isCronRequestAuthorized(request)) return json({ ok: false, error: "UNAUTHORIZED" }, 401);
  try {
    const settings = await loadFeatureModuleSettings("price-detection");
    const webhookUrl = settings.featureSettings?.discordFormat?.webhookUrl;
    const configured = typeof webhookUrl === "string" && isOfficialPriceDetectionDiscordWebhook(webhookUrl);
    return json({ ok: true, configured, storage: configured ? "database" : "missing" });
  } catch {
    return json({ ok: false, error: "PRICE_DETECTION_DISCORD_CONFIGURATION_UNAVAILABLE" }, 503);
  }
}
