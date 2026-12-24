import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ readKisCache: vi.fn() }));
vi.mock("@/lib/kis-cache", () => ({ readKisCache: mocks.readKisCache }));

import { getDailyCacheCommand, loadDailyCacheCommand, splitDailyCacheCommand } from "./discord-daily-cache";

describe("Discord daily detection cache commands", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps the four requested commands to cache keys", () => {
    expect(getDailyCacheCommand("kr-bollinger-cache")?.key).toBe("daily-bollinger:KR:D:LOWER_OR_BELOW");
    expect(getDailyCacheCommand("us-bollinger-cache")?.key).toBe("daily-bollinger:US:D:LOWER_OR_BELOW");
    expect(getDailyCacheCommand("kr-bollinger-middle-lower-cache")?.key).toBe("daily-bollinger:KR:D:MIDDLE_TO_LOWER");
    expect(getDailyCacheCommand("us-bollinger-middle-lower-cache")?.key).toBe("daily-bollinger:US:D:MIDDLE_TO_LOWER");
    expect(getDailyCacheCommand("kr-golden-cross-cache")?.key).toBe("daily-golden-cross:KR:D");
    expect(getDailyCacheCommand("us-golden-cross-cache")?.key).toBe("daily-golden-cross:US:D");
    expect(getDailyCacheCommand("unknown-command")).toBeNull();
  });

  it("keeps the response compact and reports omitted records", () => {
    const definition = getDailyCacheCommand("kr-bollinger-cache")!;
    const chunks = splitDailyCacheCommand({ ...definition, cacheKey: definition.key, payload: { updatedAt: "2026-08-20T00:00:00Z", scannedCount: 300, qualifiedCount: 300, qualified: Array.from({ length: 300 }, (_, i) => ({ market: "KRX", code: String(i).padStart(6, "0"), name: "종목", obvAboveSignal: true, adlAboveSignal: true })) } });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 1900)).toBe(true);
    expect(chunks.join("\n")).toContain("KRX 000299");
  });

  it("retains golden-cross policy metadata when the response spans chunks", () => {
    const definition = getDailyCacheCommand("us-golden-cross-cache")!;
    const chunks = splitDailyCacheCommand({ ...definition, cacheKey: definition.key, payload: { policy: { ema: "9/20" }, qualified: Array.from({ length: 300 }, (_, i) => ({ market: "NAS", code: String(i).padStart(4, "0") })) } });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 1900)).toBe(true);
    expect(chunks[1]).toContain("📊 **해외 일봉 골든크로스 캐시** (계속)");
    expect(chunks[1]).toContain("기준 EMA 9/20 · 직전/당일/최근 5봉 · OBV > Signal AND ADL > Signal");
  });

  it("keeps exactly 1900 characters in one chunk and splits at 1901 with Korean names", () => {
    const definition = getDailyCacheCommand("kr-bollinger-cache")!;
    const payload = (targetLength: number) => {
      const header = `📊 **${definition.title} 캐시**`;
      const meta = "캐시 갱신 x · scan 시작 y · 대상 1개 · 조건 충족 1개";
      const linePrefix = "KRX 000001 | ";
      const nameLength = targetLength - header.length - 1 - meta.length - 1 - linePrefix.length;
      return { updatedAt: "x", sourceCheckedAt: "y", scannedCount: 1, qualified: [{ market: "KRX", code: "000001", name: "한".repeat(nameLength) }] };
    };

    const exactChunks = splitDailyCacheCommand({ ...definition, cacheKey: definition.key, payload: payload(1900) });
    const overflowChunks = splitDailyCacheCommand({ ...definition, cacheKey: definition.key, payload: payload(1901) });

    expect(exactChunks).toHaveLength(1);
    expect(exactChunks[0]).toHaveLength(1900);
    expect(overflowChunks).toHaveLength(2);
    expect(overflowChunks.every((chunk) => chunk.length <= 1900)).toBe(true);
    expect(overflowChunks[1]).toContain("KRX 000001 | 한");
  });

  it("splits an oversized supplementary-character name without breaking code points", () => {
    const definition = getDailyCacheCommand("kr-bollinger-cache")!;
    const name = "🧪".repeat(1200);
    const chunks = splitDailyCacheCommand({
      ...definition,
      cacheKey: definition.key,
      payload: { scannedCount: 1, qualified: [{ market: "KRX", code: "000001", name }] },
    });
    const hasUnpairedSurrogate = (value: string) => Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return character.length === 1 && code >= 0xd800 && code <= 0xdfff;
    });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 1900)).toBe(true);
    expect(chunks.every((chunk) => !hasUnpairedSurrogate(chunk))).toBe(true);
    expect(chunks.join("").match(/🧪/gu)).toHaveLength(1200);
  });

  it("does not reapply the removed OBV/ADL filter to Bollinger cache rows", () => {
    const definition = getDailyCacheCommand("us-bollinger-cache")!;
    const chunks = splitDailyCacheCommand({ ...definition, cacheKey: definition.key, payload: { updatedAt: "2026-08-20T00:00:00Z", scannedCount: 2, qualifiedCount: 2, qualified: [
      { market: "NAS", code: "AAA", name: "첫 종목" },
      { market: "NYS", code: "BBB", name: "둘째 종목", obvAboveSignal: false, adlAboveSignal: false },
    ] } });
    const text = chunks.join("\n");
    expect(text).toContain("조건 충족 2개");
    expect(text).toContain("NAS AAA");
    expect(text).toContain("NYS BBB");
  });

  it("loads the selected cache key and preserves an empty-cache result", async () => {
    mocks.readKisCache.mockResolvedValueOnce(null);

    const result = await loadDailyCacheCommand("us-golden-cross-cache");

    expect(mocks.readKisCache).toHaveBeenCalledWith("daily-golden-cross:US:D");
    expect(result.cacheKey).toBe("daily-golden-cross:US:D");
    expect(result.payload).toBeNull();
    expect(splitDailyCacheCommand(result)[0]).toContain("캐시 없음");
  });

  it("excludes known non-common-stock rows from Bollinger output and count", () => {
    const definition = getDailyCacheCommand("kr-bollinger-cache")!;
    const chunks = splitDailyCacheCommand({ ...definition, cacheKey: definition.key, payload: { scannedCount: 5, qualified: [
      { market: "KRX", code: "000001" },
      { market: "KRX", code: "000002", instrumentType: "ETF" },
      { market: "KRX", code: "000003", instrumentType: "DERIVATIVE" },
      { market: "KRX", code: "000004", isWarrant: true },
      { market: "KRX", code: "000005", isDr: true },
    ] } });
    const text = chunks.join("\n");

    expect(text).toContain("조건 충족 1개");
    expect(text).toContain("KRX 000001");
    for (const code of ["000002", "000003", "000004", "000005"]) expect(text).not.toContain(code);
  });

  it("formats golden-cross policy metadata and empty qualified lists", () => {
    const definition = getDailyCacheCommand("us-golden-cross-cache")!;
    const chunks = splitDailyCacheCommand({ ...definition, cacheKey: definition.key, payload: { policy: { ema: "8/21", recentCrossLookback: 3, requiredSignals: ["OBV > Signal", "ADL > Signal"] }, qualified: [] } });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain("기준 EMA 8/21 · 직전/당일/최근 3봉 · OBV > Signal AND ADL > Signal");
    expect(chunks[0]).toContain("조건 충족 종목이 없습니다.");
  });

  it("covers each defensive product-type identifier in Bollinger rows", () => {
    const definition = getDailyCacheCommand("kr-bollinger-cache")!;
    const chunks = splitDailyCacheCommand({ ...definition, cacheKey: definition.key, payload: { scannedCount: 9, qualified: [
      { market: "KRX", code: "000001" },
      { market: "KRX", code: "000002", instrumentType: "ETF" },
      { market: "KRX", code: "000003", instrumentType: "DERIVATIVE" },
      { market: "KRX", code: "000004", instrumentType: "DR" },
      { market: "KRX", code: "000005", isEtf: true },
      { market: "KRX", code: "000006", isWarrant: true },
      { market: "KRX", code: "000007", isDerivative: true },
      { market: "KRX", code: "000008", isDr: true },
      { market: "KRX", code: "000009", instrumentType: "COMMON_STOCK" },
    ] } });
    const text = chunks.join("\n");

    expect(text).toContain("조건 충족 2개");
    expect(text).toContain("KRX 000001");
    expect(text).toContain("KRX 000009");
    for (const code of ["000002", "000003", "000004", "000005", "000006", "000007", "000008"]) expect(text).not.toContain(code);
  });

  it("uses metadata, identity, and golden-cross policy fallbacks", () => {
    const definition = getDailyCacheCommand("kr-golden-cross-cache")!;
    const chunks = splitDailyCacheCommand({ ...definition, cacheKey: definition.key, payload: { qualified: [
      { ticker: "FALLBACK", name: "" },
      {},
    ] } });
    const text = chunks.join("\n");

    expect(text).toContain("캐시 갱신 - · scan 시작 - · 대상 0개 · 조건 충족 2개");
    expect(text).toContain("기준 EMA 9/20 · 직전/당일/최근 5봉 · OBV > Signal AND ADL > Signal");
    expect(text).toContain("- FALLBACK");
    expect(text).toContain("- -");
  });

  it("treats a malformed qualified value as an empty list", () => {
    const definition = getDailyCacheCommand("us-bollinger-cache")!;
    const chunks = splitDailyCacheCommand({ ...definition, cacheKey: definition.key, payload: { qualified: "not-an-array" as unknown as [] } });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain("조건 충족 0개");
    expect(chunks[0]).toContain("조건 충족 종목이 없습니다.");
  });
});
