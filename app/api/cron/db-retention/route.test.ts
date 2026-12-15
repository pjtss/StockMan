import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authorized: vi.fn(), query: vi.fn() }));
vi.mock("@/lib/cron-auth", () => ({ isCronRequestAuthorized: mocks.authorized }));
vi.mock("@/lib/db", () => ({ getPool: () => ({
  connect: async () => ({
    query: async (sql: string) => {
      if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK" || sql.startsWith("SET LOCAL")) return { rows: [], rowCount: 0 };
      return mocks.query(sql);
    },
    release: () => undefined,
  }),
}) }));
import { POST } from "./route";

describe("database retention", () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorized.mockReturnValue(true);
    mocks.query.mockResolvedValue({ rows: [], rowCount: 0 });
  });

  it("rejects unauthorized requests before opening the database", async () => {
    mocks.authorized.mockReturnValue(false);
    const response = await POST(new Request("http://localhost"));
    expect(response.status).toBe(401);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("applies 30-day policies and preserves ticker state before deleting RSS analyses", async () => {
    const response = await POST(new Request("http://localhost"));
    expect(response.status).toBe(200);
    const queries = mocks.query.mock.calls.map(([query]) => String(query));
    for (const table of ["intraday_turnover_observations", "market_rss_llm_analyses", "dart_automation_events",
      "user_sessions", "stockman_event_history", "stockman_event_analyses", "stockman_event_metrics"]) {
      const query = queries.find((sql) => sql.includes(`DELETE FROM ${table}`));
      expect(query, table).toBeDefined();
      expect(query).toContain("INTERVAL '30 days'");
      expect(query).toContain("SKIP LOCKED");
      expect(query).toContain("LIMIT 5000");
    }
    expect(queries.find((sql) => sql.includes("DELETE FROM market_rss_llm_analyses"))).toContain("INSERT INTO market_rss_seen_tickers");
    expect(queries.some((sql) => sql.includes("DELETE FROM kr_instrument_universe_candles"))).toBe(false);
    expect(queries.some((sql) => sql.includes("scanner_schedule_history"))).toBe(false);
  });

  it("limits each table to three batches and reports failures", async () => {
    let calls = 0;
    mocks.query.mockImplementation(async (sql: string) => {
      if (sql.includes("DELETE FROM intraday_turnover_observations")) { calls++; return { rows: [], rowCount: 5000 }; }
      if (sql.includes("DELETE FROM user_sessions")) throw Object.assign(new Error("failed"), { code: "TEST" });
      return { rows: [], rowCount: 0 };
    });
    const response = await POST(new Request("http://localhost"));
    const body = await response.json();
    expect(calls).toBe(3);
    expect(body.deferred.intraday_turnover_observations).toBe(true);
    expect(body.failed.user_sessions).toBe("TEST");
    expect(response.status).toBe(503);
  });

  it("defers remaining tables when the run budget is exhausted", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValueOnce(now).mockReturnValue(now + 35_000);
    const response = await POST(new Request("http://localhost"));
    const body = await response.json();
    expect(mocks.query).not.toHaveBeenCalled();
    expect(Object.keys(body.deferred).length).toBeGreaterThan(0);
    expect(response.status).toBe(200);
  });
});
