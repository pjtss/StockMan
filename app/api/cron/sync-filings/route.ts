import { NextResponse } from "next/server";
import { runFilingSync } from "@/lib/filing-sync";

export const dynamic = "force-dynamic";

async function handleSyncFilings(request: Request) {

  try {
    return NextResponse.json(await runFilingSync());
  } catch (error) {
    console.error("[API /cron/sync-filings] Error:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ ok: false, error: "FILING_SYNC_FAILED" }, { status: 502 });
  }
}

export const POST = handleSyncFilings;
