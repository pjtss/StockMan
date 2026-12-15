import { fetchUsMinuteTurnover } from "@/lib/kis-us-minute-turnover";
import { loadUsTopRisingScopes } from "@/lib/us-top-rising-universe";
import { loadFeatureModuleSettings } from "@/lib/feature-module-settings";
import { writeKisCache } from "@/lib/kis-cache";

export type UsMinuteObvAdlPolicy = { topN: number; obvSignalPeriod: number; adlSignalPeriod: number; requireRisingSignals: boolean; minChangeRate: number };
export type UsMinuteObvAdlFailureCode = "KIS_TOKEN_UNAVAILABLE" | "KIS_HTTP_ERROR" | "KIS_PROVIDER_ERROR" | "KIS_INCOMPLETE_PAGINATION" | "INCOMPLETE_1M_VOLUME" | "INSUFFICIENT_1M_CANDLES" | "KIS_TIMEOUT" | "KIS_REQUEST_ERROR";
export type UsMinuteObvAdlResult = { market: string; code: string; name: string; rank: number; changeRate: number | null; pointCount: number; obv: number | null; obvSignal: number | null; adl: number | null; adlSignal: number | null; obvAboveSignal: boolean; adlAboveSignal: boolean; signalsRising: boolean; qualifies: boolean; status: "QUALIFIED" | "NOT_QUALIFIED" | "FAILED"; error?: UsMinuteObvAdlFailureCode; providerMessageCode?: string; requestDurationMs?: number };

function ema(values: number[], period: number) {
  const alpha = 2 / (period + 1);
  return values.reduce<number[]>((out, value, i) => { out.push(i === 0 ? value : value * alpha + out[i - 1] * (1 - alpha)); return out; }, []);
}

export function calculateMinuteObvAdl(points: Array<{ time: string; price: number; volume: number; high?: number; low?: number }>, policy: UsMinuteObvAdlPolicy) {
  const rows = points.filter((p) => Number.isFinite(p.price) && p.price > 0 && Number.isFinite(p.volume) && p.volume >= 0).sort((a, b) => a.time.localeCompare(b.time));
  if (rows.length < Math.max(policy.obvSignalPeriod, policy.adlSignalPeriod) + 1) return { ready: false, pointCount: rows.length, obv: null, obvSignal: null, adl: null, adlSignal: null, obvAboveSignal: false, adlAboveSignal: false, signalsRising: false };
  let obvValue = 0;
  const obv = rows.map((row, i) => { if (i > 0) obvValue += row.price > rows[i - 1].price ? row.volume : row.price < rows[i - 1].price ? -row.volume : 0; return obvValue; });
  let adlValue = 0;
  const adl = rows.map((row) => { const high = row.high ?? row.price; const low = row.low ?? row.price; const range = high - low; const multiplier = range > 0 ? ((row.price - low) - (high - row.price)) / range : 0; adlValue += multiplier * row.volume; return adlValue; });
  const os = ema(obv, policy.obvSignalPeriod), as = ema(adl, policy.adlSignalPeriod);
  const obvSignal = os.at(-1)!, adlSignal = as.at(-1)!;
  return { ready: true, pointCount: rows.length, obv: obv.at(-1)!, obvSignal, adl: adl.at(-1)!, adlSignal, obvAboveSignal: obv.at(-1)! > obvSignal, adlAboveSignal: adl.at(-1)! > adlSignal, signalsRising: os.at(-1)! > (os.at(-2) ?? os.at(-1)!) && as.at(-1)! > (as.at(-2) ?? as.at(-1)!) };
}

function safeProviderMessageCode(value: unknown) {
  return typeof value === "string" && /^[A-Z0-9_]{1,32}$/.test(value) ? value : undefined;
}

function requestFailureCode(error: unknown): UsMinuteObvAdlFailureCode {
  const name = error && typeof error === "object" && "name" in error ? String((error as { name?: unknown }).name) : "";
  return name === "TimeoutError" || name === "AbortError" ? "KIS_TIMEOUT" : "KIS_REQUEST_ERROR";
}

function percentile(values: number[], fraction: number) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

export async function scanUsMinuteObvAdl(options: { policy?: Partial<UsMinuteObvAdlPolicy>; concurrency?: number } = {}) {
  const startedAt = performance.now();
  const settings = await loadFeatureModuleSettings("us-minute-obv-adl");
  const configured = settings.featureSettings?.minuteObvAdlPolicy as Partial<UsMinuteObvAdlPolicy> | undefined;
  const policy: UsMinuteObvAdlPolicy = {
    topN: Math.max(1, Math.min(100, Math.floor(Number(options.policy?.topN ?? configured?.topN ?? 100)))),
    obvSignalPeriod: Math.max(2, Math.floor(Number(options.policy?.obvSignalPeriod ?? configured?.obvSignalPeriod ?? 9))),
    adlSignalPeriod: Math.max(2, Math.floor(Number(options.policy?.adlSignalPeriod ?? configured?.adlSignalPeriod ?? 9))),
    requireRisingSignals: options.policy?.requireRisingSignals ?? configured?.requireRisingSignals ?? true,
    minChangeRate: Number(options.policy?.minChangeRate ?? configured?.minChangeRate ?? 0),
  };
  const universe = await loadUsTopRisingScopes();
  const scopes = universe.scopes.filter((scope) => (scope.rank ?? 999) <= policy.topN && (scope.changeRate ?? 0) >= policy.minChangeRate);
  const results: UsMinuteObvAdlResult[] = [];
  const requestDurationsMs: number[] = [];
  let cursor = 0;
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, 8));

  async function worker() {
    while (true) {
      const scope = scopes[cursor++];
      if (!scope) return;
      const requestStartedAt = performance.now();
      try {
        const response = await fetchUsMinuteTurnover({ code: scope.code, market: scope.market, logDiagnostics: false });
        const requestDurationMs = Math.max(0, Math.round(performance.now() - requestStartedAt));
        requestDurationsMs.push(requestDurationMs);
        if (!response) {
          results.push({ market: scope.market, code: scope.code, name: scope.name ?? "", rank: scope.rank ?? 0, changeRate: scope.changeRate ?? null, pointCount: 0, obv: null, obvSignal: null, adl: null, adlSignal: null, obvAboveSignal: false, adlAboveSignal: false, signalsRising: false, qualifies: false, status: "FAILED", error: "KIS_TOKEN_UNAVAILABLE", requestDurationMs });
          continue;
        }
        const parsed = response?.response?.parsed && typeof response.response.parsed === "object" ? response.response.parsed as Record<string, unknown> : {};
        const providerMessageCode = safeProviderMessageCode(parsed.msg_cd);
        let failureCode: UsMinuteObvAdlFailureCode | undefined;
        if (response.status < 200 || response.status >= 300) failureCode = "KIS_HTTP_ERROR";
        else if (!response.ok || String(parsed.rt_cd ?? "0") !== "0") failureCode = "KIS_PROVIDER_ERROR";
        else if (response.complete === false && response.paginationStopReason !== "page_limit") failureCode = "KIS_INCOMPLETE_PAGINATION";
        else if (response.points.some((point) => point.price > 0 && (point.volume == null || !Number.isFinite(point.volume) || point.volume < 0))) failureCode = "INCOMPLETE_1M_VOLUME";

        if (failureCode) {
          results.push({ market: scope.market, code: scope.code, name: scope.name ?? "", rank: scope.rank ?? 0, changeRate: scope.changeRate ?? null, pointCount: 0, obv: null, obvSignal: null, adl: null, adlSignal: null, obvAboveSignal: false, adlAboveSignal: false, signalsRising: false, qualifies: false, status: "FAILED", error: failureCode, ...(providerMessageCode ? { providerMessageCode } : {}), requestDurationMs });
          continue;
        }

        const points = (response.points ?? []).map((point) => ({ time: point.time, price: point.price, volume: point.volume ?? NaN, high: point.high, low: point.low }));
        const calculation = calculateMinuteObvAdl(points, policy);
        const qualifies = calculation.ready && calculation.obvAboveSignal && calculation.adlAboveSignal && (!policy.requireRisingSignals || calculation.signalsRising);
        const error = calculation.ready ? undefined : "INSUFFICIENT_1M_CANDLES";
        results.push({ market: scope.market, code: scope.code, name: scope.name ?? "", rank: scope.rank ?? 0, changeRate: scope.changeRate ?? null, pointCount: calculation.pointCount, obv: calculation.obv, obvSignal: calculation.obvSignal, adl: calculation.adl, adlSignal: calculation.adlSignal, obvAboveSignal: calculation.obvAboveSignal, adlAboveSignal: calculation.adlAboveSignal, signalsRising: calculation.signalsRising, qualifies, status: error ? "FAILED" : qualifies ? "QUALIFIED" : "NOT_QUALIFIED", ...(error ? { error } : {}), ...(providerMessageCode ? { providerMessageCode } : {}), requestDurationMs });
      } catch (error) {
        const requestDurationMs = Math.max(0, Math.round(performance.now() - requestStartedAt));
        requestDurationsMs.push(requestDurationMs);
        const errorCode = requestFailureCode(error);
        results.push({ market: scope.market, code: scope.code, name: scope.name ?? "", rank: scope.rank ?? 0, changeRate: scope.changeRate ?? null, pointCount: 0, obv: null, obvSignal: null, adl: null, adlSignal: null, obvAboveSignal: false, adlAboveSignal: false, signalsRising: false, qualifies: false, status: "FAILED", error: errorCode, requestDurationMs });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, scopes.length)) }, worker));
  results.sort((a, b) => Number(b.qualifies) - Number(a.qualifies) || a.market.localeCompare(b.market) || a.rank - b.rank);
  const qualified = results.filter((result) => result.qualifies);
  const failed = results.filter((result) => result.status === "FAILED");
  const failureCodeCounts = failed.reduce<Record<string, number>>((counts, result) => {
    const code = result.error ?? "UNKNOWN_FAILURE";
    counts[code] = (counts[code] ?? 0) + 1;
    return counts;
  }, {});
  const providerMessageCodeCounts = failed.reduce<Record<string, number>>((counts, result) => {
    if (result.error === "KIS_PROVIDER_ERROR" && result.providerMessageCode) counts[result.providerMessageCode] = (counts[result.providerMessageCode] ?? 0) + 1;
    return counts;
  }, {});
  const responseDuration = {
    fetchDurationMs: Math.round(requestDurationsMs.reduce((sum, value) => sum + value, 0)),
    fetchDurationP50Ms: percentile(requestDurationsMs, 0.5),
    fetchDurationP95Ms: percentile(requestDurationsMs, 0.95),
  };
  const successCount = results.length - failed.length;
  const failureCount = failed.length;
  const ok = universe.universe.ok === true && universe.universe.complete === true && failureCount === 0;
  const universeAvailable = universe.universe.ok === true && universe.universe.complete === true;
  const status = !universeAvailable || (results.length > 0 && successCount === 0) ? "FAILED" : ok ? "COMPLETED" : "PARTIAL";
  const payload = {
    scope: "US", timeframe: "1m", updatedAt: new Date().toISOString(), policy, universe: universe.universe,
    instrumentCount: scopes.length, successCount, failureCount, qualifiedCount: qualified.length, qualified, results,
    failureCodeCounts, providerMessageCodeCounts, ...responseDuration, durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
  };
  if (ok) await writeKisCache("minute-obv-adl:US:1m", payload);
  return { ok, status, universeAvailable, ...payload };
}
