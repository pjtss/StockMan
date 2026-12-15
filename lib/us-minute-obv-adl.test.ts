import { afterEach, describe, expect, it, vi } from "vitest";
import { calculateMinuteObvAdl, scanUsMinuteObvAdl } from "./us-minute-obv-adl";

const mocks = vi.hoisted(() => ({ fetchTurnover: vi.fn(), loadScopes: vi.fn(), loadSettings: vi.fn(), writeCache: vi.fn() }));

vi.mock("@/lib/kis-us-minute-turnover", () => ({ fetchUsMinuteTurnover: mocks.fetchTurnover }));
vi.mock("@/lib/us-top-rising-universe", () => ({ loadUsTopRisingScopes: mocks.loadScopes }));
vi.mock("@/lib/feature-module-settings", () => ({ loadFeatureModuleSettings: mocks.loadSettings }));
vi.mock("@/lib/kis-cache", () => ({ writeKisCache: mocks.writeCache }));

const policy = { topN: 100, obvSignalPeriod: 3, adlSignalPeriod: 3, requireRisingSignals: true, minChangeRate: 0 };

describe("1분봉 OBV·ADL", () => {
  it("calculates volume OBV and high-low ADL with signals", () => {
    const points = Array.from({ length: 8 }, (_, i) => ({ time: `2026082010${String(i).padStart(2, "0")}`, price: 10.8 + i, high: 11 + i, low: 9 + i, volume: 100 + i * 10 }));
    const result = calculateMinuteObvAdl(points, policy);
    expect(result.ready).toBe(true);
    expect(result.obv).toBeGreaterThan(result.obvSignal!);
    expect(result.adl).toBeGreaterThan(result.adlSignal!);
    expect(result.signalsRising).toBe(true);
  });

  it("rejects a series shorter than the signal window", () => {
    const result = calculateMinuteObvAdl([{ time: "1", price: 10, volume: 100 }], policy);
    expect(result.ready).toBe(false);
    expect(result.obv).toBeNull();
  });

  afterEach(() => vi.clearAllMocks());

  const configureSingleScope = () => {
    mocks.loadSettings.mockResolvedValue({ featureSettings: { minuteObvAdlPolicy: policy } });
    mocks.loadScopes.mockResolvedValue({ scopes: [{ market: "NAS", code: "AAA", name: "Example", rank: 1, changeRate: 2 }], universe: { ok: true, complete: true } });
  };

  it("classifies a KIS provider error separately from insufficient candle history without retaining the raw message", async () => {
    configureSingleScope();
    mocks.fetchTurnover.mockResolvedValue({ ok: false, status: 200, response: { parsed: { rt_cd: "1", msg_cd: "EGW00003", msg1: "credential should not be persisted" } }, points: [] });

    const result = await scanUsMinuteObvAdl();

    expect(result.failureCount).toBe(1);
    expect(result.failureCodeCounts).toEqual({ KIS_PROVIDER_ERROR: 1 });
    expect(result.providerMessageCodeCounts).toEqual({ EGW00003: 1 });
    expect(result.results[0]).toMatchObject({ status: "FAILED", error: "KIS_PROVIDER_ERROR", providerMessageCode: "EGW00003" });
    expect(JSON.stringify(result)).not.toContain("credential should not be persisted");
    expect(result.fetchDurationP50Ms).toBeGreaterThanOrEqual(0);
    expect(result.fetchDurationP95Ms).toBeGreaterThanOrEqual(result.fetchDurationP50Ms);
  });

  it("reports insufficient history only for a successful KIS response with too few valid points", async () => {
    configureSingleScope();
    mocks.fetchTurnover.mockResolvedValue({ ok: true, status: 200, response: { parsed: { rt_cd: "0", msg_cd: "MCA00000" } }, points: [{ time: "20261214100000", price: 10, volume: 100 }] });

    const result = await scanUsMinuteObvAdl();

    expect(result.failureCodeCounts).toEqual({ INSUFFICIENT_1M_CANDLES: 1 });
    expect(result.providerMessageCodeCounts).toEqual({});
  });

  it("classifies a missing KIS response instead of reporting it as missing candle history", async () => {
    configureSingleScope();
    mocks.fetchTurnover.mockResolvedValue(null);

    const result = await scanUsMinuteObvAdl();

    expect(result.failureCodeCounts).toEqual({ KIS_TOKEN_UNAVAILABLE: 1 });
    expect(result.results[0].error).toBe("KIS_TOKEN_UNAVAILABLE");
  });

  it("rejects incomplete pagination before calculating or caching signals", async () => {
    configureSingleScope();
    mocks.fetchTurnover.mockResolvedValue({ ok: true, status: 200, complete: false, response: { parsed: { rt_cd: "0" } }, points: [] });
    const result = await scanUsMinuteObvAdl();
    expect(result.failureCodeCounts).toEqual({ KIS_INCOMPLETE_PAGINATION: 1 });
    expect(result.qualifiedCount).toBe(0);
    expect(mocks.writeCache).not.toHaveBeenCalled();
    expect(mocks.fetchTurnover).toHaveBeenCalledWith({ code: "AAA", market: "NAS", logDiagnostics: false });
  });

  it("does not treat missing minute volume as zero volume", async () => {
    configureSingleScope();
    mocks.fetchTurnover.mockResolvedValue({ ok: true, status: 200, complete: true, response: { parsed: { rt_cd: "0" } }, points: Array.from({ length: 5 }, (_, i) => ({ time: String(i), price: 10 + i })) });
    const result = await scanUsMinuteObvAdl();
    expect(result.failureCodeCounts).toEqual({ INCOMPLETE_1M_VOLUME: 1 });
    expect(result.results[0].pointCount).toBe(0);
    expect(mocks.writeCache).not.toHaveBeenCalled();
  });

  it("accepts the configured page limit as the bounded history window", async () => {
    configureSingleScope();
    mocks.fetchTurnover.mockResolvedValue({ ok: true, status: 200, complete: false, paginationStopReason: "page_limit", response: { parsed: { rt_cd: "0" } }, points: Array.from({ length: 5 }, (_, i) => ({ time: String(i), price: 10 + i, volume: 100, high: 11 + i, low: 9 + i })) });
    const result = await scanUsMinuteObvAdl();
    expect(result.failureCount).toBe(0);
    expect(mocks.writeCache).toHaveBeenCalled();
  });
});
