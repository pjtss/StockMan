import { NextResponse } from "next/server";
import { isCronRequestAuthorized } from "@/lib/cron-auth";
import { refreshAccumulationSnapshot } from "@/lib/accumulation-snapshot";

export const runtime = "nodejs";
export const maxDuration = 1800;

export async function POST(request: Request) {
  if (!isCronRequestAuthorized(request)) return NextResponse.json({ ok: false }, { status: 401 });
  const region = new URL(request.url).searchParams.get("region");
  if (region !== "KR" && region !== "US") return NextResponse.json({ ok: false }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, region, ...await refreshAccumulationSnapshot(region) });
  } catch {
    return NextResponse.json({ ok: false, error: "ACCUMULATION_REFRESH_FAILED" }, { status: 503 });
  }
}
