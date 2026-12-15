import { describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { usCommonStockUniverse } from "./schema";
import { SEC_SMALLCAP_MAX_USD, loadSecSmallcapTickerTargets } from "./sec-smallcap-universe";
const state = vi.hoisted(() => ({
  condition: null as unknown,
  rows: [] as Array<{ ticker: string; marketCap: number }>,
  master: vi.fn(),
}));

vi.mock("./sec-company-ticker", () => ({ loadSecCompanyTickerMaster: state.master }));

vi.mock("./db", () => ({ getDb: () => ({
  select: () => ({
    from: () => ({
      innerJoin: () => ({ where: async (condition: unknown) => { state.condition = condition; return state.rows; } }),
    }),
  }),
}) }));

describe("SEC small-cap universe policy", () => {
  it("indexes the official master once and preserves matching exchange rows in order", async () => {
    state.rows = [{ ticker: " abc ", marketCap: 10 }, { ticker: "XYZ", marketCap: 0 }, { ticker: "DEF", marketCap: 20 }];
    state.master.mockResolvedValue([
      { ticker: "DEF", cik: "2", exchange: "NYSE", name: "D" },
      { ticker: "ABC", cik: "1", exchange: "Nasdaq", name: "A" },
      { ticker: "ABC", cik: "1", exchange: "AMEX", name: "A" },
      { ticker: "ABC", cik: "1", exchange: "OTC", name: "A" },
      { ticker: "XYZ", cik: "3", exchange: "NYSE", name: "X" },
    ]);
    try {
      const targets = await loadSecSmallcapTickerTargets();
      expect(targets.map(row => [row.requestedTicker, row.exchange])).toEqual([[" ABC ", "Nasdaq"], [" ABC ", "AMEX"], ["DEF", "NYSE"]]);
      expect(state.master).toHaveBeenCalledTimes(1);
    } finally { state.rows = []; state.master.mockReset(); }
  });
  it("uses the 100 million USD inclusive ceiling", () => {
    expect(SEC_SMALLCAP_MAX_USD).toBe(100_000_000);
  });

  it("queries only officially eligible common stock rows", async () => {
    await loadSecSmallcapTickerTargets();
    expect(state.condition).toBeDefined();
    const tables: string[] = [];
    const seen = new WeakSet<object>();
    const visit = (value: any) => {
      if (!value || typeof value !== "object") return;
      if (seen.has(value)) return;
      seen.add(value);
      try { tables.push(getTableName(value)); } catch { /* non-table SQL node */ }
      for (const child of Object.values(value)) {
        if (Array.isArray(child)) child.forEach(visit);
        else if (child && typeof child === "object") visit(child);
      }
    };
    visit(state.condition);
    expect(tables).toContain("us_common_stock_universe");
    const serializedParts: string[] = [];
    const collect = (value: any, visited = new WeakSet<object>()) => {
      if (!value || typeof value !== "object" || visited.has(value)) return;
      visited.add(value);
      if (typeof value.name === "string") serializedParts.push(value.name);
      if (typeof value.value === "string") serializedParts.push(value.value);
      for (const child of Object.values(value)) {
        if (Array.isArray(child)) child.forEach((item) => collect(item, visited));
        else if (child && typeof child === "object") collect(child, visited);
      }
    };
    collect(state.condition);
    const serialized = serializedParts.join(" ");
    expect(serialized).toContain("instrument_type");
    expect(serialized).toContain("is_etf");
    expect(serialized).toContain("is_dr");
  });
});
