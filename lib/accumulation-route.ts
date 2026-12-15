import { NextResponse } from "next/server";
import { runAccumulationScreener } from "./accumulation-screener";
import type { AccumulationRegion } from "./accumulation-session";

/** Expose only a fixed category, never database messages or connection details. */
export function accumulationFailureCategory(error: unknown): string {
  if (error instanceof Error && error.message === "ACCUMULATION_SCAN_TIMEOUT") return "scan-timeout";
  if (error instanceof Error && error.message === "ACCUMULATION_POOL_TIMEOUT") return "pool-timeout";
  if (error instanceof Error && error.message === "INVALID_ACCUMULATION_SNAPSHOT") return "snapshot";
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  if (code === "57014") return "query-timeout";
  if (code === "55P03") return "lock-timeout";
  if (["22023", "25001", "0A000"].includes(code)) return "snapshot-or-query";
  if (["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "57P01", "53300"].includes(code)) return "connection";
  return "unavailable";
}

export async function handleAccumulationRequest(request: Request, region: AccumulationRegion) {
  const params = new URL(request.url).searchParams;
  const values: Record<string, number> = {};
  for (const key of ["limit", "minRvol", "minScore"]) {
    if (!params.has(key)) continue;
    const raw = params.get(key)!;
    const value = Number(raw);
    if (!raw.trim() || !Number.isFinite(value) || value < 0 || (key === "limit" && (!Number.isInteger(value) || value < 1)) || (key === "minScore" && value > 100)) {
      return NextResponse.json({ ok: false, error: "INVALID_SCAN_PARAMETER", parameter: key }, { status: 400 });
    }
    values[key] = value;
  }
  try {
    const report = await runAccumulationScreener(region, { ...values, limit: Math.min(values.limit ?? 100, 1000) });
    const { loadMs, evaluateMs, totalMs, sourceLoad } = report.timings ?? { loadMs: 0, evaluateMs: 0, totalMs: 0, sourceLoad: undefined };
    const sourceTiming = sourceLoad ? `, source-pool-sum;dur=${sourceLoad.poolWait.totalMs}, source-query-sum;dur=${sourceLoad.query.totalMs}, source-map-sum;dur=${sourceLoad.mapping.totalMs}, source-gate-sum;dur=${sourceLoad.snapshotGate.totalMs + sourceLoad.partitionGate.totalMs}` : "";
    return NextResponse.json(report, { headers: {
      "server-timing": `db-load;dur=${loadMs}, evaluate;dur=${evaluateMs}, total;dur=${totalMs}` + sourceTiming,
      "x-scan-load-ms": String(loadMs),
      "x-scan-evaluate-ms": String(evaluateMs),
      "x-scan-total-ms": String(totalMs),
    } });
  } catch (error) {
    return NextResponse.json({ ok: false, error: region + "_ACCUMULATION_UNAVAILABLE" }, {
      status: 503, headers: { "x-scan-failure": accumulationFailureCategory(error) },
    });
  }
}
