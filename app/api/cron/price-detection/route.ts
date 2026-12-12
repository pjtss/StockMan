import { NextResponse } from "next/server";
import { isCronRequestAuthorized } from "@/lib/cron-auth";
import { withExclusiveAutomationRun } from "@/lib/automation-run";
import { runPriceDetectionScan } from "@/lib/price-detection-scan";

export const runtime = "nodejs";
export const maxDuration = 180;

export async function POST(request: Request) {
  if (!isCronRequestAuthorized(request)) return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  try {
    const run = await withExclusiveAutomationRun("price-detection", () => runPriceDetectionScan());
    const result = run.acquired ? run.result : { ok: true, skipped: true, reason: "already_running" };
    return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("[API /cron/price-detection] Error:", error instanceof Error ? error.message.slice(0, 500) : "unknown error");
    return NextResponse.json({ ok: false, error: "PRICE_DETECTION_SCAN_FAILED" }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
