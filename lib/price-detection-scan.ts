import { getPool } from "@/lib/db";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";
import { fetchKrPriceDetail } from "@/lib/kis-kr-price-detail";
import { fetchKisUsPriceDetail, getKisUsPriceDetailOutput, getKisUsPriceDetailPrice } from "@/lib/kis-us-price-detail";
import { getPriceRules, type PriceRule } from "@/lib/price-detection-rules";
import { evaluatePriceRule } from "@/lib/price-detection-evaluator";
import { retryDiscordDeliveries } from "@/lib/discord-delivery-retry";
import { mapWithConcurrency } from "@/lib/map-with-concurrency";

// The shared KIS throttle still controls request start rate and retries.
const QUOTE_GROUP_CONCURRENCY = 4;

type Quote = { price: number; changeRate: number | null; name: string; fetchedAt: Date; currency: "KRW" | "USD" };
type EligibleRule = PriceRule & { id: string };

const TZ_FORMATTERS = {
  KR: new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  US: new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
};

function isRegularSession(market: "KR" | "US", now: Date) {
  const parts = TZ_FORMATTERS[market].formatToParts(now);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  if (!["Mon", "Tue", "Wed", "Thu", "Fri"].includes(weekday ?? "")) return false;
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? -1);
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? -1);
  const clock = hour * 60 + minute;
  return market === "KR" ? clock >= 9 * 60 && clock < 15 * 60 + 30 : clock >= 9 * 60 + 30 && clock < 16 * 60;
}

async function loadEligibleEnabledRules(rules: PriceRule[]): Promise<EligibleRule[]> {
  const enabled = rules.filter((rule) => rule.enabled);
  if (!enabled.length) return [];
  const ids = enabled.map((rule) => Number(rule.id)).filter(Number.isSafeInteger);
  const pool = getPool();
  const krSql = commonStockEligibilitySql("KR", "u", { requireDailyActive: false });
  const usSql = commonStockEligibilitySql("US", "u", { requireDailyActive: false });
  const result = await pool.query(
    `SELECT r.id, r.market, r.exchange, r.code, r.name, r.rule_type, r.threshold, r.enabled, r.created_at, r.updated_at
       FROM price_detection_rules r
       JOIN kr_common_stock_universe u ON r.market='KR' AND u.market=r.exchange AND u.code=r.code
       JOIN LATERAL (SELECT market_cap FROM instrument_fundamental_snapshots f
                      WHERE f.market=u.market AND f.code=u.code ORDER BY fetched_at DESC LIMIT 1) cap ON cap.market_cap > 30000000000
      WHERE r.enabled=TRUE AND r.id = ANY($1::bigint[]) AND ${krSql}
     UNION ALL
     SELECT r.id, r.market, r.exchange, r.code, r.name, r.rule_type, r.threshold, r.enabled, r.created_at, r.updated_at
       FROM price_detection_rules r
       JOIN us_common_stock_universe u ON r.market='US' AND u.market=r.exchange AND u.code=r.code
      WHERE r.enabled=TRUE AND r.id = ANY($1::bigint[]) AND ${usSql}`,
    [ids],
  );
  const cachedById = new Map(enabled.map((rule) => [rule.id, rule]));
  return result.rows.map((row: Record<string, unknown>) => cachedById.get(String(row.id))).filter((rule): rule is PriceRule => Boolean(rule));
}

async function fetchQuote(rule: PriceRule): Promise<Quote | null> {
  if (rule.market === "KR") {
    const result = await fetchKrPriceDetail(rule.code).catch(() => null);
    if (!result?.ok || result.price === null || result.price <= 0) return null;
    return { price: result.price, changeRate: result.changeRate, name: result.productName || rule.name, fetchedAt: new Date(), currency: "KRW" };
  }
  const result = await fetchKisUsPriceDetail({ code: rule.code, market: rule.exchange, forceRefresh: true, allowStaleFallback: false }).catch(() => null);
  if (!result?.ok || result.stale || !result.parsed) return null;
  const output = getKisUsPriceDetailOutput(result.parsed);
  const price = getKisUsPriceDetailPrice(result.parsed);
  if (price === null || price <= 0) return null;
  const rateRaw = output.t_xrat ?? output.t_rate;
  const rate = rateRaw == null || String(rateRaw).trim() === "" ? null : Number(String(rateRaw).replace(/,/g, ""));
  return { price, changeRate: rate !== null && Number.isFinite(rate) ? rate : null, name: String(output.name ?? output.enname ?? rule.name), fetchedAt: new Date(), currency: "USD" };
}

function ruleLabel(ruleType: PriceRule["ruleType"]) {
  return ({ PRICE_ABOVE: "가격 이상", PRICE_BELOW: "가격 이하", CROSS_ABOVE: "가격 상향 돌파", CROSS_BELOW: "가격 하향 돌파", CHANGE_RATE_ABOVE: "등락률 이상", CHANGE_RATE_BELOW: "등락률 이하" } as const)[ruleType];
}

function makeDeliveryPayload(rule: PriceRule, quote: Quote) {
  const percent = rule.ruleType.startsWith("CHANGE_RATE_");
  const conditionValue = percent ? quote.changeRate : quote.price;
  const formatted = new Intl.NumberFormat(rule.market === "KR" ? "ko-KR" : "en-US", { maximumFractionDigits: 4 }).format(rule.threshold);
  const observed = quote.fetchedAt.toLocaleString("ko-KR", { timeZone: rule.market === "KR" ? "Asia/Seoul" : "America/New_York", dateStyle: "medium", timeStyle: "medium" });
  const content = [
    `🚨 가격 조건 감지 · ${rule.market === "KR" ? "국내" : "미국"} ${rule.exchange}`,
    `종목: ${quote.name} (${rule.code})`,
    `조건: ${ruleLabel(rule.ruleType)} ${formatted}${percent ? "%" : ` ${quote.currency}`}`,
    `현재가: ${new Intl.NumberFormat(rule.market === "KR" ? "ko-KR" : "en-US", { maximumFractionDigits: 6 }).format(quote.price)} ${quote.currency}`,
    `등락률: ${quote.changeRate === null ? "확인 불가" : `${quote.changeRate.toFixed(2)}%`}`,
    `조회 시각: ${observed} (${rule.market === "KR" ? "KST" : "ET"})`,
    "가격 조건 도달 알림이며 매매 추천이 아닙니다.",
  ].join("\n");
  return { username: "STOCKMAN 가격 감지", content: content.slice(0, 1_950), allowed_mentions: { parse: [] } };
}

async function observeRule(rule: PriceRule, quote: Quote) {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const previousResult = await client.query("SELECT last_value, is_matched FROM price_detection_rule_states WHERE rule_id=$1 FOR UPDATE", [rule.id]);
    const previous = previousResult.rows[0] ? { lastValue: previousResult.rows[0].last_value == null ? null : Number(previousResult.rows[0].last_value), isMatched: Boolean(previousResult.rows[0].is_matched) } : null;
    const quoteValue = { price: quote.price, changeRate: quote.changeRate };
    const evaluation = evaluatePriceRule(rule, quoteValue, previous);
    if (evaluation.value === null) { await client.query("ROLLBACK"); return false; }
    await client.query(
      `INSERT INTO price_detection_rule_states(rule_id,last_value,is_matched,last_observed_at,updated_at)
       VALUES($1,$2,$3,$4,NOW())
       ON CONFLICT(rule_id) DO UPDATE SET last_value=EXCLUDED.last_value,is_matched=EXCLUDED.is_matched,last_observed_at=EXCLUDED.last_observed_at,updated_at=NOW()`,
      [rule.id, evaluation.value, evaluation.isMatched, quote.fetchedAt],
    );
    if (evaluation.shouldNotify) {
      const externalId = `PRICE_DETECTION:${rule.id}:${quote.fetchedAt.getTime()}`;
      await client.query(
        `INSERT INTO discord_delivery_queue(external_id,channel_key,payload)
         VALUES($1,'PRICE_DETECTION',$2::jsonb) ON CONFLICT(external_id) DO NOTHING`,
        [externalId, JSON.stringify(makeDeliveryPayload(rule, quote))],
      );
    }
    await client.query("COMMIT");
    return evaluation.shouldNotify;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

export async function runPriceDetectionScan(now = new Date()) {
  const delivery = await retryDiscordDeliveries(10, "PRICE_DETECTION");
  const rules = await getPriceRules();
  const enabled = rules.filter((rule) => rule.enabled);
  if (!enabled.length) return { ok: delivery.failed === 0 && delivery.permanentFailed === 0 && delivery.persistenceFailed === 0, skipped: true, reason: "no_enabled_rules", rules: 0, checked: 0, matched: 0, delivery };
  const markets = [...new Set(enabled.map((rule) => rule.market))];
  const openMarkets = new Set(markets.filter((market) => isRegularSession(market, now)));
  const scheduledRules = enabled.filter((rule) => openMarkets.has(rule.market));
  if (!scheduledRules.length) return { ok: delivery.failed === 0 && delivery.permanentFailed === 0 && delivery.persistenceFailed === 0, skipped: true, reason: "outside_regular_session", rules: enabled.length, checked: 0, matched: 0, delivery };
  const eligibleRules = await loadEligibleEnabledRules(scheduledRules);
  const grouped = new Map<string, PriceRule[]>();
  for (const rule of eligibleRules) {
    const key = `${rule.market}:${rule.exchange}:${rule.code}`;
    const bucket = grouped.get(key) ?? [];
    bucket.push(rule);
    grouped.set(key, bucket);
  }
  const results = await mapWithConcurrency([...grouped.values()], QUOTE_GROUP_CONCURRENCY, async (group) => {
    const quote = await fetchQuote(group[0]);
    if (!quote) return { checked: 0, quoteFailures: 1, matched: 0 };
    let matched = 0;
    // Rules sharing a quote retain their original evaluation order.
    for (const rule of group) if (await observeRule(rule, quote)) matched++;
    return { checked: 1, quoteFailures: 0, matched };
  });
  const { checked, quoteFailures, matched } = results.reduce((total, result) => ({
    checked: total.checked + result.checked,
    quoteFailures: total.quoteFailures + result.quoteFailures,
    matched: total.matched + result.matched,
  }), { checked: 0, quoteFailures: 0, matched: 0 });
  return { ok: quoteFailures === 0 && delivery.failed === 0 && delivery.permanentFailed === 0 && delivery.persistenceFailed === 0, rules: scheduledRules.length, eligibleRules: eligibleRules.length, checked, quoteFailures, matched, delivery };
}
