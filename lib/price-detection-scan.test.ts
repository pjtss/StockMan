import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rules: vi.fn(), quote: vi.fn(), query: vi.fn(), transaction: vi.fn(), delivery: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ getPool: () => ({
  query: mocks.query,
  connect: async () => ({ query: mocks.transaction, release: () => undefined }),
}) }));
vi.mock("@/lib/price-detection-rules", () => ({ getPriceRules: mocks.rules }));
vi.mock("@/lib/kis-kr-price-detail", () => ({ fetchKrPriceDetail: mocks.quote }));
vi.mock("@/lib/kis-us-price-detail", () => ({
  fetchKisUsPriceDetail: vi.fn(), getKisUsPriceDetailOutput: vi.fn(), getKisUsPriceDetailPrice: vi.fn(),
}));
vi.mock("@/lib/discord-delivery-retry", () => ({ retryDiscordDeliveries: mocks.delivery }));

import { runPriceDetectionScan } from "./price-detection-scan";

const now = new Date("2026-12-15T01:00:00Z");
const rules = Array.from({ length: 7 }, (_, i) => ({
  id: String(i + 1), market: "KR", exchange: "KOSPI", code: String(Math.max(1, i)).padStart(6, "0"),
  name: "Test", ruleType: "PRICE_ABOVE", threshold: 100, enabled: true,
  createdAt: now.toISOString(), updatedAt: now.toISOString(),
}));

describe("price detection scan", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.rules.mockResolvedValue(rules);
    mocks.query.mockResolvedValue({ rows: rules.map(({ id }) => ({ id })) });
    mocks.transaction.mockResolvedValue({ rows: [], rowCount: 1 });
    mocks.delivery.mockResolvedValue({ failed: 0, permanentFailed: 0, persistenceFailed: 0 });
  });

  it("shares quotes for the same instrument and bounds concurrent groups", async () => {
    let active = 0;
    let peak = 0;
    mocks.quote.mockImplementation(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active--;
      return { ok: true, price: 120, changeRate: null, productName: "Test" };
    });
    const result = await runPriceDetectionScan(now);
    expect(result).toMatchObject({ ok: true, checked: 6, matched: 7, quoteFailures: 0 });
    expect(mocks.quote).toHaveBeenCalledTimes(6);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(4);
  });

  it("reports unavailable quotes without evaluating their rules", async () => {
    mocks.quote.mockImplementation(async (code: string) => code === "000001" ? null :
      { ok: true, price: 120, changeRate: null, productName: "Test" });
    expect(await runPriceDetectionScan(now)).toMatchObject({ ok: false, checked: 5, matched: 5, quoteFailures: 1 });
  });

  it("does not request quotes outside the regular session", async () => {
    expect(await runPriceDetectionScan(new Date("2026-12-15T10:00:00Z")))
      .toMatchObject({ skipped: true, reason: "outside_regular_session" });
    expect(mocks.quote).not.toHaveBeenCalled();
  });
});
