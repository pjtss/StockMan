import { NextResponse } from "next/server";
import { deletePriceRule, parsePriceRuleInput, updatePriceRule } from "@/lib/price-detection-rules";
import { consumePriceDetectionPublicLimit } from "@/lib/price-detection-public-rate-limit";
import { hasSameOrigin, priceDetectionClientKey, readBoundedJson } from "@/lib/price-detection-request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (body: unknown, status = 200, extraHeaders: HeadersInit = {}) => NextResponse.json(body, { status, headers: { "cache-control": "no-store", ...extraHeaders } });
function rateLimited(retryAfterSeconds: number) { return json({ ok: false, error: "RATE_LIMITED" }, 429, { "retry-after": String(retryAfterSeconds) }); }
function validId(value: string) { return /^\d{1,18}$/.test(value); }

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const limit = consumePriceDetectionPublicLimit("write", priceDetectionClientKey(request).slice(0, 128));
  if (!limit.allowed) return rateLimited(limit.retryAfterSeconds);
  if (!hasSameOrigin(request)) return json({ ok: false, error: "INVALID_ORIGIN" }, 403);
  const { id } = await params;
  if (!validId(id)) return json({ ok: false, error: "INVALID_ID" }, 400);
  const parsed = await readBoundedJson(request);
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, parsed.error === "BODY_TOO_LARGE" ? 413 : 400);
  const input = parsePriceRuleInput(parsed.value);
  if (!input) return json({ ok: false, error: "INVALID_RULE" }, 400);
  try {
    const rule = await updatePriceRule(id, input);
    return rule === false ? json({ ok: false, error: "NOT_FOUND" }, 404) : json({ ok: true, rule });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "INSTRUMENT_NOT_ELIGIBLE") return json({ ok: false, error: code }, 422);
    if ((error as { code?: string })?.code === "23505") return json({ ok: false, error: "DUPLICATE_RULE" }, 409);
    return json({ ok: false, error: "PRICE_RULE_UPDATE_FAILED" }, 503);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const limit = consumePriceDetectionPublicLimit("write", priceDetectionClientKey(request).slice(0, 128));
  if (!limit.allowed) return rateLimited(limit.retryAfterSeconds);
  if (!hasSameOrigin(request)) return json({ ok: false, error: "INVALID_ORIGIN" }, 403);
  const { id } = await params;
  if (!validId(id)) return json({ ok: false, error: "INVALID_ID" }, 400);
  try {
    return await deletePriceRule(id) ? json({ ok: true }) : json({ ok: false, error: "NOT_FOUND" }, 404);
  } catch { return json({ ok: false, error: "PRICE_RULE_DELETE_FAILED" }, 503); }
}

// PUT and PATCH share the same full-rule validation and replacement.
export const PUT = PATCH;
