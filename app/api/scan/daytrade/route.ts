import { after, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { recommendMultiTimeframe } from "@/lib/multi-timeframe-recommendations";
import { readKisCache, writeKisCache } from "@/lib/kis-cache";
import { withAutomationLock } from "@/lib/automation-lock";
import { safeErrorMetadata } from "@/lib/error-diagnostics";

export const maxDuration = 900;

type ScanOutput = Awaited<ReturnType<typeof recommendMultiTimeframe>>;
type ScanJobState = {
  scanId: string;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED";
  queuedAt: string;
  updatedAt: string;
  errorCode?: string;
};

const CACHE_MAX_AGE_MS = 55 * 60 * 1000;
const QUEUED_STATE_MAX_AGE_MS = 10 * 60 * 1000;
const keyFor = (market: "KR" | "US", limit: number) => `technical-entry-analysis:${market}:scalp:${limit}`;
const jobKeyFor = (market: "KR" | "US", limit: number) => `${keyFor(market, limit)}:job`;
const isRecent = (value: string | undefined, maxAgeMs: number) => {
  const timestamp = value ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) && Date.now() - timestamp >= 0 && Date.now() - timestamp < maxAgeMs;
};

function scanQueuedResponse(market: "KR" | "US", limit: number, job: ScanJobState | null) {
  const body = {
    ok: false,
    status: job?.status === "FAILED" ? "FAILED" : "SCANNING",
    market,
    mode: "scalp",
    requestedResultLimit: limit,
    scanId: job?.scanId ?? null,
    scanStartedAt: job?.queuedAt ?? null,
    retryAfterSeconds: 10,
    results: [],
    qualifiedCount: 0,
    message: "후보 전체를 확인 중입니다. 같은 URL을 다시 요청해 완료 상태를 확인하세요.",
    ...(job?.status === "FAILED" ? { error: "DAYTRADE_SCAN_UNAVAILABLE", detail: job.errorCode ?? "UNKNOWN" } : {}),
  };
  return NextResponse.json(body, {
    status: job?.status === "FAILED" ? 503 : 202,
    headers: { "retry-after": "10", "cache-control": "no-store" },
  });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const market = params.get("market")?.toUpperCase() === "KR" ? "KR" : "US";
  const rawLimit = Number(params.get("limit") ?? 30);
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.trunc(rawLimit))) : 30;

  // One-result requests usually finish within a single small KIS batch. Keep
  // the common quick lookup synchronous; larger scans continue after 202.
  if (limit === 1) {
    try {
      return NextResponse.json(await recommendMultiTimeframe(market, "scalp", limit));
    } catch (error) {
      return NextResponse.json({ ok: false, error: "DAYTRADE_SCAN_UNAVAILABLE", detail: safeErrorMetadata(error).errorCode }, { status: 503 });
    }
  }

  const resultKey = keyFor(market, limit);
  const jobKey = jobKeyFor(market, limit);
  try {
    const cached = await readKisCache<ScanOutput>(resultKey);
    if (cached && isRecent(cached.responseMeta?.generatedAt, CACHE_MAX_AGE_MS)) {
      return NextResponse.json(cached, { headers: { "cache-control": "no-store" } });
    }

    let job = await readKisCache<ScanJobState>(jobKey);
    if (!job || !isRecent(job.updatedAt, QUEUED_STATE_MAX_AGE_MS) || job.status === "COMPLETED" || job.status === "FAILED") {
      const now = new Date().toISOString();
      job = { scanId: randomUUID(), status: "QUEUED", queuedAt: now, updatedAt: now };
      await writeKisCache(jobKey, job);
      const scanId = job.scanId;
      const queuedAt = job.queuedAt;
      after(async () => {
        const didRun = await withAutomationLock(`technical-entry-analysis:${market}:scalp:${limit}`, async () => {
          const startedAt = new Date().toISOString();
          await writeKisCache(jobKey, { scanId, status: "RUNNING", queuedAt, updatedAt: startedAt } satisfies ScanJobState);
          try {
            await recommendMultiTimeframe(market, "scalp", limit);
            await writeKisCache(jobKey, { scanId, status: "COMPLETED", queuedAt, updatedAt: new Date().toISOString() } satisfies ScanJobState);
          } catch (error) {
            const diagnostics = safeErrorMetadata(error);
            console.error(`[DayTradeScan] background scan failed market=${market} limit=${limit} code=${diagnostics.errorCode}`);
            await writeKisCache(jobKey, { scanId, status: "FAILED", queuedAt, updatedAt: new Date().toISOString(), errorCode: diagnostics.errorCode } satisfies ScanJobState);
          }
        });
        if (didRun === null) {
          await writeKisCache(jobKey, { scanId, status: "QUEUED", queuedAt, updatedAt: new Date().toISOString() } satisfies ScanJobState);
        }
      });
    }
    return scanQueuedResponse(market, limit, job);
  } catch (error) {
    return NextResponse.json({ ok: false, error: "DAYTRADE_SCAN_UNAVAILABLE", detail: safeErrorMetadata(error).errorCode }, { status: 503 });
  }
}
