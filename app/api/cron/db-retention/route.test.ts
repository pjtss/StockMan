import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authorized: vi.fn(), query: vi.fn(), lock: vi.fn(), unlock: vi.fn(), release: vi.fn(), report: vi.fn() }));
vi.mock("@/lib/data-management-discord", () => ({ reportDataManagementFailure: mocks.report }));
vi.mock("@/lib/cron-auth", () => ({ isCronRequestAuthorized: mocks.authorized }));
vi.mock("@/lib/db", () => ({ getPool: () => ({
  connect: async () => ({
    query: async (sql: string) => {
      if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK" || sql.startsWith("SET LOCAL")) return { rows: [], rowCount: 0 };
      if (sql.includes("pg_try_advisory_lock")) return mocks.lock();
      if (sql.includes("pg_advisory_unlock")) return mocks.unlock();
      return mocks.query(sql);
    },
    release: mocks.release,
  }),
}) }));
import { POST } from "./route";

describe("database retention", () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.report.mockResolvedValue({ sent: true });
    mocks.authorized.mockReturnValue(true);
    mocks.query.mockResolvedValue({ rows: [], rowCount: 0 });
    mocks.lock.mockResolvedValue({ rows: [{ locked: true }] });
    mocks.unlock.mockResolvedValue({ rows: [{ unlocked: true }] });
  });

  it("rejects unauthorized requests before opening the database", async () => {
    mocks.authorized.mockReturnValue(false);
    const response = await POST(new Request("http://localhost"));
    expect(response.status).toBe(401);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("skips overlapping runs without issuing deletes", async () => {
    mocks.lock.mockResolvedValue({ rows: [{ locked: false }] });
    const response = await POST(new Request("http://localhost"));
    expect(await response.json()).toMatchObject({ ok: true, skipped: true, reason: "RETENTION_ALREADY_RUNNING" });
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.unlock).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledWith(undefined);
  });

  it("discards a connection when unlocking fails", async () => {
    mocks.unlock.mockRejectedValue(new Error("connection lost"));
    await POST(new Request("http://localhost"));
    expect(mocks.release).toHaveBeenCalledWith(expect.any(Error));
  });

  it("discards a connection when acquiring the lock fails", async () => {
    mocks.lock.mockRejectedValue(new Error("connection lost"));
    const response = await POST(new Request("http://localhost"));
    expect(response.status).toBe(503);
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledWith(expect.objectContaining({ failures: { cleanup: "DB_RETENTION_FAILED" } }));
    expect(mocks.release).toHaveBeenCalledWith(expect.any(Error));
  });

  it("applies 30-day policies and preserves ticker state before deleting RSS analyses", async () => {
    const response = await POST(new Request("http://localhost"));
    expect(response.status).toBe(200);
    expect(mocks.report).not.toHaveBeenCalled();
    const queries = mocks.query.mock.calls.map(([query]) => String(query));
    for (const table of ["intraday_turnover_observations", "market_rss_llm_analyses", "dart_automation_events",
      "user_sessions", "stockman_event_history", "stockman_event_analyses", "stockman_event_metrics"]) {
      const query = queries.find((sql) => sql.includes(`DELETE FROM ${table}`));
      expect(query, table).toBeDefined();
      expect(query).toContain("INTERVAL '30 days'");
      expect(query).toContain("SKIP LOCKED");
      expect(query).toMatch(/LIMIT (5000|250)/);
    }
    expect(queries.find((sql) => sql.includes("DELETE FROM market_rss_llm_analyses"))).toContain("INSERT INTO market_rss_seen_tickers");
    expect(queries.some((sql) => sql.includes("DELETE FROM kr_instrument_universe_candles"))).toBe(false);
    expect(queries.some((sql) => sql.includes("scanner_schedule_history"))).toBe(false);
    for (const retired of ["us_trade_intensity_ticks", "us_intraday_vwap_snapshots", "request_logs", "us_free_float_refresh_history"]) {
      expect(queries.some((sql) => sql.includes(retired))).toBe(false);
    }
    expect(queries.find((sql) => sql.includes("DELETE FROM intraday_detection_ticks")))
      .toContain("transition.tick_id = intraday_detection_ticks.tick_id");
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
    expect(mocks.report).toHaveBeenCalledWith(expect.objectContaining({
      operation: "db-retention", failures: { user_sessions: "TEST" },
    }));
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

  it("retries timed-out deletes with a smaller batch", async () => {
    const limits: number[] = [];
    mocks.query.mockImplementation(async (sql: string) => {
      if (sql.includes("DELETE FROM stockman_event_history")) {
        limits.push(Number(sql.match(/LIMIT (\d+)/)?.[1]));
        if (limits.length === 1) throw Object.assign(new Error("timeout"), { code: "57014" });
      }
      return { rows: [], rowCount: 0 };
    });
    const response = await POST(new Request("http://localhost"));
    expect(response.status).toBe(200);
    expect(limits).toEqual([250, 25]);
  });
});
