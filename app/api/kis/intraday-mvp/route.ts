import { NextResponse } from "next/server";
import { intradayMemoryState } from "@/lib/intraday-memory-state";
import { getIntradayWorkerSnapshot } from "@/lib/intraday-detection-worker";
import { isDomesticScannerOpen, isUsScannerOpen } from "@/lib/scanner-hours";
import { loadIntradayMvpPolicy } from "@/lib/intraday-mvp-policy";
import { filterActiveUsCommonStockRows } from "@/lib/instrument-eligibility";

export const dynamic = "force-dynamic";

/** Returns qualified candidates and recent in-memory turnover for the US focus pool. */
export async function GET() {
  const snapshot = intradayMemoryState.snapshot();
  let current = snapshot.current;
  try {
    const usRows = current.filter((item) => ["NAS", "NYS", "AMS"].includes(item.market));
    const activeUsRows = await filterActiveUsCommonStockRows(usRows, { codeOf: (item) => item.code, marketOf: (item) => item.market });
    const activeKeys = new Set(activeUsRows.map((item) => `${item.market}:${item.code}`));
    current = current.filter((item) => !["NAS", "NYS", "AMS"].includes(item.market) || activeKeys.has(`${item.market}:${item.code}`));
  } catch {
    return NextResponse.json({ ok: false, error: "COMMON_STOCK_UNIVERSE_UNAVAILABLE" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const policy = await loadIntradayMvpPolicy();
  const [domesticOpen, usOpen] = await Promise.all([
    isDomesticScannerOpen(),
    isUsScannerOpen(),
  ]);
  const currentTop100 = new Set(current.map((item) => `${item.market}:${item.code}`));
  const currentByKey = new Map(current.map((item) => [`${item.market}:${item.code}`, item]));
  const rollingByKey = new Map(snapshot.rollingTurnover.map((entry) => [entry.key, entry]));
  const items = snapshot.candidates
    .filter((candidate) => candidate.mvpTracking && candidate.mvpQualified && currentTop100.has(`${candidate.market}:${candidate.code}`))
    .map((candidate) => ({
      market: candidate.market,
      code: candidate.code,
      marketCap: candidate.marketCap ?? null,
      marketCapObservedAt: candidate.marketCapObservedAt ?? null,
      marketCapFetchedAt: candidate.marketCapFetchedAt ?? null,
      rollingTradingValue: candidate.rollingTurnoverValue ?? 0,
      rollingTurnoverRatio: candidate.rollingTurnoverRatio ?? null,
      turnoverWindows: intradayMemoryState.getRollingTurnoverWindows(candidate.market, candidate.code, candidate.marketCap),
      windowStart: candidate.turnoverWindowStart ?? null,
      windowEnd: candidate.turnoverWindowEnd ?? null,
      sampleCount: rollingByKey.get(`${candidate.market}:${candidate.code}`)?.buckets.length ?? 0,
      state: candidate.state ?? null,
      lastObservedAt: candidate.lastObservedAt ?? null,
    }));

  // Minute quotes are intentionally limited to the existing priority-selected
  // focus pool to preserve KIS request budgets. This is not a claim that every
  // common stock in the three exchange TOP100 lists has minute observations.
  const usFocusItems = snapshot.candidates
    .filter((candidate) => candidate.mvpTracking && candidate.focusTracking && ["NAS", "AMS", "NYS"].includes(candidate.market) && currentTop100.has(`${candidate.market}:${candidate.code}`))
    .map((candidate) => {
      const current = currentByKey.get(`${candidate.market}:${candidate.code}`);
      const turnoverWindows = intradayMemoryState.getRollingTurnoverWindows(candidate.market, candidate.code, candidate.marketCap);
      const latestWindow = turnoverWindows[0];
      return {
        market: candidate.market,
        code: candidate.code,
        name: current?.name ?? candidate.code,
        rank: current?.rank ?? candidate.focusRank ?? null,
        marketCap: candidate.marketCap ?? null,
        marketCapObservedAt: candidate.marketCapObservedAt ?? null,
        marketCapFetchedAt: candidate.marketCapFetchedAt ?? null,
        currency: "USD",
        status: latestWindow?.sampleCount ? "OBSERVING" : "WAITING_FOR_FIRST_SAMPLE",
        state: candidate.state ?? "WARMING_UP",
        turnoverWindows,
        lastObservedAt: latestWindow?.windowEnd ? new Date(latestWindow.windowEnd).toISOString() : null,
      };
    })
    .sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER));

  const worker = getIntradayWorkerSnapshot();
  const tracked = snapshot.candidates.filter((candidate) => candidate.mvpTracking).length;
  const qualified = snapshot.candidates.filter((candidate) => candidate.mvpTracking && candidate.mvpQualified).length;
  const sessionOpen = domesticOpen || usOpen;
  const detectionEnabled = process.env.INTRADAY_DETECTION_ENABLED !== "false";
  const statusReason = items.length > 0
    ? "QUALIFIED"
    : tracked === 0
      ? "NO_TOP100"
      : !detectionEnabled
        ? "DISABLED"
        : worker.status === "STOPPED" && !sessionOpen
          ? "OUTSIDE_SESSION"
          : worker.status === "STOPPED"
            ? "STOPPED"
        : "OBSERVING";
  const statusMessage = items.length > 0 ? `${items.length}개 종목이 ${policy.windowMinutes}분 거래대금 조건을 충족했습니다.` : tracked === 0 ? "현재 TOP100 후보를 수집하지 못했습니다. 장중 여부와 KIS 응답, 워커 상태를 확인하세요." : `TOP100 후보 ${tracked}개를 관측 중입니다. 종목별 최소 ${policy.requiredSamples}개 1분 샘플과 최근 ${policy.windowMinutes}분 누적 거래대금 ${policy.thresholdPercent}% 조건이 아직 충족되지 않았습니다.`;
  const explicitKillSwitch = process.env.INTRADAY_DETECTION_ENABLED === "false";
  const resolvedStatusMessage = explicitKillSwitch
    ? "탐지 워커가 운영 환경변수 INTRADAY_DETECTION_ENABLED=false로 중지되어 있습니다. 알림을 사용하려면 해당 긴급 중지값을 제거하거나 true로 변경하세요."
    : statusMessage;
  return NextResponse.json({
    ok: true,
    mode: "INTRADAY_MVP_TURNOVER",
    collectedAt: new Date().toISOString(),
    criteria: { source: "TOP100_RISING", windowMinutes: policy.windowMinutes, requiredSamples: policy.requiredSamples, minTurnoverToMarketCapRatio: policy.threshold, minTurnoverToMarketCapPercent: policy.thresholdPercent, bucketMinutes: 1, retainedTurnoverMinutes: 10, retentionSource: "PROCESS_MEMORY", marketCapSource: "KIS_FIXED" },
    status: { worker, reason: statusReason, detectionEnabled: !explicitKillSwitch, explicitKillSwitch, top100CandidateCount: current.length, trackedCandidateCount: tracked, usFocusPoolCount: usFocusItems.length, qualifiedCandidateCount: qualified, message: resolvedStatusMessage },
    items,
    usFocusItems,
  });
}
