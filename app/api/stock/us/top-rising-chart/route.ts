import { NextResponse } from "next/server";
import { getCachedUsTopRisingScopes, loadUsTopRisingScopes } from "@/lib/us-top-rising-universe";
import { saveUsTopRisingSnapshot } from "@/lib/us-top-rising-snapshot";
import { intradayMemoryState } from "@/lib/intraday-memory-state";
import { safeErrorMetadata } from "@/lib/error-diagnostics";
import { filterActiveUsCommonStockRows } from "@/lib/instrument-eligibility";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const memoryItems = intradayMemoryState.snapshot().current.filter((item) => ["NAS", "AMS", "NYS"].includes(item.market));
    // Reuse the worker's last upstream result (including exchange diagnostics
    // and original collection time). Hydrate only on a cold process start.
    const cached = getCachedUsTopRisingScopes();
    const result = cached ?? (memoryItems.length === 0 ? await loadUsTopRisingScopes() : null);
    const sourceItems = result ? result.scopes : memoryItems;
    const items = await filterActiveUsCommonStockRows<(typeof sourceItems)[number]>(sourceItems, {
      codeOf: (item) => item.code,
      marketOf: (item) => item.market,
    });
    const rateFor = (item: (typeof items)[number]) => {
      const value = "changeRate" in item ? item.changeRate : "rate" in item ? item.rate : null;
      return typeof value === "number" && Number.isFinite(value) ? value : null;
    };
    const kisRankedTop100ByExchange = Object.fromEntries(["NAS", "AMS", "NYS"].map((market) => [
      market,
      items
        .filter((item) => item.market === market)
        .sort((left, right) => (left.rank ?? Number.MAX_SAFE_INTEGER) - (right.rank ?? Number.MAX_SAFE_INTEGER) || String(left.code).localeCompare(String(right.code)))
        .slice(0, 100)
        .map((item) => ({ ...item, kisRank: item.rank ?? null, changeRate: rateFor(item) })),
    ]));
    const combinedTop100 = [...items]
      .sort((left, right) => {
        const leftRate = rateFor(left) ?? Number.NEGATIVE_INFINITY;
        const rightRate = rateFor(right) ?? Number.NEGATIVE_INFINITY;
        return rightRate - leftRate || String(left.market).localeCompare(String(right.market)) || (left.rank ?? Number.MAX_SAFE_INTEGER) - (right.rank ?? Number.MAX_SAFE_INTEGER);
      })
      .filter((item, index, all) => all.findIndex((candidate) => candidate.code === item.code) === index)
      .slice(0, 100)
      .map((item, index) => ({ ...item, changeRate: rateFor(item), combinedRank: index + 1 }));
    let snapshotId: string | null = null;
    let snapshotError: string | null = null;
    try {
      // Persist only a newly hydrated result, not every UI read of the cache.
      if (!cached && result && items.length > 0) {
        snapshotId = await saveUsTopRisingSnapshot({ ok: result.universe.ok, markets: result.universe.markets, scopes: items });
      }
    } catch (error) {
      snapshotError = safeErrorMetadata(error).errorCode;
      console.warn("[US TOP RISING] snapshot save failed", { errorCode: snapshotError });
    }
    const collectedAt = result?.universe.collectedAt ?? null;
    const collectedAtMs = collectedAt ? Date.parse(collectedAt) : NaN;
    const ageSeconds = Number.isFinite(collectedAtMs) ? Math.max(0, Math.floor((Date.now() - collectedAtMs) / 1000)) : null;
    const markets = result?.universe.markets.map((market: any) => ({
      market: market.market,
      status: market.status,
      responseOk: market.responseOk,
      sourceCount: market.sourceCount,
      requestedCount: 100,
      sourceComplete: market.sourceComplete,
      selectedCount: market.selectedCount,
      eligibleCommonStockCount: market.eligibleCommonStockCount ?? 0,
      productExcluded: market.productExcluded,
      invalidRows: market.invalidRows ?? 0,
      duplicateExcluded: market.duplicateExcluded ?? 0,
      fallbackUsed: market.fallbackUsed,
      collectedAt: market.collectedAt,
      error: market.error,
      warning: market.warning,
      kis: market.kis ? {
        rtCd: market.kis.rtCd ?? null,
        msgCd: market.kis.msgCd ?? null,
        recordCount: market.kis.recordCount ?? null,
      } : null,
    })) ?? [];
    return NextResponse.json({
      ok: result ? Boolean(result.universe.ok) : items.length > 0,
      complete: Boolean(result?.universe.complete),
      snapshotId,
      snapshotError,
      source: cached ? "KIS_TOP_RISING_PROCESS_CACHE" : "KIS_TOP_RISING_HYDRATION",
      items,
      kisRankedTop100ByExchange,
      combinedTop100,
      combinedTop100CandidateCount: items.length,
      requestedTopN: 100,
      topNPerExchange: 100,
      commonStockCount: items.length,
      markets,
      availableMarketCount: result?.universe.availableMarketCount ?? 0,
      completeMarketCount: result?.universe.completeMarketCount ?? 0,
      criteria: result?.universe.criteria ?? {},
      message: items.length > 0 ? undefined : "현재 표시 가능한 상승률 종목이 없습니다. 시장 응답·거래시간·보통주 마스터 상태를 확인하세요.",
      collectedAt,
      ageSeconds,
      stale: ageSeconds == null || ageSeconds > 60,
    }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ ok: false, items: [], error: "US_TOP_RISING_UNAVAILABLE", errorCode: safeErrorMetadata(error).errorCode }, { status: 502 });
  }
}
