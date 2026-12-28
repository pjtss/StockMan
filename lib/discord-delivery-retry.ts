import { claimDueDiscordDeliveries, getMarketRssDeliveryArticleSnapshot, markDiscordDeliverySending, markDiscordDeliverySkipped, markDiscordDeliverySuperseded, persistDiscordDeliveryOutcome } from "@/lib/discord-delivery-queue";
import { loadFeatureDiscordDebugWebhook, loadFeatureDiscordWebhook } from "@/lib/discord-config";
import { createDiscordHttpError, isRetryableDiscordError, parseMarketRssDeliveryArticleId, withDiscordWaitParameter } from "@/lib/discord-delivery-policy";
import { toTextWebhookPayload } from "@/lib/discord-text";
import { isMarketRssNotificationSnapshot, matchesMarketRssNotificationSnapshot } from "@/lib/market-rss-notification-snapshot";
import { DISCORD_SUPPRESS_EMBEDS_FLAG } from "@/lib/market-rss-notification-message";
import { isMarketRssDiscordSourceAllowed } from "@/lib/market-rss-discord-policy";
import { sendDiscordMessage } from "@/lib/discord-message";
import { isOfficialPriceDetectionDiscordWebhook } from "@/lib/price-detection-discord";

async function webhookFor(channelKey: string) {
  const map: Record<string, { module: Parameters<typeof loadFeatureDiscordWebhook>[0]; env: string[] }> = {
    OBV: { module: "us-daily-indicators", env: ["US_DAILY_INDICATORS_DISCORD_WEBHOOK_URL", "US_OBV_DISCORD_WEBHOOK_URL"] },
    NEWS_RADAR: { module: "us-news-radar", env: ["NEWS_RADAR_DISCORD_WEBHOOK_URL"] },
    BREAKING_NEWS: { module: "us-breaking-news-forwarder", env: ["KIS_BREAKING_NEWS_DISCORD_WEBHOOK_URL"] },
    MARKET_RSS: { module: "market-rss", env: ["MARKET_RSS_DISCORD_WEBHOOK_URL"] },
    PRICE_DETECTION: { module: "price-detection", env: ["PRICE_DETECTION_DISCORD_WEBHOOK_URL"] },
  };
  const target = map[channelKey];
  if (!target) return "";
  const webhook = await loadFeatureDiscordWebhook(target.module, target.env);
  if (channelKey !== "PRICE_DETECTION") return webhook;
  return isOfficialPriceDetectionDiscordWebhook(webhook) ? webhook : "";
}

function persistenceErrorClass(error: unknown): string {
  const seen = new Set<object>();
  let current: unknown = error;
  let safeName = "error";
  let stack = "";
  for (let depth = 0; depth < 6 && current && typeof current === "object" && !seen.has(current); depth++) {
    seen.add(current);
    if (current instanceof Error && /claim_lost_before_(?:send|outcome_persist|supersede)/.test(current.message)) return "claim_lost";
    if (current instanceof Error && current.name && current.name !== "Error") {
      safeName = current.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32) || "error";
      stack = current.stack ?? stack;
    }
    if ("code" in current) {
      const code = (current as { code?: unknown }).code;
      if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return `postgres_${code}`;
      if (typeof code === "string" && ["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "EHOSTUNREACH", "ENETUNREACH"].includes(code)) return `node_${code.toLowerCase()}`;
    }
    current = "cause" in current ? (current as { cause?: unknown }).cause : undefined;
  }
  const stackClass = /discord-delivery-queue\./i.test(stack) ? "queue" : /discord-message\./i.test(stack) ? "message" : /(?:^|[\\/])drizzle-orm(?:[\\/]|$)/i.test(stack) ? "drizzle" : /(?:^|[\\/])pg(?:[\\/]|$)/i.test(stack) ? "pg" : /undici/i.test(stack) ? "fetch" : "unknown";
  if (stackClass !== "unknown") return `error_type_${safeName}_at_${stackClass}`;
  const firstFrame = stack.split(/\r?\n/).find((line) => /^\s*at\s+/.test(line))?.trim().replace(/^at\s+/, "").split(/\s+\(/, 1)[0] ?? "";
  const safeFunction = firstFrame.toLowerCase().replace(/[^a-z0-9_$<>.]+/g, "_").slice(0, 32);
  if (safeFunction && safeFunction !== "<anonymous>") return `error_type_${safeName}_fn_${safeFunction}`;
  return `error_type_${safeName}`;
}

function countPersistenceFailure(results: { persistenceFailed: number; persistenceErrorClasses: Record<string, number> }, error: unknown, phase: "snapshot" | "supersede" | "outcome") {
  results.persistenceFailed++;
  const errorClass = persistenceErrorClass(error);
  const key = `${phase}_${errorClass}`;
  results.persistenceErrorClasses[key] = (results.persistenceErrorClasses[key] ?? 0) + 1;
}

export async function retryDiscordDeliveries(limit = 50, channelKey?: string) {
  const claim = await claimDueDiscordDeliveries(limit, channelKey);
  const deliveries = claim.deliveries;
  const results = { claimed: deliveries.length, staleRecovered: claim.staleRecovered, uncertain: claim.uncertain, superseded: 0, sent: 0, failed: 0, permanentFailed: 0, persistenceFailed: 0, persistenceErrorClasses: {} as Record<string, number>, recovered: 0, repeatedFailure: 0, attempts: 0 };
  for (const delivery of deliveries) {
    const articleId = delivery.channelKey === "MARKET_RSS" ? parseMarketRssDeliveryArticleId(delivery.externalId) : null;
    const payload = delivery.payload as Record<string, unknown>;
    const storedSnapshot = payload._marketRssSnapshot;
    let expectedStatus: "PROCESSING" | "SENDING" = "PROCESSING";
    let expectedUpdatedAt = delivery.updatedAt;
    let sendError: unknown = null;
    let sendFailed = false;
    try {
      const webhook = await webhookFor(delivery.channelKey);
      if (!webhook) throw new Error(`webhook_missing:${delivery.channelKey}`);
      if (articleId != null) {
        let currentSnapshot;
        try {
          currentSnapshot = await getMarketRssDeliveryArticleSnapshot(articleId);
        } catch (error) {
          // Do not send an RSS retry when its current translation snapshot cannot be verified.
          countPersistenceFailure(results, error, "snapshot");
          continue;
        }
        if (isMarketRssNotificationSnapshot(storedSnapshot) && !isMarketRssDiscordSourceAllowed(currentSnapshot?.source)) {
          await markDiscordDeliverySkipped(delivery.id, "source_not_allowed_for_discord", articleId);
          results.superseded++;
          continue;
        }
        if (!isMarketRssNotificationSnapshot(storedSnapshot)
          || !currentSnapshot
          || !matchesMarketRssNotificationSnapshot(storedSnapshot, currentSnapshot)) {
          try {
            await markDiscordDeliverySuperseded({ id: delivery.id, articleId, claimedAt: delivery.updatedAt });
            results.superseded++;
          } catch (error) {
            countPersistenceFailure(results, error, "supersede");
          }
          continue;
        }
      }
      expectedUpdatedAt = await markDiscordDeliverySending(delivery.id, delivery.updatedAt);
      expectedStatus = "SENDING";
      const { _marketRssSnapshot: _ignoredSnapshot, ...webhookPayload } = payload;
      if (isMarketRssNotificationSnapshot(storedSnapshot) && storedSnapshot.source === "STOCKTITAN") {
        if (typeof webhookPayload.content === "string") {
          webhookPayload.content = webhookPayload.content
            .split(/\r?\n/)
            .filter((line) => !/^(?:출처|등락률):\s*/.test(line))
            .join("\n");
        }
        webhookPayload.flags = Number(webhookPayload.flags || 0) | DISCORD_SUPPRESS_EMBEDS_FLAG;
      }
      const response = await sendDiscordMessage(delivery.channelKey, withDiscordWaitParameter(webhook), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(toTextWebhookPayload(webhookPayload)), signal: AbortSignal.timeout(8_000) });
      if (!response.ok) throw await createDiscordHttpError(response);
    } catch (error) {
      sendFailed = true;
      sendError = error;
    }

    if (sendFailed) {
      const message = sendError instanceof Error ? sendError.message : String(sendError);
      results.failed += 1;
      results.attempts += delivery.attempts + 1;
      const retryable = isRetryableDiscordError(sendError);
      try {
        await persistDiscordDeliveryOutcome({ id: delivery.id, articleId, status: retryable ? "PENDING" : "FAILED", attempts: delivery.attempts + 1, claimedAt: expectedUpdatedAt, expectedStatus, error: message });
      } catch (error) {
        countPersistenceFailure(results, error, "outcome");
        continue;
      }
      if (retryable) {
        if (delivery.attempts + 1 >= 5) results.repeatedFailure += 1;
      } else {
        results.permanentFailed += 1;
      }
      continue;
    }

    try {
      await persistDiscordDeliveryOutcome({ id: delivery.id, articleId, status: "SENT", attempts: delivery.attempts + 1, claimedAt: expectedUpdatedAt, expectedStatus });
      results.sent += 1;
      results.attempts += delivery.attempts + 1;
      if (delivery.attempts > 0) results.recovered += 1;
    } catch (error) {
      // Discord accepted the message; leave SENDING for uncertainty quarantine
      // rather than automatically resending a possible duplicate.
      countPersistenceFailure(results, error, "outcome");
    }
  }
  if (deliveries.length > 0 || results.uncertain > 0) {
    const debugWebhook = await loadFeatureDiscordDebugWebhook("discord-delivery-retry");
    if (debugWebhook) {
      const status = results.repeatedFailure > 0 || results.permanentFailed > 0 || results.persistenceFailed > 0 || results.uncertain > 0 ? "CRITICAL" : results.recovered > 0 ? "RECOVERED" : results.failed > 0 ? "WARNING" : "INFO";
      const content = [`🛠️ **Discord 재전송 통계 · ${status}**`, `대상: ${results.claimed}건`, `최종 성공: ${results.sent}건`, `재시도 후 복구: ${results.recovered}건`, `변경된 RSS payload 폐기: ${results.superseded}건`, `재시도 대기: ${results.failed - results.permanentFailed}건`, `영구 오류 종료: ${results.permanentFailed}건`, `미확정 격리: ${results.uncertain}건`, `stale 선전송 작업 복구: ${results.staleRecovered}건`, `DB 상태 기록 실패: ${results.persistenceFailed}건`, `5회 이상 반복 실패: ${results.repeatedFailure}건`, `총 시도 횟수: ${results.attempts}회`, `확인 시각: ${new Date().toISOString()}`].join("\n");
      try { await sendDiscordMessage("DELIVERY_RETRY_DEBUG", `${debugWebhook}${debugWebhook.includes("?") ? "&" : "?"}wait=true`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "STOCKMAN DEBUG", content, allowed_mentions: { parse: [] } }) }); } catch { /* debug delivery must never fail the retry job */ }
    }
  }
  return results;
}
