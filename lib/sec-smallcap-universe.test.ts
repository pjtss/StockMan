import { describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { usCommonStockUniverse } from "./schema";
import { SEC_SMALLCAP_MAX_USD, loadSecSmallcapTickerTargets } from "./sec-smallcap-universe";
const state = vi.hoisted(() => ({ condition: null as unknown }));

vi.mock("./db", () => ({ getDb: () => ({
  select: () => ({
    from: () => ({
      innerJoin: () => ({ where: async (condition: unknown) => { state.condition = condition; return []; } }),
    }),
  }),
}) }));

describe("SEC small-cap universe policy", () => {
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
