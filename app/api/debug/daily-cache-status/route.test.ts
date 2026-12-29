import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  automationRuns: [] as Array<Record<string, unknown>>,
  connect: vi.fn(),
  readServerJournal: vi.fn(),
  getRecentPublicDailyExportTimings: vi.fn(),
  cronAuthorized: vi.fn(() => true),
}));

vi.mock("@/lib/db", () => ({ getPool: () => ({ query: mocks.query, connect: mocks.connect }) }));
vi.mock("@/lib/feature-module-settings", () => ({ loadFeatureModuleSettings: vi.fn(async () => ({ enabled: true, startTime: "00:00", endTime: "23:59", activeDays: [1, 2, 3, 4, 5], intervalSeconds: 3600 })) }));
vi.mock("@/lib/us-daily-global-gate", () => ({ isDailyCandleAutomationEnabled: vi.fn(async () => true) }));
vi.mock("@/lib/schedule-time", () => ({ isWithinSchedule: () => true }));
vi.mock("@/lib/discord-config", () => ({ loadFeatureDiscordDebugWebhook: vi.fn(async () => null) }));
vi.mock("@/lib/kis-kr-daily-price", () => ({ fetchKrDailyPrice: vi.fn() }));
vi.mock("@/lib/kis-us-daily-price", () => ({ fetchUsDailyPrice: vi.fn() }));
vi.mock("@/lib/server-journal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server-journal")>();
  return { ...actual, readServerJournal: mocks.readServerJournal };
});
vi.mock("@/lib/public-daily-export-timing", () => ({ getRecentPublicDailyExportTimings: mocks.getRecentPublicDailyExportTimings }));
vi.mock("@/lib/cron-auth", () => ({ isCronRequestAuthorized: mocks.cronAuthorized }));

import { GET } from "./route";

describe("GET /api/debug/daily-cache-status server journal option", () => {
  beforeEach(() => {
    mocks.query.mockReset();
    mocks.automationRuns = [];
    mocks.connect.mockReset();
    mocks.readServerJournal.mockReset();
    mocks.getRecentPublicDailyExportTimings.mockReset();
    mocks.cronAuthorized.mockReset();
    mocks.cronAuthorized.mockReturnValue(true);
    mocks.readServerJournal.mockResolvedValue({ source: "systemd-journal", units: [] });
    mocks.getRecentPublicDailyExportTimings.mockReturnValue([]);
    mocks.query.mockImplementation(async (sql: string) => {
      if (sql.includes("WITH eligible AS")) return { rows: [{ market: "KOSPI", eligible_count: 2, cached_count: 2, latest_date_count: 2, behind_latest_count: 0, latest_market_date: "20261126", latest_fetched_at: "2026-11-26T06:00:00Z", oldest_current_latest_fetched_at: "2026-11-26T05:00:00Z" }] };
      if (sql.includes("instrument_candle_cache_retries")) return { rows: [] };
      if (sql.includes("instrument_candle_cache_failures")) return { rows: [] };
      if (sql.includes("FROM automation_runs")) return { rows: mocks.automationRuns };
      if (sql.includes("FROM pg_locks")) return { rows: [] };
      if (sql.includes("GROUP BY market, candle_date")) return { rows: [] };
      return { rows: [] };
    });
  });

  it("returns aggregate daily activity parity without ticker details", async () => {
    mocks.query.mockImplementation(async (sql: string) => {
      if (sql.includes("WITH eligible_universe AS")) return { rows: [{
        market: "NAS", latest_market_date: "20261223", eligible_count: 100, current_active_count: 98,
        mismatch_count: 0, active_without_recent_positive_volume: 0, inactive_with_recent_positive_volume: 0,
      }] };
      return { rows: [] };
    });

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&activityParityOnly=true"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({
      ok: true, market: "US", auditOnly: true,
      markets: [{ market: "NAS", latestMarketDate: "20261223", eligibleCount: 100, currentActiveCount: 98, mismatchCount: 0,
        activeWithoutRecentPositiveVolume: 0, inactiveWithRecentPositiveVolume: 0 }],
    });
    expect(JSON.stringify(body)).not.toMatch(/SECRET_TICKER|code|name|raw_payload/i);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("c.volume > 0");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("INTERVAL '7 days'");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("EXISTS (");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("FROM us_instrument_universe_candles c");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("c.timeframe='D'");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("COALESCE(u.english_name, '') !~*");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("FROM us_latest_daily_candles s");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("c.candle_date >= to_char(to_date(ml.latest_date");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("c.market = u.market AND c.code = u.code");
  });

  it("keeps KR activity parity on the latest daily summary table", async () => {
    mocks.query.mockResolvedValueOnce({ rows: [] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=KR&activityParityOnly=true"));
    const sql = String(mocks.query.mock.calls[0]?.[0] ?? "");
    expect(response.status).toBe(200);
    expect(sql).toContain("FROM kr_latest_daily_candles c");
    expect(sql).not.toContain("c.timeframe='D'");
  });

  it("measures US daily cache coverage against all eligible official common stocks", async () => {
    mocks.query.mockImplementation(async (sql: string) => {
      if (sql.includes("WITH eligible AS")) return { rows: [{ market: "NAS", eligible_count: 5, daily_active_count: 3, cached_count: 3, latest_date_count: 2, behind_latest_count: 3, latest_market_date: "20261224" }] };
      return { rows: [] };
    });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US"));
    const body = await response.json();
    const coverageSql = String(mocks.query.mock.calls.find(([query]) => String(query).includes("WITH eligible AS"))?.[0] ?? "");
    expect(response.status).toBe(200);
    expect(body.coverage).toContainEqual(expect.objectContaining({ market: "NAS", eligibleCount: 5, dailyActiveCount: 3, dailyInactiveCount: 2 }));
    expect(coverageSql).not.toContain("u.daily_active = true");
    expect(coverageSql).toContain(String.raw`\y`);
    expect(coverageSql).not.toContain(String.raw`\b`);
  });

  it("requires cron authorization before returning daily activity parity", async () => {
    mocks.cronAuthorized.mockReturnValue(false);
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&activityParityOnly=true"));
    expect(response.status).toBe(401);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("explains the exact US activity parity query without executing or exposing ticker data", async () => {
    mocks.query.mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ Plan: {
      "Node Type": "Aggregate", "Plan Rows": 3, "Total Cost": 1234, Output: ["SECRET_TICKER"], Plans: [
        { "Node Type": "Index Scan", "Relation Name": "us_instrument_universe_candles", "Index Name": "us_candles_positive_volume_lookup_idx", "Plan Rows": 21, "Total Cost": 88, "Index Cond": ["SECRET_TICKER"], Output: ["SECRET_TICKER"] },
      ],
    } }] }] });

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&activityParityPlanOnly=true"));
    const body = await response.json();
    const sql = String(mocks.query.mock.calls[0]?.[0] ?? "");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({ ok: true, market: "US", executed: false, explainAnalyze: false, nodes: [
      { nodeType: "Aggregate", estimatedRows: 3, totalCost: 1234 },
      { nodeType: "Index Scan", relation: "us_instrument_universe_candles", index: "us_candles_positive_volume_lookup_idx", estimatedRows: 21 },
    ] });
    expect(JSON.stringify(body)).not.toMatch(/SECRET_TICKER|Index Cond|Output|Query Text/i);
    expect(sql).toContain("EXPLAIN (FORMAT JSON)");
    expect(sql).toContain("c.timeframe='D'");
    expect(sql).toContain("c.candle_date >= to_char(to_date(ml.latest_date");
    expect(sql).not.toMatch(/ANALYZE|INSERT|UPDATE|DELETE/i);
  });

  it("rejects non-US activity parity plans without querying", async () => {
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=KR&activityParityPlanOnly=true"));
    expect(response.status).toBe(400);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("returns a compact non-executing plan for the exact US underfilled worker query", async () => {
    mocks.query.mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ Plan: {
      "Node Type": "Seq Scan", "Relation Name": "us_common_stock_universe", "Startup Cost": 0.1,
      "Total Cost": 420, "Plan Rows": 4820, "Plan Width": 16, Output: ["SECRET_TICKER"], Plans: [
        { "Node Type": "Index Scan", "Relation Name": "us_instrument_universe_candles", "Index Name": "daily_lookup_idx", "Total Cost": 88, "Plan Rows": 35, "Plan Width": 24 },
      ],
    } }] }] });

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&underfilledPlanOnly=true"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({ ok: true, market: "US", executed: false, explainAnalyze: false, root: { NodeType: "Seq Scan", PlanRows: 4820 } });
    expect(body.nodes).toHaveLength(2);
    expect(JSON.stringify(body)).not.toMatch(/SECRET_TICKER|Output|Index Cond|Query Text/);
    expect(mocks.query).toHaveBeenCalledTimes(1);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("EXPLAIN (FORMAT JSON)");
    expect(mocks.query.mock.calls[0]?.[0]).not.toContain("ANALYZE");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("LIMIT 1 OFFSET 34");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("COALESCE(c.raw_payload, '') = ''");
  });

  it("rejects underfilled plans outside US without querying", async () => {
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=KR&underfilledPlanOnly=true"));
    expect(response.status).toBe(400);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("compares fixed underfilled predicate selectivity with non-executing plans", async () => {
    for (const estimatedRows of [1_270_000, 920_000, 500_000, 1_260_000, 1_250_000, 1_240_000, 29_420]) {
      mocks.query.mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ Plan: { "Node Type": "Index Only Scan", "Relation Name": "us_instrument_universe_candles", "Plan Rows": estimatedRows, "Startup Cost": 0.1, "Total Cost": 100, Output: ["PRIVATE_TICKER"] } }] }] });
    }

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&underfilledPredicatePlanOnly=true"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, market: "US", executed: false, explainAnalyze: false, estimates: [
      { stage: "timeframe_only", estimatedRows: 1_270_000 },
      { stage: "date_format", estimatedRows: 920_000 },
      { stage: "basic_numeric", estimatedRows: 500_000 },
      { stage: "calendar_valid", estimatedRows: 1_260_000 },
      { stage: "finite_numeric", estimatedRows: 1_250_000 },
      { stage: "ohlc_consistency", estimatedRows: 1_240_000 },
      { stage: "full_valid", estimatedRows: 29_420 },
    ] });
    expect(JSON.stringify(body)).not.toMatch(/PRIVATE_TICKER|Output|Index Cond|Query Text/);
    expect(mocks.query).toHaveBeenCalledTimes(7);
    for (const [sql] of mocks.query.mock.calls) {
      expect(sql).toContain("EXPLAIN (FORMAT JSON)");
      expect(sql).not.toMatch(/ANALYZE|INSERT|UPDATE|DELETE/i);
    }
  });

  it("profiles a deterministic 25-stock underfilled sample in a read-only timed transaction", async () => {
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ "Planning Time": 2, "Execution Time": 31, Plan: { "Node Type": "CTE Scan", "Actual Rows": 2, "Actual Loops": 1, "Shared Hit Blocks": 70, "Plans": [{ "Node Type": "Index Only Scan", "Relation Name": "us_instrument_universe_candles", "Index Name": "us_daily_weekly_derivation_idx", "Plan Rows": 35, "Actual Rows": 35, "Actual Loops": 25, "Shared Hit Blocks": 60, "Shared Read Blocks": 3, "Rows Removed by Filter": 11, Output: ["PRIVATE_TICKER"] }] } }] }] })
      .mockResolvedValueOnce({ rows: [] });
    const release = vi.fn();
    mocks.connect.mockResolvedValueOnce({ query: clientQuery, release });

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&underfilledSampleAnalyzeOnly=true"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, market: "US", executed: true, sampleSize: 25, samplePart: "combined", statementTimeoutMs: 15000, executionTimeMs: 31 });
    expect(body.nodes).toContainEqual(expect.objectContaining({ RelationName: "us_instrument_universe_candles", IndexName: "us_daily_weekly_derivation_idx", estimatedRows: 35, actualRows: 35, actualLoops: 25, rowsRemovedByFilter: 11, sharedReadBlocks: 3 }));
    expect(JSON.stringify(body)).not.toMatch(/PRIVATE_TICKER|Output|Index Cond|Query Text|SELECT/i);
    expect(clientQuery.mock.calls[0]?.[0]).toBe("BEGIN READ ONLY");
    expect(clientQuery.mock.calls[1]?.[0]).toContain("SET LOCAL statement_timeout = '15000ms'");
    expect(clientQuery.mock.calls[2]?.[0]).toContain("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)");
    expect(clientQuery.mock.calls[2]?.[0]).toContain("LIMIT 25");
    expect(clientQuery.mock.calls[2]?.[0]).toContain("LIMIT 1 OFFSET 34");
    expect(clientQuery.mock.calls[2]?.[0]).not.toMatch(/INSERT|UPDATE|DELETE/i);
    expect(clientQuery.mock.calls[3]?.[0]).toBe("COMMIT");
    expect(release).toHaveBeenCalledOnce();
  });

  it("profiles the grouped alternative only for the deterministic sample inside the read-only timed transaction", async () => {
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ "Execution Time": 8, Plan: { "Node Type": "Aggregate", "Actual Rows": 0, "Actual Loops": 1, Plans: [{ "Node Type": "Index Scan", "Relation Name": "us_instrument_universe_candles", "Actual Rows": 200, "Actual Loops": 25 }] } }] }] })
      .mockResolvedValueOnce({ rows: [] });
    const release = vi.fn();
    mocks.connect.mockResolvedValueOnce({ query: clientQuery, release });

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&underfilledSampleAnalyzeOnly=true&underfilledSampleCandidate=grouped"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, market: "US", executed: true, sampleSize: 25, samplePart: "combined", sampleCandidate: "grouped", statementTimeoutMs: 15000, executionTimeMs: 8 });
    expect(clientQuery.mock.calls[0]?.[0]).toBe("BEGIN READ ONLY");
    expect(clientQuery.mock.calls[1]?.[0]).toContain("SET LOCAL statement_timeout = '15000ms'");
    expect(clientQuery.mock.calls[2]?.[0]).toContain("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)");
    expect(clientQuery.mock.calls[2]?.[0]).toContain("WITH sample_universe AS MATERIALIZED");
    expect(clientQuery.mock.calls[2]?.[0]).toContain("daily_history AS MATERIALIZED");
    expect(clientQuery.mock.calls[2]?.[0]).toContain("us_daily_payload_backfill_state");
    expect(clientQuery.mock.calls[2]?.[0]).toContain("LIMIT 25");
    expect(clientQuery.mock.calls[2]?.[0]).not.toMatch(/INSERT|UPDATE|DELETE/i);
    expect(clientQuery.mock.calls[3]?.[0]).toBe("COMMIT");
    expect(release).toHaveBeenCalledOnce();
    expect(JSON.stringify(body)).not.toMatch(/PRIVATE_TICKER|Output|Index Cond|Query Text|SELECT/i);
  });

  it("explains the grouped candidate without executing it", async () => {
    mocks.query.mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ Plan: { "Node Type": "Hash Join", "Total Cost": 900, "Plan Rows": 100 } }] }] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&underfilledPlanOnly=true&underfilledPlanCandidate=grouped"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.candidate).toBe("grouped");
    expect(body.executed).toBe(false);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("WITH daily_history AS");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("COUNT(*)::int AS valid_count");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("EXPLAIN (FORMAT JSON)");
    expect(mocks.query.mock.calls[0]?.[0]).not.toContain("ANALYZE");
  });

  it("rejects unauthenticated diagnostics before reading the database or journal", async () => {
    mocks.cronAuthorized.mockReturnValue(false);

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=KR"));

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ ok: false, error: "UNAUTHORIZED" });
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.readServerJournal).not.toHaveBeenCalled();
  });

  it("returns bounded exporter timings through an authenticated database-free path", async () => {
    const samples = [{ requestId: "request-1", market: "US", totalElapsedMs: 45_000 }];
    mocks.getRecentPublicDailyExportTimings.mockReturnValue(samples);
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportTimingsOnly=true"));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ ok: true, market: "US", exportTimings: samples });
    expect(mocks.getRecentPublicDailyExportTimings).toHaveBeenCalledWith("US");
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.readServerJournal).not.toHaveBeenCalled();
  });

  it("returns aggregated active exporter waits without exposing SQL", async () => {
    mocks.query.mockResolvedValueOnce({ rows: [{ visible_session_count: 8, visible_active_session_count: 6, query_hidden_session_count: 2, active_exporter_queries: [{ wait_event_type: "IO", wait_event: "DataFileRead", active_count: 6, oldest_active_seconds: 42, average_active_seconds: 35 }] }] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportActivityOnly=true"));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      activityVisibility: { visibleSessionCount: 8, visibleActiveSessionCount: 6, queryHiddenSessionCount: 2 },
      activeExporterQueries: [{ waitEventType: "IO", waitEvent: "DataFileRead", activeCount: 6, oldestActiveSeconds: 42, averageActiveSeconds: 35 }],
    });
    expect(mocks.query.mock.calls[0]?.[0]).toContain("pg_stat_activity");
    expect(mocks.query.mock.calls[0]?.[0]).not.toMatch(/SELECT\s+query/i);
    expect(mocks.query.mock.calls[0]?.[1]).toEqual(["%public-daily-export-market: us%"]);
    expect(mocks.readServerJournal).not.toHaveBeenCalled();
  });

  it("analyzes the exact eligible exporter universe query without returning ticker data", async () => {
    mocks.query.mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ Plan: { "Node Type": "Index Scan", "Index Name": "us_common_stock_universe_active_common_idx", "Actual Rows": 5011, "Shared Read Blocks": 2 } }] }] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportUniverseAnalyzeOnly=true"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({ ok: true, market: "US", executed: true });
    expect(JSON.stringify(body)).not.toMatch(/ticker|Private Name|TEST/);
    expect(mocks.query).toHaveBeenCalledTimes(1);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("FROM us_common_stock_universe u");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("is_inverse=false");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("DEPOSITARY");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("ORDER BY u.market, u.code");
    expect(mocks.query.mock.calls[0]?.[0]).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
  });

  it("returns authenticated, read-only exporter table and index statistics", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ table_bytes: "1600", heap_bytes: "1000", index_bytes: "600", estimated_live_rows: "250", live_rows_estimate: "248", catalog_rows_estimate: "250", last_analyze: "2026-12-13T01:02:03.000Z", last_autoanalyze: null, modifications_since_analyze: "12", analyze_count: "3", autoanalyze_count: "4", reloptions: ["autovacuum_analyze_scale_factor=0.05"], default_analyze_threshold: 50, default_analyze_scale_factor: 0.1, heap_pages: "100", all_visible_pages: "80", heap_blocks_read: "12", heap_blocks_hit: "34", index_blocks_read: "56", index_blocks_hit: "78" }] })
      .mockResolvedValueOnce({ rows: [{ index_name: "us_lookup_idx", index_bytes: "500", is_valid: true, is_ready: true, definition: "CREATE INDEX us_lookup_idx ON public.us_instrument_universe_candles USING btree (market, code, timeframe, candle_date DESC)", predicate: null }] })
      .mockResolvedValueOnce({ rows: [{ column_name: "timeframe", statistics_target: -1, null_fraction: 0, distinct_estimate: 3, average_width: 1, correlation: 1, most_common_value_count: 3, histogram_bound_count: 0 }] })
      .mockResolvedValueOnce({ rows: [{ timeframe: "D", frequency: 0.78 }, { timeframe: "W", frequency: 0.15 }, { timeframe: "M", frequency: 0.07 }] })
      .mockResolvedValueOnce({ rows: [{ available: false }] });

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportStorageOnly=true"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({
      ok: true,
      market: "US",
      tableName: "us_instrument_universe_candles",
      table: {
        totalBytes: 1600,
        heapBytes: 1000,
        indexBytes: 600,
        estimatedLiveRows: 250,
        liveRowsEstimate: 248,
        catalogRowsEstimate: 250,
        lastAnalyzeAt: "2026-12-13T01:02:03.000Z",
        lastAutoAnalyzeAt: null,
        modificationsSinceAnalyze: 12,
        analyzeCount: 3,
        autoAnalyzeCount: 4,
        modificationPercentSinceAnalyze: 4.8,
        autoAnalyzeThresholdRows: 50,
        autoAnalyzeScaleFactor: 0.05,
        estimatedNextAutoAnalyzeRows: 63,
        allVisiblePercent: 80,
        cumulativeHeapBlocksRead: 12,
        cumulativeIndexBlocksRead: 56,
      },
      indexes: [{ name: "us_lookup_idx", valid: true, ready: true, predicate: null }],
      columnStatistics: [{ column: "timeframe", statisticsTarget: -1, distinctEstimate: 3, correlation: 1, mostCommonValueCount: 3 }],
      timeframeFrequencyEstimates: [{ timeframe: "D", frequency: 0.78, estimatedRows: 195 }, { timeframe: "W", frequency: 0.15, estimatedRows: 38 }, { timeframe: "M", frequency: 0.07, estimatedRows: 18 }],
      pgStatStatements: { status: "unavailable", statements: [] },
    });
    expect(mocks.query).toHaveBeenCalledTimes(5);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("pg_statio_user_tables");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("pg_get_indexdef");
    expect(mocks.query.mock.calls[2]?.[0]).toContain("pg_stats");
    expect(mocks.query.mock.calls[2]?.[0]).toContain("array_length(s.most_common_vals, 1)");
    expect(mocks.query.mock.calls[2]?.[0]).toContain("s.attname::text = ANY($2::text[])");
    expect(JSON.stringify(body)).not.toMatch(/most_common_vals|histogram_bounds|PRIVATE_TICKER/);
    expect(mocks.query.mock.calls[3]?.[0]).toContain("most_common_freqs");
    expect(mocks.query.mock.calls[3]?.[0]).toContain("s.most_common_vals::text::text[]");
    expect(mocks.query.mock.calls[3]?.[0]).toContain("s.most_common_freqs::text::float8[]");
    expect(mocks.query.mock.calls[3]?.[0]).toContain("frequencies.frequency::float8 AS frequency");
    expect(mocks.query.mock.calls[3]?.[1]).toEqual(["us_instrument_universe_candles"]);
    expect(mocks.query.mock.calls[4]?.[0]).toContain("to_regclass('pg_stat_statements')");
    expect(mocks.query.mock.calls.map(([sql]) => sql).join("\n")).not.toMatch(/INSERT|UPDATE|DELETE|CREATE|DROP/i);
    expect(mocks.query.mock.calls[0]?.[1]).toEqual(["us_instrument_universe_candles"]);
    expect(mocks.query.mock.calls[1]?.[1]).toEqual(["us_instrument_universe_candles"]);
  });

  it("returns only a safe PostgreSQL error code when storage statistics fail", async () => {
    mocks.query.mockRejectedValueOnce(Object.assign(new Error("sensitive database message"), { code: "42883", position: "456" }));

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportStorageOnly=true"));
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toMatchObject({ ok: false, market: "US", error: "EXPORT_STORAGE_DIAGNOSTICS_UNAVAILABLE", diagnosticErrorCode: "42883", diagnosticErrorPosition: 456 });
    expect(JSON.stringify(body)).not.toMatch(/sensitive|SELECT|FROM/i);
  });

  it("returns a bounded non-executing plan without ticker or SQL disclosure", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ market: "NAS", code: "TEST", name: "Private Name", has_trading_value: true }] })
      .mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ Plan: { "Node Type": "Nested Loop", Plans: [{ "Node Type": "Index Scan", "Index Name": "us_lookup_idx" }] } }] }] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportPlanOnly=true"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, market: "US", plannedTickerCount: 1, plan: [{ Plan: { "Node Type": "Nested Loop" } }] });
    expect(JSON.stringify(body)).not.toContain("Private Name");
    expect(mocks.query).toHaveBeenCalledTimes(2);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("LIMIT 1000");
    expect(mocks.query.mock.calls[0]?.[0]).toContain("is_dr=false");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("EXPLAIN (FORMAT JSON)");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("LIMIT 20");
    expect(mocks.query.mock.calls[1]?.[0]).not.toMatch(/ANALYZE|INSERT|UPDATE|DELETE/i);
    expect(mocks.query.mock.calls[1]?.[1]?.[0]).toContain('"code":"TEST"');
  });

  it("executes only a 100-ticker bounded read-only analyze plan when explicitly requested", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ market: "NAS", code: "TEST", name: "Private Name", has_trading_value: true }] })
      .mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ Plan: { "Node Type": "Nested Loop", "Actual Loops": 1, "Shared Hit Blocks": 9, "Shared Read Blocks": 2 } }] }] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportAnalyzeOnly=true"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, market: "US", plannedTickerCount: 1, executed: true, plan: [{ Plan: { "Actual Loops": 1, "Shared Read Blocks": 2 } }] });
    expect(JSON.stringify(body)).not.toContain("Private Name");
    expect(mocks.query).toHaveBeenCalledTimes(2);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("LIMIT 100");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("LIMIT 20");
    expect(mocks.query.mock.calls[1]?.[0]).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
    expect(mocks.query.mock.calls[1]?.[1]?.[0]).toContain('"code":"TEST"');
  });

  it("analyzes the exact bounded public summary export query without disclosing ticker data", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ market: "NAS", code: "TEST", name: "Private Name" }] })
      .mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ Plan: { "Node Type": "Aggregate", Plans: [{ "Node Type": "Index Scan", "Index Name": "public_daily_export_candle_summaries_pkey", "Shared Read Blocks": 3 }] } }] }] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportSummaryAnalyzeOnly=true&format=compact"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, market: "US", format: "compact", plannedTickerCount: 1, executed: true });
    expect(JSON.stringify(body)).not.toContain("Private Name");
    expect(mocks.query).toHaveBeenCalledTimes(2);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("LIMIT 100");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("public_daily_export_candle_summaries");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("compact_candles");
    expect(mocks.query.mock.calls[1]?.[0]).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
    expect(mocks.query.mock.calls[1]?.[1]?.[0]).toContain('"code":"TEST"');
  });

  it("analyzes at most one production-sized 1,000-key summary batch when explicitly requested", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ market: "NAS", code: "TEST", name: "Private Name" }] })
      .mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ Plan: { "Node Type": "Aggregate" } }] }] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportSummaryAnalyzeBatchOnly=true&format=compact"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, market: "US", format: "compact", plannedTickerCount: 1, executed: true });
    expect(JSON.stringify(body)).not.toContain("Private Name");
    expect(mocks.query).toHaveBeenCalledTimes(2);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("LIMIT 1000");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)");
  });

  it("compares the bounded summary query with three typed input arrays", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ market: "NAS", code: "TEST", name: "Private Name" }] })
      .mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ Plan: { "Node Type": "Aggregate" } }] }] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportSummaryAnalyzeBatchOnly=true&exportSummaryInput=arrays&format=compact"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, market: "US", input: "arrays", plannedTickerCount: 1, executed: true });
    expect(JSON.stringify(body)).not.toContain("Private Name");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("unnest($1::text[], $2::text[], $3::text[])");
    expect(mocks.query.mock.calls[1]?.[1]).toEqual([["NAS"], ["TEST"], ["Private Name"]]);
  });

  it("can force a parameterized index lookup for each summary row in the read-only A/B query", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ market: "NAS", code: "TEST", name: "Private Name" }] })
      .mockResolvedValueOnce({ rows: [{ "QUERY PLAN": [{ Plan: { "Node Type": "Aggregate" } }] }] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportSummaryAnalyzeBatchOnly=true&exportSummaryInput=arrays&exportSummaryLookup=lateral&format=compact"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, market: "US", input: "arrays", summaryLookup: "lateral", plannedTickerCount: 1, executed: true });
    expect(JSON.stringify(body)).not.toContain("Private Name");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("LEFT JOIN LATERAL");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("summary.market = r.market AND summary.code = r.code");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("LIMIT 1");
  });

  it("compares aggregate and row result delivery for the production batch size without returning ticker data", async () => {
    const itemJson = '{"ticker":{"market":"NAS","code":"TEST"}}';
    mocks.query
      .mockResolvedValueOnce({ rows: [{ market: "NAS", code: "TEST", name: "Private Name" }] })
      .mockResolvedValueOnce({ rows: [{ items_json: itemJson }] })
      .mockResolvedValueOnce({ rows: [{ item_json: itemJson }] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportSummaryTransferProbe=true&format=full"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, market: "US", format: "full", tickerCount: 1, outputEquivalent: true, aggregate: { utf16CodeUnits: itemJson.length }, rows: { rowCount: 1, utf16CodeUnits: itemJson.length } });
    expect(JSON.stringify(body)).not.toContain("Private Name");
    expect(mocks.query).toHaveBeenCalledTimes(3);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("LIMIT 250");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("string_agg(item_json");
    expect(mocks.query.mock.calls[2]?.[0]).toContain("SELECT item_json FROM");
    for (const [sql, values] of mocks.query.mock.calls.slice(1)) {
      expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
      expect(values?.[0]).toContain('"code":"TEST"');
    }
  });

  it("compares JSON input parsing with the production JSONB transfer path", async () => {
    const itemJson = '{"ticker":{"market":"NAS","code":"TEST"}}';
    mocks.query
      .mockResolvedValueOnce({ rows: [{ market: "NAS", code: "TEST", name: "Private Name" }] })
      .mockResolvedValueOnce({ rows: [{ items_json: itemJson }] })
      .mockResolvedValueOnce({ rows: [{ item_json: itemJson }] });
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportSummaryTransferProbe=true&probeInput=json&probeLimit=1000&format=compact-v2"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, market: "US", format: "compact-v2", input: "json", tickerCount: 1, outputEquivalent: true });
    expect(JSON.stringify(body)).not.toContain("Private Name");
    expect(mocks.query).toHaveBeenCalledTimes(3);
    for (const [sql, values] of mocks.query.mock.calls.slice(1)) {
      expect(sql).toContain("json_to_recordset($1::json)");
      expect(sql).not.toContain("jsonb_to_recordset");
      expect(sql).toContain("compact_candles");
      expect(sql).not.toContain("candleEncoding");
      expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
      expect(values?.[0]).toContain('"code":"TEST"');
    }
  });

  it("compares key ordering with JSONB ordinality at a bounded batch size", async () => {
    const aggregateJson = '{"ticker":{"market":"NAS","code":"AAA"}},{"ticker":{"market":"NAS","code":"BBB"}}';
    mocks.query
      .mockResolvedValueOnce({ rows: [{ market: "NAS", code: "AAA", name: "Private Name A" }, { market: "NAS", code: "BBB", name: "Private Name B" }] })
      .mockResolvedValueOnce({ rows: [{ items_json: aggregateJson }] })
      .mockResolvedValueOnce({ rows: [{ items_json: aggregateJson }] });

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportSummaryTransferProbe=true&probeMode=ordinal&probeOrder=ordinal-first&probeLimit=1000&format=compact"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, probeMode: "ordinal", order: "ordinal-first", tickerCount: 2, outputEquivalent: true, aggregate: { utf16CodeUnits: aggregateJson.length }, ordinal: { utf16CodeUnits: aggregateJson.length } });
    expect(JSON.stringify(body)).not.toContain("Private Name");
    expect(mocks.query).toHaveBeenCalledTimes(3);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("LIMIT 1000");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("ROWS FROM(jsonb_to_recordset($1::jsonb) AS (market text, code text, name text)) WITH ORDINALITY");
    expect(mocks.query.mock.calls[1]?.[0]).toContain("ORDER BY sort_order");
    expect(mocks.query.mock.calls[2]?.[0]).toContain("ORDER BY sort_market, sort_code");
    for (const [sql] of mocks.query.mock.calls.slice(1)) {
      expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
    }
  });

  it("returns only a safe diagnostic error code when a transfer query fails", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ market: "NAS", code: "AAA", name: "Private Name" }] })
      .mockRejectedValueOnce(Object.assign(new Error("sensitive database message"), { code: "42601", position: "123" }));

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportSummaryTransferProbe=true&probeMode=ordinal&probeLimit=1000"));
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toMatchObject({ ok: false, error: "EXPORT_TRANSFER_PROBE_UNAVAILABLE", diagnosticErrorCode: "42601", diagnosticErrorPosition: 123 });
    expect(JSON.stringify(body)).not.toMatch(/sensitive|Private Name|SELECT|FROM/i);
  });

  it("measures cursor first-row and full-read timing while preserving aggregate output", async () => {
    const firstItem = '{"ticker":{"market":"NAS","code":"AAA"}}';
    const secondItem = '{"ticker":{"market":"NAS","code":"BBB"}}';
    const read = vi.fn()
      .mockResolvedValueOnce([{ sort_market: "NAS", sort_code: "AAA", item_json: firstItem }])
      .mockResolvedValueOnce([{ sort_market: "NAS", sort_code: "BBB", item_json: secondItem }])
      .mockResolvedValueOnce([]);
    const close = vi.fn(async () => undefined);
    const release = vi.fn();
    const cursor = { read, close };
    const clientQuery = vi.fn(() => cursor);
    mocks.connect.mockResolvedValue({ query: clientQuery, release } as never);
    mocks.query
      .mockResolvedValueOnce({ rows: [{ market: "NAS", code: "AAA", name: "Private Name A" }, { market: "NAS", code: "BBB", name: "Private Name B" }] })
      .mockResolvedValueOnce({ rows: [{ items_json: `${firstItem},${secondItem}` }] });

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportSummaryTransferProbe=true&probeMode=cursor&probeOrder=cursor-first&format=full"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, probeMode: "cursor", order: "cursor-first", tickerCount: 2, outputEquivalent: true, cursor: { rowCount: 2, utf16CodeUnits: firstItem.length + secondItem.length + 1 } });
    expect(JSON.stringify(body)).not.toContain("Private Name");
    expect(mocks.query).toHaveBeenCalledTimes(2);
    expect(mocks.query.mock.calls[0]?.[0]).toContain("LIMIT 250");
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    expect(clientQuery.mock.calls[0]?.[0]).toMatchObject({ text: expect.stringContaining("public-daily-export-transfer-probe"), values: [expect.stringContaining('"code":"AAA"')] });
    expect(read.mock.calls.map(([count]) => count)).toEqual([1, 50, 50]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("returns aggregate exporter statement I/O without disclosing SQL text", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ table_bytes: "1000", heap_bytes: "600", index_bytes: "400", estimated_live_rows: "250", live_rows_estimate: "250", catalog_rows_estimate: "250", reloptions: [], default_analyze_threshold: 50, default_analyze_scale_factor: 0.1, heap_pages: "75", all_visible_pages: "50", heap_blocks_read: "5", heap_blocks_hit: "15", index_blocks_read: "25", index_blocks_hit: "35" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ available: true }] })
      .mockResolvedValueOnce({ rows: [{ queryid: "12345", calls: "6", rows: "6000", total_exec_time: "270000", mean_exec_time: "45000", shared_blks_hit: "100", shared_blks_read: "200", temp_blks_read: "0", temp_blks_written: "0" }] });

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US&exportStorageOnly=true"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.pgStatStatements).toMatchObject({ status: "available", statements: [{ queryId: "12345", calls: 6, rows: 6000, meanExecutionMs: 45000, sharedBlocksHit: 100, sharedBlocksRead: 200 }] });
    expect(JSON.stringify(body)).not.toMatch(/SELECT|FROM|INSERT|UPDATE|DELETE/i);
    expect(mocks.query).toHaveBeenCalledTimes(6);
    expect(mocks.query.mock.calls[5]?.[0]).toContain("shared_blks_read");
    expect(mocks.query.mock.calls[5]?.[0]).not.toContain("query AS");
    expect(mocks.query.mock.calls[5]?.[1]).toEqual(["%us_instrument_universe_candles%"]);
  });

  it("reads only explicitly requested, validated server journal logs", async () => {
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=KR&includeServerLogs=true&logUnit=stockman.service&logMinutes=15&logLimit=10"));
    expect(response.status).toBe(200);
    expect(mocks.readServerJournal).toHaveBeenCalledWith({ units: ["stockman.service"], minutes: 15, limit: 10 });
    expect(await response.json()).toMatchObject({ serverLogs: { source: "systemd-journal", units: [] } });
  });

  it("supports a logs-only diagnostic without waiting for database queries", async () => {
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=KR&includeServerLogs=true&logsOnly=true&logUnit=stockman.service"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, market: "KR", serverLogs: { source: "systemd-journal" } });
    expect(mocks.readServerJournal).toHaveBeenCalledWith({ units: ["stockman.service"], minutes: 60, limit: 50 });
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("returns available server logs when database diagnostics fail", async () => {
    mocks.query.mockRejectedValue(new Error("database unavailable"));
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=KR&includeServerLogs=true&logUnit=stockman.service"));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, error: "DAILY_CACHE_DIAGNOSTICS_UNAVAILABLE", serverLogs: { source: "systemd-journal" } });
    expect(mocks.readServerJournal).toHaveBeenCalledWith({ units: ["stockman.service"], minutes: 60, limit: 50 });
  });

  it("does not spawn journal readers on the normal diagnostics request", async () => {
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=KR"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).not.toHaveProperty("serverLogs");
    expect(mocks.readServerJournal).not.toHaveBeenCalled();
  });

  it("includes non-daily failures so partial runs expose weekly and monthly causes", async () => {
    mocks.query.mockImplementation(async (sql: string) => {
      if (sql.includes("instrument_candle_cache_failures")) {
        return { rows: [{ market: "KOSDAQ", timeframe: "W", error_class: "NO_VALID_CANDLES", count: 1, latest_observed_at: "2026-12-24T00:02:00Z" }] };
      }
      return { rows: [] };
    });

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=KR"));
    const body = await response.json();
    const failureSql = String(mocks.query.mock.calls.find(([query]) => String(query).includes("instrument_candle_cache_failures"))?.[0] ?? "");
    expect(response.status).toBe(200);
    expect(failureSql).not.toContain("timeframe = 'D'");
    expect(body.failuresLast24Hours).toEqual([{ market: "KOSDAQ", timeframe: "W", errorClass: "NO_VALID_CANDLES", count: 1, latestObservedAt: "2026-12-24T00:02:00.000Z" }]);
  });

  it("classifies common KIS and database failure causes without exposing raw errors", async () => {
    mocks.query.mockImplementation(async (sql: string) => {
      if (sql.includes("instrument_candle_cache_failures")) {
        return { rows: [
          { market: "NAS", timeframe: "D", error_class: "KIS_HTTP_4XX", count: 31, latest_observed_at: "2026-12-24T14:17:35Z" },
          { market: "NYS", timeframe: "D", error_class: "KIS_EMPTY_RESPONSE", count: 2, latest_observed_at: "2026-12-24T14:10:49Z" },
          { market: "AMS", timeframe: "D", error_class: "DATABASE_WRITE", count: 1, latest_observed_at: "2026-12-24T14:15:26Z" },
        ] };
      }
      return { rows: [] };
    });

    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US"));
    const body = await response.json();
    const failureSql = String(mocks.query.mock.calls.find(([query]) => String(query).includes("instrument_candle_cache_failures"))?.[0] ?? "");
    expect(response.status).toBe(200);
    expect(failureSql).toContain("KIS_HTTP_4XX");
    expect(failureSql).toContain("KIS_EMPTY_RESPONSE");
    expect(failureSql).toContain("DATABASE_WRITE");
    expect(body.failuresLast24Hours).toEqual([
      { market: "NAS", timeframe: "D", errorClass: "KIS_HTTP_4XX", count: 31, latestObservedAt: "2026-12-24T14:17:35.000Z" },
      { market: "NYS", timeframe: "D", errorClass: "KIS_EMPTY_RESPONSE", count: 2, latestObservedAt: "2026-12-24T14:10:49.000Z" },
      { market: "AMS", timeframe: "D", errorClass: "DATABASE_WRITE", count: 1, latestObservedAt: "2026-12-24T14:15:26.000Z" },
    ]);
    expect(JSON.stringify(body)).not.toMatch(/SECRET_TICKER|raw failure|KIS API failed \(/i);
  });

  it("returns only a safe relation identifier for schema failures", async () => {
    mocks.automationRuns = [{
      id: 470765, status: "FAILED", started_at: "2026-12-03T22:18:50.821Z", finished_at: "2026-12-03T22:19:07.813Z",
      duration_ms: 16_992, trigger_type: "AUTOMATION", market: "US", timeframe: "D", job_type: "daily-cache", retry_count: 0,
      summary: { planningDurationMs: 30_000, underfilledLookupDurationMs: 29_000, scopeLoadDurationMs: "SECRET", diagnostics: { errorCode: "SCHEMA_TABLE_MISSING", databaseCode: "42P01", message: "private database detail" } },
      error_message: 'relation "instrument_candle_cache_retries" does not exist',
    }];
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.recentRuns[0].summary).toMatchObject({ planningDurationMs: 30_000, underfilledLookupDurationMs: 29_000, errorCode: "SCHEMA_TABLE_MISSING", databaseCode: "42P01", missingRelation: "instrument_candle_cache_retries" });
    expect(body.recentRuns[0].summary).not.toHaveProperty("scopeLoadDurationMs");
    expect(JSON.stringify(body)).not.toContain("SECRET");
    expect(JSON.stringify(body)).not.toContain("private database detail");
    expect(JSON.stringify(body)).not.toContain('relation "instrument_candle_cache_retries" does not exist');
  });

  it("extracts separately quoted schema and relation identifiers", async () => {
    mocks.automationRuns = [{
      id: 470768, status: "FAILED", started_at: "2026-12-03T22:18:50.821Z", finished_at: "2026-12-03T22:19:07.813Z",
      duration_ms: 16_992, trigger_type: "AUTOMATION", market: "US", timeframe: "D", job_type: "daily-cache", retry_count: 0,
      summary: { diagnostics: { errorCode: "SCHEMA_TABLE_MISSING", databaseCode: "42P01" } },
      error_message: 'relation "public"."missing_daily_table" does not exist',
    }];
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US"));
    const body = await response.json();
    expect(body.recentRuns[0].summary).toMatchObject({ missingRelation: "public.missing_daily_table", relationIdentified: true, errorMessagePresent: true });
  });

  it("classifies a PostgreSQL missing FROM-clause table reference without exposing its message", async () => {
    mocks.automationRuns = [{
      id: 470769, status: "FAILED", started_at: "2026-12-03T22:18:50.821Z", finished_at: "2026-12-03T22:19:07.813Z",
      duration_ms: 16_992, trigger_type: "AUTOMATION", market: "US", timeframe: "D", job_type: "daily-cache", retry_count: 0,
      summary: { diagnostics: { errorCode: "SCHEMA_TABLE_MISSING", databaseCode: "42P01" } },
      error_message: 'missing FROM-clause entry for table "daily_cache_source"; postgres://private-secret',
    }];
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US"));
    const body = await response.json();
    expect(body.recentRuns[0].summary).toMatchObject({ schemaErrorKind: "MISSING_FROM_CLAUSE_ENTRY", missingTableReference: "daily_cache_source", relationIdentified: false });
    expect(JSON.stringify(body)).not.toContain("FROM-clause");
    expect(JSON.stringify(body)).not.toContain("private-secret");
  });

  it("omits a malformed relation value from schema diagnostics", async () => {
    mocks.automationRuns = [{
      id: 470766, status: "FAILED", started_at: "2026-12-03T22:18:50.821Z", finished_at: "2026-12-03T22:19:07.813Z",
      duration_ms: 16_992, trigger_type: "AUTOMATION", market: "US", timeframe: "D", job_type: "daily-cache", retry_count: 0,
      summary: { diagnostics: { errorCode: "SCHEMA_TABLE_MISSING", table: "foo; DROP TABLE users" } },
    }];
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.recentRuns[0].summary).toMatchObject({ errorCode: "SCHEMA_TABLE_MISSING" });
    expect(body.recentRuns[0].summary).not.toHaveProperty("missingRelation");
  });

  it("does not reflect malformed identifiers from stored error messages", async () => {
    mocks.automationRuns = [{
      id: 470767, status: "FAILED", started_at: "2026-12-03T22:18:50.821Z", finished_at: "2026-12-03T22:19:07.813Z",
      duration_ms: 16_992, trigger_type: "AUTOMATION", market: "US", timeframe: "D", job_type: "daily-cache", retry_count: 0,
      summary: { diagnostics: { errorCode: "SCHEMA_TABLE_MISSING", databaseCode: "42P01" } },
      error_message: 'relation "foo; DROP TABLE users" does not exist; postgres://secret',
    }];
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.recentRuns[0].summary).toMatchObject({ errorCode: "SCHEMA_TABLE_MISSING", databaseCode: "42P01" });
    expect(body.recentRuns[0].summary).not.toHaveProperty("missingRelation");
    expect(JSON.stringify(body)).not.toContain("DROP TABLE");
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("exposes only reconciliation status and updated row counts", async () => {
    mocks.automationRuns = [{
      id: 470770, status: "SUCCESS", started_at: "2026-12-17T00:00:00.000Z", finished_at: "2026-12-17T00:01:00.000Z",
      duration_ms: 60_000, trigger_type: "AUTOMATION", market: "KR", timeframe: "D", job_type: "daily-cache", retry_count: 0,
      summary: { dailyActivityStatus: { status: "COMPLETED", updatedRows: { kr_common_stock_universe: 7, unrelated_table: 99 } }, credentials: "must-not-leak" },
    }];
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=KR"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.recentRuns[0].summary.dailyActivityStatus).toEqual({ status: "COMPLETED", updatedRows: { kr_common_stock_universe: 7 } });
    expect(JSON.stringify(body)).not.toContain("must-not-leak");
  });

  it("exposes a sanitized reconciliation failure code only", async () => {
    mocks.automationRuns = [{
      id: 470771, status: "PARTIAL", started_at: "2026-12-17T00:00:00.000Z", finished_at: "2026-12-17T00:01:00.000Z",
      duration_ms: 60_000, trigger_type: "AUTOMATION", market: "US", timeframe: "D", job_type: "daily-cache", retry_count: 0,
      summary: { dailyActivityStatus: { status: "FAILED", errorCode: "42P01", errorMessage: "private database details" } },
    }];
    const response = await GET(new Request("https://example.test/api/debug/daily-cache-status?market=US"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.recentRuns[0].summary.dailyActivityStatus).toEqual({ status: "FAILED", errorCode: "42P01" });
    expect(JSON.stringify(body)).not.toContain("private database details");
  });


});
