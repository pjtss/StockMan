import { NextResponse } from "next/server";
import { getPriceRules } from "@/lib/price-detection-rules";
import { consumePriceDetectionPublicLimit } from "@/lib/price-detection-public-rate-limit";
import { priceDetectionClientKey } from "@/lib/price-detection-request";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const limit = consumePriceDetectionPublicLimit("read", priceDetectionClientKey(request).slice(0, 128));
  if (!limit.allowed) return NextResponse.json({ ok: false, error: "RATE_LIMITED" }, { status: 429, headers: { "cache-control": "no-store", "retry-after": String(limit.retryAfterSeconds) } });
  try {
    const rules = await getPriceRules();
    return NextResponse.json({ ok: true, rules }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, error: "PRICE_RULES_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
