import { NextResponse } from "next/server";
import { fetchAmsScoutCandidates } from "@/lib/kis-ams-scout";
import { filterActiveUsCommonStockRows } from "@/lib/instrument-eligibility";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = await fetchAmsScoutCandidates();
    const candidates = await filterActiveUsCommonStockRows(result.candidates, { market: "AMS", codeOf: (row) => row.symb });
    const failedSymbols = await filterActiveUsCommonStockRows((result.failedSymbols ?? []).map((code) => ({ code })), { market: "AMS", codeOf: (row) => row.code });
    return NextResponse.json({ ...result, candidates, failedSymbols: failedSymbols.map((row) => row.code) }, {
      status: result.ok ? 200 : result.status,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "US_AMS_SCOUT_UNAVAILABLE" }, { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
}
