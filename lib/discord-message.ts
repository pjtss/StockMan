import { getPool } from "@/lib/db";

type DiscordPayload = Record<string, unknown>;

function summarize(payload: DiscordPayload) {
  const embed = Array.isArray(payload.embeds) ? payload.embeds[0] as Record<string, unknown> | undefined : undefined;
  const value = [embed?.title, payload.username, payload.content]
    .find((part) => typeof part === "string" && part.trim());
  return String(value ?? "Discord webhook message").replace(/[\r\n\t]+/g, " ").slice(0, 500);
}

function safeErrorMessage(message: string) {
  return message.replace(/https?:\/\/(?:discord(?:app)?\.com)\/api\/(?:v\d+\/)?webhooks\/[^\s)'"<>]+/gi, "[WEBHOOK_URL_REDACTED]");
}

/** Sends one webhook message and records its exact payload and outcome without storing the secret webhook URL. */
export async function sendDiscordMessage(channelKey: string, webhookUrl: string, init: RequestInit): Promise<Response> {
  const rawBody = typeof init.body === "string" ? init.body : "{}";
  let payload: DiscordPayload;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    payload = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as DiscordPayload : { value: parsed };
  } catch {
    payload = { raw: rawBody.slice(0, 100_000) };
  }

  const pool = getPool();
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO discord_message_logs (channel_key, message_summary, payload, status)
     VALUES ($1, $2, $3::jsonb, 'SENDING') RETURNING id`,
    [channelKey.slice(0, 120), summarize(payload), JSON.stringify(payload)],
  );
  const id = inserted.rows[0].id;
  let response: Response;
  try {
    const target = new URL(webhookUrl);
    if ((init.method ?? "GET").toUpperCase() === "POST" && target.pathname.includes("/webhooks/") && target.searchParams.get("wait") !== "true") {
      target.searchParams.set("wait", "true");
    }
    response = await fetch(target.toString(), init);
  } catch (error) {
    const message = safeErrorMessage(error instanceof Error ? error.message : "Discord request failed").slice(0, 1000);
    await pool.query("UPDATE discord_message_logs SET status = 'FAILED', error_message = $2, updated_at = NOW() WHERE id = $1", [id, message]);
    throw new Error(message);
  }

  let messageId: string | null = null;
  if (response.ok) {
    try {
      const body: unknown = await response.clone().json();
      if (body && typeof body === "object" && "id" in body && typeof body.id === "string") messageId = body.id.slice(0, 100);
    } catch { /* Discord may return an empty response when wait=true is omitted. */ }
  }
  await pool.query(
    `UPDATE discord_message_logs SET status = $2, http_status = $3, discord_message_id = $4,
     error_message = $5, sent_at = CASE WHEN $2 = 'SENT' THEN NOW() ELSE NULL END, updated_at = NOW() WHERE id = $1`,
    [id, response.ok ? "SENT" : "FAILED", response.status, messageId, response.ok ? null : `Discord HTTP ${response.status}`],
  );
  return response;
}
