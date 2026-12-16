import { loadFeatureDiscordDebugWebhook } from "@/lib/discord-config";
import { sendDiscordMessage } from "@/lib/discord-message";

const COOLDOWN_MS = 15 * 60_000;
const sentAt = new Map<string, number>();
const pending = new Set<string>();

function safeIdentifier(value: string, fallback: string) {
  return /^[a-zA-Z0-9_.:-]{1,80}$/.test(value) ? value : fallback;
}

/** Send bounded, code-only diagnostics to the debugging channel. */
export async function reportDataManagementFailure(input: {
  operation: "db-retention" | "health-probe-retention";
  failures: Record<string, string>;
  requestId?: string | null;
}) {
  const failures = Object.entries(input.failures)
    .map(([table, code]) => [safeIdentifier(table, "unknown"), safeIdentifier(code, "UNKNOWN")] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  if (!failures.length) return { sent: false, reason: "no_failure" };
  const fingerprint = JSON.stringify([input.operation, failures]);
  const now = Date.now();
  for (const [key, time] of sentAt) if (now - time >= COOLDOWN_MS) sentAt.delete(key);
  if (pending.has(fingerprint) || sentAt.has(fingerprint)) return { sent: false, reason: "deduplicated" };
  pending.add(fingerprint);
  try {
    // The settings database can be the failing dependency. Bound its lookup.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fallback = process.env.STOCKMAN_DEBUG_DISCORD_WEBHOOK_URL?.trim() || "";
    const webhook = await Promise.race([
      loadFeatureDiscordDebugWebhook("db-retention").catch(() => fallback),
      new Promise<string>((resolve) => { timer = setTimeout(() => resolve(fallback), 1000); }),
    ]).finally(() => { if (timer) clearTimeout(timer); });
    if (!webhook) {
      console.warn("[data-management-discord] Debug webhook not configured", input.operation);
      return { sent: false, reason: "webhook_not_configured" };
    }
    const lines = failures.map(([table, code]) => `${table}: ${code}`).join("\n");
    const content = [
      "🚨 STOCKMAN 데이터 관리 실패",
      `작업: ${input.operation}`,
      `실패 항목: ${failures.length}개`,
      lines.length > 1250 ? `${lines.slice(0, 1250)}\n…` : lines,
      `요청 ID: ${safeIdentifier(input.requestId ?? "", "-")}`,
      `시각: ${new Date(now).toISOString()}`,
    ].join("\n");
    const endpoint = new URL(webhook);
    endpoint.searchParams.set("wait", "true");
    const response = await sendDiscordMessage("DATA_MANAGEMENT", endpoint.toString(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "STOCKMAN DEBUG", content, allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) {
      if (sentAt.size >= 256) sentAt.delete(sentAt.keys().next().value!);
      sentAt.set(fingerprint, now);
    }
    if (!response.ok) console.warn("[data-management-discord] Delivery rejected", input.operation, response.status);
    return { sent: response.ok, status: response.status };
  } catch {
    console.warn("[data-management-discord] Delivery unavailable", input.operation);
    return { sent: false, reason: "discord_unavailable" };
  } finally {
    pending.delete(fingerprint);
  }
}
