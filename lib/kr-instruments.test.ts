import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>> }));
vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: () => ({ orderBy: async () => state.rows }),
      }),
    }),
  }),
}));
vi.mock("@/lib/daily-activity-status", () => ({ syncDailyActivityStatus: vi.fn().mockResolvedValue(undefined) }));

import { loadStoredKrInstrumentScopes } from "./kr-instruments";

describe("stored Korean instrument scopes", () => {
  it("excludes classified ETPs, warrants, and preferred shares from common-stock scopes", async () => {
    state.rows = [
      { market: "KOSPI", code: "005930", name: "삼성전자", instrumentType: "COMMON_STOCK", isEtp: false, isWarrant: false, isPreferred: false, isSuspended: false },
      { market: "KOSPI", code: "005935", name: "삼성전자우", instrumentType: "COMMON_STOCK", isEtp: false, isWarrant: false, isPreferred: true, isSuspended: false },
      { market: "KOSPI", code: "123450", name: "테스트 ETP", instrumentType: "COMMON_STOCK", isEtp: true, isWarrant: false, isPreferred: false, isSuspended: false },
      { market: "KOSPI", code: "123456", name: "테스트 권리", instrumentType: "COMMON_STOCK", isEtp: false, isWarrant: true, isPreferred: false, isSuspended: false },
      { market: "KOSPI", code: "009999", name: "관리종목 예시", instrumentType: "COMMON_STOCK", managedIssueCode: "Y", isEtp: false, isWarrant: false, isPreferred: false, isSuspended: false },
    ];

    const result = await loadStoredKrInstrumentScopes();

    expect(result.scopes).toEqual([{ market: "KOSPI", code: "005930", name: "삼성전자" }]);
    expect(result.universe).toMatchObject({
      count: 1,
      excludedInDb: 4,
      excludedByReason: { product: 3, suspended: 1 },
      criteria: { excludedProducts: "isEtp/isWarrant/isPreferred", managedIssueIncluded: false },
    });
  });
});
