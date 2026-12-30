import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("./db", () => ({ getPool: () => ({ query: state.query }) }));

import { getStockmanEvent, getStockmanEventHistory, listStockmanEvents } from "./stockman-events";

beforeEach(() => state.query.mockReset());

describe("public Stockman event active-US eligibility", () => {
  it("applies active common-stock eligibility to event lists and counts", async () => {
    state.query.mockResolvedValueOnce({ rows: [{ total: "0" }] }).mockResolvedValueOnce({ rows: [] });

    await listStockmanEvents();

    expect(state.query).toHaveBeenCalledTimes(2);
    for (const [query] of state.query.mock.calls) {
      expect(query).toContain("active_u.daily_active = true");
      expect(query).toContain("UPPER(active_u.code) = UPPER(e.ticker)");
    }
  });

  it("does not return inactive-US event details", async () => {
    state.query.mockResolvedValueOnce({ rows: [] });

    await expect(getStockmanEvent(12)).resolves.toBeNull();

    expect(state.query.mock.calls[0][0]).toContain("active_u.daily_active = true");
  });

  it("does not return inactive-US event history and strips historical ticker fields", async () => {
    state.query.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    await getStockmanEventHistory(12);

    const [query] = state.query.mock.calls[0];
    expect(query).toContain("active_u.daily_active = true");
    expect(query).toContain("h.before_state - 'ticker'");
    expect(query).toContain("h.after_state - 'ticker'");
  });
});
