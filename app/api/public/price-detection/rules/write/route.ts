import { NextResponse } from "next/server";
import { parsePriceRuleInput } from "@/lib/price-detection-rules";
import { registerPriceRule, registerPriceRules } from "@/lib/price-detection-registration";
import { consumePriceDetectionPublicLimit } from "@/lib/price-detection-public-rate-limit";
import { hasSameOrigin, priceDetectionClientKey, readBoundedJson } from "@/lib/price-detection-request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (body: unknown, status = 200, extraHeaders: HeadersInit = {}) => NextResponse.json(body, { status, headers: { "cache-control": "no-store", ...extraHeaders } });

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) return json({ ok: false, error: "INVALID_ORIGIN" }, 403);
  const parsed = await readBoundedJson(request, 8192);
  const batchSize = parsed.ok && parsed.value && typeof parsed.value === "object" && "items" in parsed.value && Array.isArray(parsed.value.items)
    ? Math.min(20, parsed.value.items.length) : 1;
  const limit = consumePriceDetectionPublicLimit("write", priceDetectionClientKey(request).slice(0, 128), Date.now(), batchSize);
  if (!limit.allowed) return json({ ok: false, error: "RATE_LIMITED" }, 429, { "retry-after": String(limit.retryAfterSeconds) });
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, parsed.error === "BODY_TOO_LARGE" ? 413 : 400);
  const value = parsed.value;
  if (value && typeof value === "object" && "items" in value) {
    const items = (value as { items: unknown }).items;
    if (!Array.isArray(items) || items.length < 1 || items.length > 20) return json({ ok: false, error: "INVALID_RULE" }, 400);
    return json({ ok: true, results: await registerPriceRules(items) });
  }
  const input = parsePriceRuleInput(value);
  if (!input) return json({ ok: false, error: "INVALID_RULE" }, 400);
  const result = await registerPriceRule(input);
  if (result.ok) return json(result, 201);
  const status = result.error === "INSTRUMENT_NOT_ELIGIBLE" ? 422
    : result.error === "RULE_LIMIT_REACHED" || result.error === "DUPLICATE_RULE" ? 409 : 503;
  return json(result, status);
}
