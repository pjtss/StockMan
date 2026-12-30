import { NextResponse } from "next/server";
import { fetchKisUsTopRisingApi } from "@/lib/kis-us-api";
import { filterActiveUsCommonStockRows } from "@/lib/instrument-eligibility";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const result = await fetchKisUsTopRisingApi({
      excd: url.searchParams.get("excd") || undefined,
      gubn: url.searchParams.get("gubn") || undefined,
      nday: url.searchParams.get("nday") || undefined,
      // The endpoint represents the exchange TOP100 universe. VOL_RANG=5 can
      // return a successful but truncated page (for example only six NAS rows)
      // during live sessions, so the default must request the full ranking.
      volRang: url.searchParams.get("volRang") || "0",
    });

    if (!result) return NextResponse.json({ ok: false, error: "US_TOP_RISING_UNAVAILABLE" }, { status: 503 });

    if (!result.ok) {
      return NextResponse.json({ ok: false, error: "KIS_UPSTREAM_ERROR", upstreamStatus: result.status }, { status: 502, headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    const parsed = result.response.parsed as any;
    const output = [parsed?.output, parsed?.output2, parsed?.output1].find(Array.isArray) ?? [];
    const requestedMarket = url.searchParams.get("excd")?.trim().toUpperCase();
    const market = ["NAS", "NASDAQ"].includes(requestedMarket ?? "") ? "NAS" : ["NYS", "NYSE"].includes(requestedMarket ?? "") ? "NYS" : ["AMS", "AMEX"].includes(requestedMarket ?? "") ? "AMS" : undefined;
    const rows = await filterActiveUsCommonStockRows(output, market ? { market } : {});

    return NextResponse.json(rows, { status: 200, headers: { "Cache-Control": "no-store, max-age=0", "X-Stock-Eligibility": "active-common-stock-only" } });
  } catch { return NextResponse.json({ ok: false, error: "US_TOP_RISING_UNAVAILABLE" }, { status: 503 }); }
}
