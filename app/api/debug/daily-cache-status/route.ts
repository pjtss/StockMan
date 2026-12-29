import { NextResponse } from "next/server";
import Cursor from "pg-cursor";
import { getPool } from "@/lib/db";

import { loadFeatureModuleSettings } from "@/lib/feature-module-settings";
import { isDailyCandleAutomationEnabled } from "@/lib/us-daily-global-gate";
import { isWithinSchedule } from "@/lib/schedule-time";
import { validCandleDatePredicate, validDailyCandleSql } from "@/lib/candle-sql-quality";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";
import { excludedUsOfficialNameSql } from "@/lib/us-top-rising-universe";
import { US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL, US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL_WITH_PREFILTER } from "@/lib/us-depositary-receipt-classification";
import { loadFeatureDiscordDebugWebhook } from "@/lib/discord-config";
import { fetchKrDailyPrice } from "@/lib/kis-kr-daily-price";
import { fetchUsDailyPrice } from "@/lib/kis-us-daily-price";
import { parseServerJournalOptions, readServerJournal, SERVER_JOURNAL_UNITS } from "@/lib/server-journal";
import { getRecentPublicDailyExportTimings } from "@/lib/public-daily-export-timing";
import { isCronRequestAuthorized } from "@/lib/cron-auth";
import { buildUsGroupedUnderfilledDailyWarmQuery, buildUsGroupedUnderfilledDailyWarmSampleQuery, buildUsUnderfilledDailyWarmQuery, buildUsUnderfilledDailyWarmSampleQuery } from "@/lib/us-daily-price-cache-warm";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MARKET_CONFIG = {
  KR: {
    module: "kr-daily-cache",
    universe: "kr_common_stock_universe",
    cache: "kr_latest_daily_candles",
    predicate: "u.enabled = true AND u.instrument_type = 'COMMON_STOCK' AND u.is_etp = false AND u.is_warrant = false AND u.is_preferred = false",
  },
  US: {
    module: "us-daily-cache",
    universe: "us_common_stock_universe",
    cache: "us_latest_daily_candles",
    predicate: `${commonStockEligibilitySql("US", "u", { requireDailyActive: false })} AND ${US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL} AND ${excludedUsOfficialNameSql("u")}`,
  },
} as const;

async function readAdvisoryLockStatus(key: string) {
  const result = await getPool().query<{
    granted: boolean;
    state: string | null;
    wait_event_type: string | null;
    wait_event: string | null;
    application_name: string | null;
    backend_pid: number | null;
    backend_age_seconds: number | null;
    transaction_age_seconds: number | null;
  }>(`WITH lock_key AS (SELECT hashtext($1)::bigint AS value)
    SELECT l.granted, a.state, a.wait_event_type, a.wait_event, a.application_name, a.pid AS backend_pid,
           EXTRACT(EPOCH FROM (NOW() - a.backend_start))::int AS backend_age_seconds,
           EXTRACT(EPOCH FROM (NOW() - a.xact_start))::int AS transaction_age_seconds
      FROM pg_locks l CROSS JOIN lock_key k
      LEFT JOIN pg_stat_activity a ON a.pid = l.pid
     WHERE l.locktype = 'advisory'
       AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
       AND l.objsubid = 1
       AND l.classid = ((k.value >> 32) & 4294967295)::oid
       AND l.objid = (k.value & 4294967295)::oid
     ORDER BY l.granted DESC, a.backend_start ASC`, [key]);
  const holders = result.rows.map((row) => ({
    granted: row.granted,
    state: row.state,
    waitEventType: row.wait_event_type,
    waitEvent: row.wait_event,
    applicationName: row.application_name,
    backendPid: row.backend_pid == null ? null : Number(row.backend_pid),
    backendAgeSeconds: row.backend_age_seconds == null ? null : Number(row.backend_age_seconds),
    transactionAgeSeconds: row.transaction_age_seconds == null ? null : Number(row.transaction_age_seconds),
  }));
  return { held: holders.some((row) => row.granted), sessions: holders };
}

function safeRelationIdentifier(value: unknown) {
  if (typeof value !== "string") return undefined;
  const relation = value.trim();
  return /^(?:[a-z][a-z0-9_]{0,62}\.)?[a-z][a-z0-9_]{0,62}$/.test(relation) ? relation : undefined;
}

function relationFromErrorMessage(value: unknown) {
  if (typeof value !== "string") return undefined;
  const identifier = String.raw`(?:"([a-zA-Z_][a-zA-Z0-9_$]{0,62})"|([a-zA-Z_][a-zA-Z0-9_$]{0,62}))`;
  const match = value.match(new RegExp(String.raw`\brelation\s+${identifier}(?:\s*\.\s*${identifier})?\s+does not exist\b`, "i"));
  if (!match) return undefined;
  const parts = [match[1] ?? match[2], match[3] ?? match[4]].filter(Boolean);
  if (parts.some((part) => !/^[a-zA-Z_][a-zA-Z0-9_$]{0,62}$/.test(part))) return undefined;
  return safeRelationIdentifier(parts.map((part) => part.toLowerCase()).join("."));
}

function tableReferenceFromErrorMessage(value: unknown) {
  if (typeof value !== "string") return undefined;
  const match = value.match(/\bmissing\s+FROM-clause\s+entry\s+for\s+table\s+["']?([a-zA-Z_][a-zA-Z0-9_$]{0,62})["']?/i);
  return safeRelationIdentifier(match?.[1]);
}

function compactRunSummary(value: unknown, errorMessage?: unknown) {
  const summary = typeof value === "string" ? (() => { try { return JSON.parse(value); } catch { return {}; } })() : value;
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) return {};
  const source = summary as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  const numericDurationKeys = new Set(["planningDurationMs", "scopeLoadDurationMs", "retryLookupDurationMs", "staleScanDurationMs", "underfilledLookupDurationMs"]);
  for (const key of ["instrumentCount", "processedCount", "successCount", "failureCount", "dailySuccessCount", "dailySavedCandleCount", "savedCandleCount", "writtenCandleCount", "discardedOrDuplicateCandleCount", "partialFailureCount", ...numericDurationKeys, "historyLookupDurationMs", "fetchDurationMs", "dbWriteDurationMs", "followupDurationMs", "durationMs", "durationSeconds", "dueTimeframes", "skippedTimeframes"]) {
    if (numericDurationKeys.has(key)) {
      if (typeof source[key] === "number" && Number.isFinite(source[key])) result[key] = source[key];
      continue;
    }
    if (source[key] !== undefined) result[key] = source[key];
  }
  const activity = source.dailyActivityStatus;
  if (activity && typeof activity === "object" && !Array.isArray(activity)) {
    const value = activity as Record<string, unknown>;
    if (value.status === "COMPLETED") {
      const rows = value.updatedRows;
      const updatedRows: Record<string, number> = {};
      if (rows && typeof rows === "object" && !Array.isArray(rows)) {
        for (const [table, count] of Object.entries(rows as Record<string, unknown>)) {
          if ((table === "kr_common_stock_universe" || table === "us_common_stock_universe") && typeof count === "number" && Number.isSafeInteger(count) && count >= 0) updatedRows[table] = count;
        }
      }
      result.dailyActivityStatus = { status: "COMPLETED", updatedRows };
    } else if (value.status === "FAILED") {
      const errorCode = typeof value.errorCode === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(value.errorCode) ? value.errorCode : "UNKNOWN";
      result.dailyActivityStatus = { status: "FAILED", errorCode };
    } else if (value.status === "SKIPPED") {
      result.dailyActivityStatus = { status: "SKIPPED" };
    }
  }
  const diagnostics = source.diagnostics as Record<string, unknown> | undefined;
  if (diagnostics && typeof diagnostics === "object") {
    if (typeof diagnostics.errorCode === "string" && /^[A-Z0-9_]{1,64}$/.test(diagnostics.errorCode)) result.errorCode = diagnostics.errorCode;
    const databaseCode = diagnostics.databaseCode;
    if (typeof databaseCode === "string" && /^[0-9A-Z]{5}$/.test(databaseCode)) result.databaseCode = databaseCode;
    const isMissingRelation = diagnostics.errorCode === "SCHEMA_TABLE_MISSING" || databaseCode === "42P01";
    if (isMissingRelation) {
      const relation = safeRelationIdentifier(diagnostics.table) ?? relationFromErrorMessage(errorMessage);
      if (relation) result.missingRelation = relation;
      const tableReference = tableReferenceFromErrorMessage(errorMessage);
      if (tableReference) result.missingTableReference = tableReference;
      result.schemaErrorKind = relation ? "RELATION_NOT_FOUND" : tableReference ? "MISSING_FROM_CLAUSE_ENTRY" : "UNCLASSIFIED_42P01";
      if (errorMessage !== undefined && errorMessage !== null) result.errorMessagePresent = true;
      result.relationIdentified = Boolean(relation);
    }
  }
  const notifications = source.notifications as Record<string, unknown> | undefined;
  const completion = notifications?.completion as Record<string, unknown> | undefined;
  if (completion && typeof completion === "object") result.discordNotification = { sent: completion.sent ?? null, skipped: completion.skipped ?? null, reason: completion.reason ?? null };
  if (Array.isArray(source.dailyCoverage)) {
    result.dailyCoverage = source.dailyCoverage.slice(0, 5).map((item) => {
      const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
      return { market: row.market, latestDate: row.latestMarketDate ?? row.latestDate, latestDateCount: row.latestDateCount, eligibleCount: row.eligibleCount, gapCount: row.gapCount, latestFetchedAt: row.latestFetchedAt };
    });
  }
  return result;
}

export async function GET(request: Request) {

  if (!isCronRequestAuthorized(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401, headers: { "cache-control": "no-store" } });
  }

  const market = new URL(request.url).searchParams.get("market")?.trim().toUpperCase() as keyof typeof MARKET_CONFIG | undefined;
  if (market !== "KR" && market !== "US") return NextResponse.json({ ok: false, error: "INVALID_MARKET", supportedMarkets: ["KR", "US"] }, { status: 400, headers: { "cache-control": "no-store" } });

  const config = MARKET_CONFIG[market];
  const searchParams = new URL(request.url).searchParams;
  if (searchParams.get("exportTimingsOnly") === "true") {
    return NextResponse.json({
      ok: true,
      market,
      checkedAt: new Date().toISOString(),
      exportTimings: getRecentPublicDailyExportTimings(market),
    }, { headers: { "cache-control": "no-store" } });
  }
  if (searchParams.get("activityParityPlanOnly") === "true") {
    if (market !== "US") return NextResponse.json({ ok: false, error: "US_MARKET_REQUIRED" }, { status: 400, headers: { "cache-control": "no-store" } });
    try {
      const result = await getPool().query<{ "QUERY PLAN": unknown }>(`EXPLAIN (FORMAT JSON)
        WITH eligible_universe AS (
          SELECT u.market, u.code, COALESCE(u.daily_active, false) AS daily_active FROM us_common_stock_universe u
           WHERE ${MARKET_CONFIG.US.predicate} AND u.market = ANY(ARRAY['NAS','AMS','NYS']::text[])
        ), market_latest AS (
          SELECT s.market, MAX(s.candle_date) AS latest_date FROM us_latest_daily_candles s
           WHERE ${validDailyCandleSql("s")} AND s.market = ANY(ARRAY['NAS','AMS','NYS']::text[]) GROUP BY s.market
        ), desired_status AS (
          SELECT u.market, u.code, u.daily_active,
                 EXISTS (
                   SELECT 1 FROM us_instrument_universe_candles c
                    WHERE c.market = u.market AND c.code = u.code AND c.timeframe='D'
                      AND ${validDailyCandleSql("c")} AND c.volume > 0
                      AND c.candle_date >= to_char(to_date(ml.latest_date, 'YYYYMMDD') - INTERVAL '7 days', 'YYYYMMDD')
                 ) AS should_be_active,
                 ml.latest_date
            FROM eligible_universe u JOIN market_latest ml ON ml.market = u.market
        )
        SELECT market, MAX(latest_date) AS latest_market_date, COUNT(*)::int AS eligible_count,
               COUNT(*) FILTER (WHERE daily_active)::int AS current_active_count,
               COUNT(*) FILTER (WHERE daily_active IS DISTINCT FROM should_be_active)::int AS mismatch_count,
               COUNT(*) FILTER (WHERE daily_active AND NOT should_be_active)::int AS active_without_recent_positive_volume,
               COUNT(*) FILTER (WHERE NOT daily_active AND should_be_active)::int AS inactive_with_recent_positive_volume
          FROM desired_status GROUP BY market ORDER BY market`);
      const raw = result.rows[0]?.["QUERY PLAN"];
      const document = typeof raw === "string" ? JSON.parse(raw) : raw;
      const root = Array.isArray(document) ? (document[0] as Record<string, unknown> | undefined)?.Plan : undefined;
      const nodes: Array<Record<string, unknown>> = [];
      const visit = (value: unknown) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return;
        const node = value as Record<string, unknown>;
        nodes.push({
          nodeType: typeof node["Node Type"] === "string" ? node["Node Type"] : null,
          relation: typeof node["Relation Name"] === "string" ? node["Relation Name"] : null,
          index: typeof node["Index Name"] === "string" ? node["Index Name"] : null,
          estimatedRows: Number.isFinite(Number(node["Plan Rows"])) ? Number(node["Plan Rows"]) : null,
          startupCost: Number.isFinite(Number(node["Startup Cost"])) ? Number(node["Startup Cost"]) : null,
          totalCost: Number.isFinite(Number(node["Total Cost"])) ? Number(node["Total Cost"]) : null,
        });
        if (Array.isArray(node.Plans)) node.Plans.forEach(visit);
      };
      visit(root);
      return NextResponse.json({ ok: true, market, checkedAt: new Date().toISOString(), executed: false, explainAnalyze: false, nodes }, { headers: { "cache-control": "no-store" } });
    } catch {
      return NextResponse.json({ ok: false, market, error: "DAILY_ACTIVITY_PARITY_PLAN_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  if (searchParams.get("activityParityOnly") === "true") {
    const universe = config.universe;
    const cache = market === "US" ? "us_instrument_universe_candles" : config.cache;
    const timeframeFilter = market === "US" ? " AND c.timeframe='D'" : "";
    const eligible = config.predicate;
    try {
      const result = await getPool().query<{
        market: string;
        latest_market_date: string;
        eligible_count: number | string;
        current_active_count: number | string;
        mismatch_count: number | string;
        active_without_recent_positive_volume: number | string;
        inactive_with_recent_positive_volume: number | string;
      }>(`WITH eligible_universe AS (
          SELECT u.market, u.code, COALESCE(u.daily_active, false) AS daily_active FROM ${universe} u
           WHERE ${eligible} AND u.market = ANY($1)
        ), market_latest AS (
          SELECT s.market, MAX(s.candle_date) AS latest_date FROM ${config.cache} s
           WHERE ${validDailyCandleSql("s")} AND s.market = ANY($1) GROUP BY s.market
        ), desired_status AS (
          SELECT u.market, u.code, u.daily_active,
                 EXISTS (
                   SELECT 1 FROM ${cache} c
                    WHERE c.market = u.market AND c.code = u.code${timeframeFilter}
                      AND ${validDailyCandleSql("c")} AND c.volume > 0
                      AND c.candle_date >= to_char(to_date(ml.latest_date, 'YYYYMMDD') - INTERVAL '7 days', 'YYYYMMDD')
                 ) AS should_be_active,
                 ml.latest_date
            FROM eligible_universe u JOIN market_latest ml ON ml.market = u.market
        )
        SELECT market, MAX(latest_date) AS latest_market_date, COUNT(*)::int AS eligible_count,
               COUNT(*) FILTER (WHERE daily_active)::int AS current_active_count,
               COUNT(*) FILTER (WHERE daily_active IS DISTINCT FROM should_be_active)::int AS mismatch_count,
               COUNT(*) FILTER (WHERE daily_active AND NOT should_be_active)::int AS active_without_recent_positive_volume,
               COUNT(*) FILTER (WHERE NOT daily_active AND should_be_active)::int AS inactive_with_recent_positive_volume
          FROM desired_status GROUP BY market ORDER BY market`, [market === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "AMS", "NYS"]]);
      return NextResponse.json({
        ok: true,
        market,
        checkedAt: new Date().toISOString(),
        auditOnly: true,
        rule: "latest market date minus 7 days; valid daily candle with volume > 0",
        markets: result.rows.map((row) => ({
          market: String(row.market),
          latestMarketDate: String(row.latest_market_date),
          eligibleCount: Number(row.eligible_count),
          currentActiveCount: Number(row.current_active_count),
          mismatchCount: Number(row.mismatch_count),
          activeWithoutRecentPositiveVolume: Number(row.active_without_recent_positive_volume),
          inactiveWithRecentPositiveVolume: Number(row.inactive_with_recent_positive_volume),
        })),
      }, { headers: { "cache-control": "no-store" } });
    } catch {
      return NextResponse.json({ ok: false, market, error: "DAILY_ACTIVITY_PARITY_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  if (searchParams.get("underfilledPredicatePlanOnly") === "true") {
    if (market !== "US") return NextResponse.json({ ok: false, error: "US_MARKET_REQUIRED" }, { status: 400, headers: { "cache-control": "no-store" } });
    const stages = [
      { stage: "timeframe_only", predicate: "c.timeframe = 'D'" },
      { stage: "date_format", predicate: "c.timeframe = 'D' AND c.candle_date ~ '^[0-9]{8}$'" },
      { stage: "basic_numeric", predicate: "c.timeframe = 'D' AND c.open > 0 AND c.high > 0 AND c.low > 0 AND c.close > 0 AND c.volume >= 0" },
      { stage: "calendar_valid", predicate: `c.timeframe = 'D' AND ${validCandleDatePredicate("c")}` },
      { stage: "finite_numeric", predicate: `c.timeframe = 'D' AND c.open > 0 AND c.high > 0 AND c.low > 0 AND c.close > 0 AND c.volume >= 0 AND c.open < 'Infinity'::numeric AND c.high < 'Infinity'::numeric AND c.low < 'Infinity'::numeric AND c.close < 'Infinity'::numeric AND c.volume < 'Infinity'::numeric` },
      { stage: "ohlc_consistency", predicate: "c.timeframe = 'D' AND c.high >= GREATEST(c.open, c.low, c.close) AND c.low <= LEAST(c.open, c.high, c.close)" },
      { stage: "full_valid", predicate: `c.timeframe = 'D' AND ${validDailyCandleSql("c")}` },
    ] as const;
    try {
      const estimates = await Promise.all(stages.map(async ({ stage, predicate }) => {
        const result = await getPool().query<{ "QUERY PLAN": unknown }>(`EXPLAIN (FORMAT JSON)
          SELECT c.market, c.code FROM us_instrument_universe_candles c WHERE ${predicate}`);
        const raw = result.rows[0]?.["QUERY PLAN"];
        const document = typeof raw === "string" ? JSON.parse(raw) : raw;
        const root = Array.isArray(document) ? (document[0] as Record<string, unknown> | undefined)?.Plan : undefined;
        let candleNode: Record<string, unknown> | undefined;
        const visit = (value: unknown) => {
          if (!value || typeof value !== "object" || Array.isArray(value)) return;
          const node = value as Record<string, unknown>;
          if (node["Relation Name"] === "us_instrument_universe_candles" && !candleNode) candleNode = node;
          if (Array.isArray(node.Plans)) node.Plans.forEach(visit);
        };
        visit(root);
        return {
          stage,
          nodeType: typeof candleNode?.["Node Type"] === "string" ? candleNode["Node Type"] : null,
          estimatedRows: Number.isFinite(Number(candleNode?.["Plan Rows"])) ? Number(candleNode?.["Plan Rows"]) : null,
          startupCost: Number.isFinite(Number(candleNode?.["Startup Cost"])) ? Number(candleNode?.["Startup Cost"]) : null,
          totalCost: Number.isFinite(Number(candleNode?.["Total Cost"])) ? Number(candleNode?.["Total Cost"]) : null,
        };
      }));
      return NextResponse.json({ ok: true, market, checkedAt: new Date().toISOString(), executed: false, explainAnalyze: false, estimates }, { headers: { "cache-control": "no-store" } });
    } catch {
      return NextResponse.json({ ok: false, market, error: "UNDERFILLED_PREDICATE_PLAN_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  if (searchParams.get("underfilledSampleAnalyzeOnly") === "true") {
    if (market !== "US") return NextResponse.json({ ok: false, error: "US_MARKET_REQUIRED" }, { status: 400, headers: { "cache-control": "no-store" } });
    const sampleSize = 25;
    const requestedPart = searchParams.get("underfilledSamplePart");
    const samplePart = requestedPart === "short_history" || requestedPart === "empty_payload" ? requestedPart : "combined";
    const sampleCandidate = searchParams.get("underfilledSampleCandidate") === "grouped" ? "grouped" : "correlated";
    let client: import("pg").PoolClient | null = null;
    let transactionOpen = false;
    try {
      client = await getPool().connect();
      await client.query("BEGIN READ ONLY");
      transactionOpen = true;
      await client.query("SET LOCAL statement_timeout = '15000ms'");
      const result = await client.query<{ "QUERY PLAN": unknown }>(`EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)
        ${sampleCandidate === "grouped"
          ? buildUsGroupedUnderfilledDailyWarmSampleQuery(sampleSize, samplePart)
          : buildUsUnderfilledDailyWarmSampleQuery(sampleSize, samplePart)}`);
      const raw = result.rows[0]?.["QUERY PLAN"];
      const document = typeof raw === "string" ? JSON.parse(raw) : raw;
      const entry = Array.isArray(document) ? document[0] as Record<string, unknown> | undefined : undefined;
      const root = entry?.Plan;
      const nodes: Array<Record<string, unknown>> = [];
      const visit = (value: unknown) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return;
        const node = value as Record<string, unknown>;
        const summary: Record<string, unknown> = {};
        for (const key of ["Node Type", "Relation Name", "Index Name"]) {
          const item = node[key];
          if (typeof item === "string" && /^[A-Za-z0-9_ -]{1,100}$/.test(item)) summary[key.replaceAll(" ", "")] = item;
        }
        for (const [source, target] of [["Plan Rows", "estimatedRows"], ["Actual Rows", "actualRows"], ["Actual Loops", "actualLoops"], ["Rows Removed by Filter", "rowsRemovedByFilter"], ["Shared Hit Blocks", "sharedHitBlocks"], ["Shared Read Blocks", "sharedReadBlocks"], ["Temp Read Blocks", "tempReadBlocks"], ["Temp Written Blocks", "tempWrittenBlocks"], ["Actual Total Time", "actualTotalTimeMs"]] as const) {
          const item = node[source];
          if (typeof item === "number" && Number.isFinite(item)) summary[target] = item;
        }
        if (Object.keys(summary).length) nodes.push(summary);
        if (Array.isArray(node.Plans)) node.Plans.forEach(visit);
      };
      visit(root);
      const executionTimeMs = typeof entry?.["Execution Time"] === "number" && Number.isFinite(entry["Execution Time"]) ? entry["Execution Time"] : null;
      await client.query("COMMIT");
      transactionOpen = false;
      return NextResponse.json({ ok: true, market, checkedAt: new Date().toISOString(), executed: true, sampleSize, samplePart, sampleCandidate, statementTimeoutMs: 15000, executionTimeMs, nodes }, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      if (transactionOpen && client) await client.query("ROLLBACK").catch(() => undefined);
      const rawCode = typeof error === "object" && error !== null && "code" in error ? (error as { code?: unknown }).code : undefined;
      const diagnosticErrorCode = typeof rawCode === "string" && /^[A-Z0-9_]{1,12}$/.test(rawCode) ? rawCode : undefined;
      console.error(`[API /debug/daily-cache-status] market=US bounded underfilled profile failed:`, error instanceof Error ? error.name : "unknown error", diagnosticErrorCode ?? "NO_SQLSTATE");
      return NextResponse.json({ ok: false, market, error: "UNDERFILLED_SAMPLE_ANALYZE_UNAVAILABLE", ...(diagnosticErrorCode ? { diagnosticErrorCode } : {}) }, { status: 503, headers: { "cache-control": "no-store" } });
    } finally {
      client?.release();
    }
  }
  if (searchParams.get("underfilledPlanOnly") === "true") {
    if (market !== "US") return NextResponse.json({ ok: false, error: "US_MARKET_REQUIRED" }, { status: 400, headers: { "cache-control": "no-store" } });
    const candidate = searchParams.get("underfilledPlanCandidate") === "grouped";
    try {
      const query = candidate ? buildUsGroupedUnderfilledDailyWarmQuery() : buildUsUnderfilledDailyWarmQuery();
      const result = await getPool().query<{ "QUERY PLAN": unknown }>(`EXPLAIN (FORMAT JSON) ${query}`);
      const raw = result.rows[0]?.["QUERY PLAN"];
      const document = typeof raw === "string" ? JSON.parse(raw) : raw;
      const root = Array.isArray(document) ? (document[0] as Record<string, unknown> | undefined)?.Plan : undefined;
      const nodes: Array<Record<string, unknown>> = [];
      const visit = (value: unknown) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return;
        const node = value as Record<string, unknown>;
        const compact: Record<string, unknown> = {};
        for (const key of ["Node Type", "Relation Name", "Index Name", "Join Type", "Strategy"]) {
          const item = node[key];
          if (typeof item === "string" && /^[A-Za-z0-9_ -]{1,100}$/.test(item)) compact[key.replaceAll(" ", "")] = item;
        }
        for (const key of ["Startup Cost", "Total Cost", "Plan Rows", "Plan Width"]) {
          const item = node[key];
          if (typeof item === "number" && Number.isFinite(item)) compact[key.replaceAll(" ", "")] = item;
        }
        if (Object.keys(compact).length) nodes.push(compact);
        if (Array.isArray(node["Plans"])) for (const child of node["Plans"] as unknown[]) visit(child);
      };
      visit(root);
      return NextResponse.json({
        ok: true,
        market,
        checkedAt: new Date().toISOString(),
        executed: false,
        explainAnalyze: false,
        candidate: candidate ? "grouped" : "correlated",
        root: nodes[0] ?? null,
        nodes,
      }, { headers: { "cache-control": "no-store" } });
    } catch {
      return NextResponse.json({ ok: false, market, error: "UNDERFILLED_PLAN_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  if (searchParams.get("exportActivityOnly") === "true") {
    try {
      const activity = await getPool().query<{
        visible_session_count: number;
        visible_active_session_count: number;
        query_hidden_session_count: number;
        active_exporter_queries: Array<{
          wait_event_type: string | null;
          wait_event: string | null;
          active_count: number;
          oldest_active_seconds: number;
          average_active_seconds: number;
        }> | string;
      }>(`WITH sessions AS (
            SELECT state, query, query_start, wait_event_type, wait_event
              FROM pg_stat_activity
             WHERE datname = current_database() AND pid <> pg_backend_pid()
          ), exporter_groups AS (
              SELECT wait_event_type, wait_event, COUNT(*)::int AS active_count,
                     MAX(EXTRACT(EPOCH FROM (NOW() - query_start)))::int AS oldest_active_seconds,
                     AVG(EXTRACT(EPOCH FROM (NOW() - query_start)))::int AS average_active_seconds
                FROM sessions
               WHERE state = 'active' AND query ILIKE $1
               GROUP BY wait_event_type, wait_event
          )
          SELECT (SELECT COUNT(*)::int FROM sessions) AS visible_session_count,
                 (SELECT COUNT(*) FILTER (WHERE state = 'active')::int FROM sessions) AS visible_active_session_count,
                 (SELECT COUNT(*) FILTER (WHERE query IS NULL)::int FROM sessions) AS query_hidden_session_count,
                 COALESCE((SELECT json_agg(json_build_object(
                   'wait_event_type', wait_event_type,
                   'wait_event', wait_event,
                   'active_count', active_count,
                   'oldest_active_seconds', oldest_active_seconds,
                   'average_active_seconds', average_active_seconds
                 )) FROM exporter_groups), '[]'::json) AS active_exporter_queries`,
      [`%public-daily-export-market: ${market.toLowerCase()}%`]);
      const activityRow = activity.rows[0];
      const exporterQueries = typeof activityRow?.active_exporter_queries === "string"
        ? JSON.parse(activityRow.active_exporter_queries)
        : activityRow?.active_exporter_queries ?? [];
      return NextResponse.json({
        ok: true,
        market,
        checkedAt: new Date().toISOString(),
        activityVisibility: {
          visibleSessionCount: Number(activityRow?.visible_session_count ?? 0),
          visibleActiveSessionCount: Number(activityRow?.visible_active_session_count ?? 0),
          queryHiddenSessionCount: Number(activityRow?.query_hidden_session_count ?? 0),
        },
        activeExporterQueries: exporterQueries.map((row: {
          wait_event_type: string | null;
          wait_event: string | null;
          active_count: number;
          oldest_active_seconds: number;
          average_active_seconds: number;
        }) => ({
          waitEventType: row.wait_event_type,
          waitEvent: row.wait_event,
          activeCount: Number(row.active_count),
          oldestActiveSeconds: Number(row.oldest_active_seconds),
          averageActiveSeconds: Number(row.average_active_seconds),
        })),
      }, { headers: { "cache-control": "no-store" } });
    } catch {
      return NextResponse.json({ ok: false, market, error: "EXPORT_ACTIVITY_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  if (searchParams.get("exportStorageOnly") === "true") {
    const candleTable = market === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
    try {
      const pool = getPool();
      const tableResult = await pool.query<Record<string, string | number>>(`SELECT pg_total_relation_size(c.oid)::bigint AS table_bytes,
                   pg_relation_size(c.oid)::bigint AS heap_bytes,
                   pg_indexes_size(c.oid)::bigint AS index_bytes,
                   COALESCE(s.n_live_tup, c.reltuples)::bigint AS estimated_live_rows,
                   s.n_live_tup::bigint AS live_rows_estimate,
                   c.reltuples::bigint AS catalog_rows_estimate,
                   s.last_analyze,
                   s.last_autoanalyze,
                   s.n_mod_since_analyze::bigint AS modifications_since_analyze,
                   s.analyze_count,
                   s.autoanalyze_count,
                   c.reloptions,
                   current_setting('autovacuum_analyze_threshold')::int AS default_analyze_threshold,
                   current_setting('autovacuum_analyze_scale_factor')::float8 AS default_analyze_scale_factor,
                   c.relpages::bigint AS heap_pages,
                   c.relallvisible::bigint AS all_visible_pages,
                   COALESCE(io.heap_blks_read, 0)::bigint AS heap_blocks_read,
                   COALESCE(io.heap_blks_hit, 0)::bigint AS heap_blocks_hit,
                   COALESCE(io.idx_blks_read, 0)::bigint AS index_blocks_read,
                   COALESCE(io.idx_blks_hit, 0)::bigint AS index_blocks_hit
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
              LEFT JOIN pg_statio_user_tables io ON io.relid = c.oid
             WHERE n.nspname = 'public' AND c.relname = $1 AND c.relkind = 'r'`, [candleTable]);
      const indexResult = await pool.query<{
        index_name: string;
        index_bytes: string | number;
        is_valid: boolean;
        is_ready: boolean;
        definition: string;
        predicate: string | null;
      }>(`SELECT ci.relname AS index_name,
                   pg_relation_size(ci.oid)::bigint AS index_bytes,
                   i.indisvalid AS is_valid,
                   i.indisready AS is_ready,
                   pg_get_indexdef(ci.oid) AS definition,
                   pg_get_expr(i.indpred, i.indrelid) AS predicate
              FROM pg_index i
              JOIN pg_class ct ON ct.oid = i.indrelid
              JOIN pg_class ci ON ci.oid = i.indexrelid
              JOIN pg_namespace n ON n.oid = ct.relnamespace
             WHERE n.nspname = 'public' AND ct.relname = $1
             ORDER BY pg_relation_size(ci.oid) DESC`, [candleTable]);
      const columnStatisticsResult = await pool.query<{
        column_name: string;
        statistics_target: number;
        null_fraction: number;
        distinct_estimate: number;
        average_width: number;
        correlation: number;
        most_common_value_count: number;
        histogram_bound_count: number;
      }>(`SELECT s.attname AS column_name,
                   a.attstattarget AS statistics_target,
                   s.null_frac::float8 AS null_fraction,
                   s.n_distinct::float8 AS distinct_estimate,
                   s.avg_width AS average_width,
                   s.correlation::float8 AS correlation,
                   COALESCE(array_length(s.most_common_vals, 1), 0)::int AS most_common_value_count,
                   COALESCE(array_length(s.histogram_bounds, 1), 0)::int AS histogram_bound_count
              FROM pg_stats s
              JOIN pg_attribute a ON a.attrelid = to_regclass('public.' || $1) AND a.attname = s.attname
             WHERE s.schemaname = 'public' AND s.tablename = $1
               AND s.attname::text = ANY($2::text[])
             ORDER BY array_position($2::text[], s.attname::text)`, [candleTable, ["market", "code", "timeframe", "candle_date"]]);
      const timeframeFrequencyResult = await pool.query<{ timeframe: string; frequency: number }>(`SELECT values_by_frequency.value::text AS timeframe,
                   frequencies.frequency::float8 AS frequency
              FROM pg_stats s
              CROSS JOIN LATERAL unnest(s.most_common_vals::text::text[]) WITH ORDINALITY AS values_by_frequency(value, ord)
              JOIN LATERAL unnest(s.most_common_freqs::text::float8[]) WITH ORDINALITY AS frequencies(frequency, ord)
                USING (ord)
             WHERE s.schemaname = 'public' AND s.tablename = $1 AND s.attname = 'timeframe'
             ORDER BY values_by_frequency.ord`, [candleTable]);
      const extensionResult = await pool.query<{ available: boolean }>(`SELECT to_regclass('pg_stat_statements') IS NOT NULL AS available`);
      let statementStatsStatus: "available" | "unavailable" | "permission_denied" = "unavailable";
      let statementStats: Array<Record<string, unknown>> = [];
      if (extensionResult.rows[0]?.available) {
        try {
          const stats = await pool.query<Record<string, string | number>>(`SELECT queryid, calls, rows, total_exec_time, mean_exec_time,
                     shared_blks_hit, shared_blks_read, temp_blks_read, temp_blks_written
                FROM pg_stat_statements
               WHERE query ILIKE $1
               ORDER BY total_exec_time DESC
               LIMIT 10`, [`%${candleTable}%`]);
          statementStats = stats.rows.map((row) => ({
            queryId: String(row.queryid),
            calls: Number(row.calls),
            rows: Number(row.rows),
            totalExecutionMs: Number(row.total_exec_time),
            meanExecutionMs: Number(row.mean_exec_time),
            sharedBlocksHit: Number(row.shared_blks_hit),
            sharedBlocksRead: Number(row.shared_blks_read),
            tempBlocksRead: Number(row.temp_blks_read),
            tempBlocksWritten: Number(row.temp_blks_written),
          }));
          statementStatsStatus = "available";
        } catch {
          statementStatsStatus = "permission_denied";
        }
      }
      const row = tableResult.rows[0];
      if (!row) return NextResponse.json({ ok: false, market, error: "EXPORT_STORAGE_METADATA_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
      const heapPages = Number(row.heap_pages);
      const allVisiblePages = Number(row.all_visible_pages);
      const relationOptions = Array.isArray(row.reloptions) ? row.reloptions.filter((value): value is string => typeof value === "string") : [];
      const relationOption = (name: string, fallback: unknown) => {
        const entry = relationOptions.find((value) => value.startsWith(`${name}=`));
        const parsed = entry ? Number(entry.slice(name.length + 1)) : Number(fallback);
        return Number.isFinite(parsed) ? parsed : null;
      };
      const autoAnalyzeThreshold = relationOption("autovacuum_analyze_threshold", row.default_analyze_threshold);
      const autoAnalyzeScaleFactor = relationOption("autovacuum_analyze_scale_factor", row.default_analyze_scale_factor);
      const estimatedLiveRows = Number(row.estimated_live_rows);
      const modificationsSinceAnalyze = row.modifications_since_analyze == null ? null : Number(row.modifications_since_analyze);
      return NextResponse.json({
        ok: true,
        market,
        tableName: candleTable,
        checkedAt: new Date().toISOString(),
        table: {
          totalBytes: Number(row.table_bytes),
          heapBytes: Number(row.heap_bytes),
          indexBytes: Number(row.index_bytes),
          estimatedLiveRows,
          liveRowsEstimate: row.live_rows_estimate == null ? null : Number(row.live_rows_estimate),
          catalogRowsEstimate: row.catalog_rows_estimate == null ? null : Number(row.catalog_rows_estimate),
          lastAnalyzeAt: row.last_analyze ?? null,
          lastAutoAnalyzeAt: row.last_autoanalyze ?? null,
          modificationsSinceAnalyze,
          modificationPercentSinceAnalyze: modificationsSinceAnalyze != null && estimatedLiveRows > 0
            ? Number((modificationsSinceAnalyze * 100 / estimatedLiveRows).toFixed(2))
            : null,
          analyzeCount: row.analyze_count == null ? null : Number(row.analyze_count),
          autoAnalyzeCount: row.autoanalyze_count == null ? null : Number(row.autoanalyze_count),
          autoAnalyzeThresholdRows: autoAnalyzeThreshold,
          autoAnalyzeScaleFactor,
          estimatedNextAutoAnalyzeRows: autoAnalyzeThreshold != null && autoAnalyzeScaleFactor != null
            ? Math.ceil(autoAnalyzeThreshold + estimatedLiveRows * autoAnalyzeScaleFactor)
            : null,
          heapPages,
          allVisiblePages,
          allVisiblePercent: heapPages > 0 ? Number((allVisiblePages * 100 / heapPages).toFixed(2)) : null,
          cumulativeHeapBlocksRead: Number(row.heap_blocks_read),
          cumulativeHeapBlocksHit: Number(row.heap_blocks_hit),
          cumulativeIndexBlocksRead: Number(row.index_blocks_read),
          cumulativeIndexBlocksHit: Number(row.index_blocks_hit),
        },
        indexes: indexResult.rows.map((index) => ({
          name: index.index_name,
          bytes: Number(index.index_bytes),
          valid: index.is_valid,
          ready: index.is_ready,
          definition: index.definition,
          predicate: index.predicate,
        })),
        columnStatistics: columnStatisticsResult.rows.map((stat) => ({
          column: stat.column_name,
          statisticsTarget: Number(stat.statistics_target),
          nullFraction: Number(stat.null_fraction),
          distinctEstimate: Number(stat.distinct_estimate),
          averageWidth: Number(stat.average_width),
          correlation: Number(stat.correlation),
          mostCommonValueCount: Number(stat.most_common_value_count),
          histogramBoundCount: Number(stat.histogram_bound_count),
        })),
        timeframeFrequencyEstimates: timeframeFrequencyResult.rows.flatMap((stat) => {
          const timeframe = String(stat.timeframe);
          const frequency = Number(stat.frequency);
          return ["D", "W", "M"].includes(timeframe) && Number.isFinite(frequency)
            ? [{ timeframe, frequency, estimatedRows: Math.round(estimatedLiveRows * frequency) }]
            : [];
        }),
        pgStatStatements: { status: statementStatsStatus, statements: statementStats },
      }, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      const rawCode = typeof error === "object" && error !== null && "code" in error ? (error as { code?: unknown }).code : undefined;
      const diagnosticErrorCode = typeof rawCode === "string" && /^[A-Z0-9_]{1,12}$/.test(rawCode) ? rawCode : undefined;
      const rawPosition = typeof error === "object" && error !== null && "position" in error ? Number((error as { position?: unknown }).position) : undefined;
      const diagnosticErrorPosition = rawPosition != null && Number.isSafeInteger(rawPosition) && rawPosition > 0 ? rawPosition : undefined;
      console.error(`[API /debug/daily-cache-status] market=${market} storage diagnostics failed:`, error instanceof Error ? error.name : "unknown error", diagnosticErrorCode ?? "NO_SQLSTATE");
      return NextResponse.json({ ok: false, market, error: "EXPORT_STORAGE_DIAGNOSTICS_UNAVAILABLE", ...(diagnosticErrorCode ? { diagnosticErrorCode } : {}), ...(diagnosticErrorPosition ? { diagnosticErrorPosition } : {}) }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  if (searchParams.get("exportUniverseAnalyzeOnly") === "true") {
    const universeTable = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
    const eligibility = market === "KR"
      ? "u.enabled=true AND u.instrument_type='COMMON_STOCK' AND u.is_etp=false AND u.is_warrant=false AND u.is_preferred=false"
      : `u.enabled=true AND u.instrument_type='COMMON_STOCK' AND u.is_etf=false AND u.is_warrant=false AND u.is_derivative=false AND u.is_dr=false AND u.is_leveraged=false AND u.is_inverse=false AND ${US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL_WITH_PREFILTER}`;
    try {
      const planResult = await getPool().query<{ "QUERY PLAN": unknown }>(`EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)
        SELECT u.market, u.code, u.name
          FROM ${universeTable} u
         WHERE ${eligibility}
         ORDER BY u.market, u.code`);
      return NextResponse.json({
        ok: true,
        market,
        checkedAt: new Date().toISOString(),
        executed: true,
        plan: planResult.rows[0]?.["QUERY PLAN"] ?? null,
      }, { headers: { "cache-control": "no-store" } });
    } catch {
      return NextResponse.json({ ok: false, market, error: "EXPORT_UNIVERSE_DIAGNOSTICS_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  if (searchParams.get("exportSummaryTransferProbe") === "true") {
    const universeTable = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
    const eligibility = market === "KR"
      ? "u.enabled=true AND u.instrument_type='COMMON_STOCK' AND u.is_etp=false AND u.is_warrant=false AND u.is_preferred=false"
      : `u.enabled=true AND u.instrument_type='COMMON_STOCK' AND u.is_etf=false AND u.is_warrant=false AND u.is_derivative=false AND u.is_dr=false AND u.is_leveraged=false AND u.is_inverse=false AND ${US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL_WITH_PREFILTER}`;
    const requestedFormat = searchParams.get("format");
    const format = requestedFormat === "full" ? "full" : requestedFormat === "compact" ? "compact" : "compact-v2";
    const probeInput = searchParams.get("probeInput") === "json" ? "json" : "jsonb";
    const recordsetFunction = probeInput === "json" ? "json_to_recordset" : "jsonb_to_recordset";
    const defaultTickerLimit = market === "US" ? (format === "full" ? 250 : 100) : 500;
    const requestedLimitText = searchParams.get("probeLimit");
    const tickerLimit = requestedLimitText === null ? defaultTickerLimit : Number(requestedLimitText);
    if (!Number.isSafeInteger(tickerLimit) || tickerLimit < 1 || tickerLimit > 1_000) {
      return NextResponse.json({ ok: false, market, error: "INVALID_EXPORT_TRANSFER_PROBE_LIMIT", maxLimit: 1_000 }, { status: 400, headers: { "cache-control": "no-store" } });
    }
    const candleColumn = format === "full" ? "full_candles" : "compact_candles";
    const candleSchema = format === "compact"
      ? ", 'candleEncoding', 'tuple-v1', 'candleFields', json_build_array('date', 'open', 'high', 'low', 'close', 'volume', 'tradingValue', 'fetchedAt')"
      : "";
    try {
      const pool = getPool();
      const keys = await pool.query<{ market: string; code: string; name: string }>(`
        SELECT u.market, u.code, u.name
          FROM ${universeTable} u
         WHERE ${eligibility}
         ORDER BY u.market, u.code
         LIMIT ${tickerLimit}`);
      if (keys.rows.length === 0) return NextResponse.json({ ok: false, market, error: "EXPORT_TRANSFER_PROBE_UNIVERSE_EMPTY" }, { status: 503, headers: { "cache-control": "no-store" } });
      const values = [JSON.stringify(keys.rows)];
      const getPayloadSql = (useOrdinality: boolean) => `
        /* public-daily-export-transfer-probe */
        WITH requested AS (
          SELECT market, code, name${useOrdinality ? ", input_order" : ""}
            FROM ${useOrdinality
              ? `ROWS FROM(${recordsetFunction}($1::${probeInput}) AS (market text, code text, name text)) WITH ORDINALITY AS item(market, code, name, input_order)`
              : `${recordsetFunction}($1::${probeInput}) AS item(market text, code text, name text)`}
        )
        SELECT r.market AS sort_market, r.code AS sort_code${useOrdinality ? ", r.input_order AS sort_order" : ""}, row_to_json(payload)::text AS item_json
          FROM requested r
          LEFT JOIN instrument_fundamental_snapshots f
            ON f.market = r.market AND f.code = r.code
          LEFT JOIN public_daily_export_candle_summaries d
            ON d.market = r.market AND d.code = r.code
          CROSS JOIN LATERAL (
            SELECT json_build_object('market', r.market, 'code', r.code, 'name', r.name) AS ticker,
                   json_build_object(
                     'value', CASE WHEN f.market_cap > 0 AND f.market_cap < '1.7976931348623157e308'::double precision THEN f.market_cap ELSE NULL END,
                     'currency', COALESCE(NULLIF(f.currency, ''), CASE WHEN r.market IN ('KOSPI', 'KOSDAQ') THEN 'KRW' ELSE 'USD' END),
                     'observedAt', CASE WHEN f.observed_at IS NULL THEN NULL ELSE to_char(f.observed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
                     'fetchedAt', CASE WHEN f.fetched_at IS NULL THEN NULL ELSE to_char(f.fetched_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
                   ) AS "marketCap",
                   json_build_object(
                     'candles', COALESCE(d.${candleColumn}, '[]'::json)${candleSchema},
                     'metadata', json_build_object(
                       'latestCandleDate', d.latest_candle_date,
                       'dataUpdatedAt', CASE WHEN d.data_updated_at IS NULL THEN NULL ELSE to_char(d.data_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
                       'returnedCount', COALESCE(d.returned_count, 0)::int
                     )
                   ) AS daily
          ) payload
         `;
      const payloadSql = getPayloadSql(false);
      const ordinalPayloadSql = getPayloadSql(true);
      const aggregateSql = `SELECT COALESCE(string_agg(item_json, ',' ORDER BY sort_market, sort_code), '') AS items_json FROM (${payloadSql}) exported`;
      const ordinalAggregateSql = `SELECT COALESCE(string_agg(item_json, ',' ORDER BY sort_order), '') AS items_json FROM (${ordinalPayloadSql}) exported`;
      const rowsSql = `SELECT item_json FROM (${payloadSql}) exported ORDER BY sort_market, sort_code`;
      const order = searchParams.get("probeOrder") === "rows-first" ? "rows-first" : "aggregate-first";
      const cursorMode = searchParams.get("probeMode") === "cursor";
      const readAggregate = async () => {
        const startedAt = performance.now();
        const result = await pool.query<{ items_json: string }>(aggregateSql, values);
        return { durationMs: performance.now() - startedAt, json: result.rows[0]?.items_json ?? "" };
      };
      const readOrdinalAggregate = async () => {
        const startedAt = performance.now();
        const result = await pool.query<{ items_json: string }>(ordinalAggregateSql, values);
        return { durationMs: performance.now() - startedAt, json: result.rows[0]?.items_json ?? "" };
      };
      const readRows = async () => {
        const startedAt = performance.now();
        const result = await pool.query<{ item_json: string }>(rowsSql, values);
        return { durationMs: performance.now() - startedAt, rowCount: result.rows.length, json: result.rows.map((row) => row.item_json).join(",") };
      };
      const readCursor = async () => {
        const startedAt = performance.now();
        const client = await pool.connect();
        let cursor: Cursor<{ sort_market: string; sort_code: string; item_json: string }> | null = null;
        let releaseError: Error | undefined;
        let firstRowMs: number | null = null;
        let rowCount = 0;
        const outputParts: string[] = [];
        try {
          cursor = client.query(new Cursor<{ sort_market: string; sort_code: string; item_json: string }>(rowsSql, values));
          const firstRows = await cursor.read(1);
          firstRowMs = firstRows.length > 0 ? performance.now() - startedAt : null;
          for (const row of firstRows) {
            outputParts.push(row.item_json);
            rowCount += 1;
          }
          while (true) {
            const rows = await cursor.read(50);
            if (rows.length === 0) break;
            for (const row of rows) {
              outputParts.push(row.item_json);
              rowCount += 1;
            }
          }
        } catch (error) {
          releaseError = error instanceof Error ? error : new Error("PUBLIC_DAILY_EXPORT_CURSOR_PROBE_FAILED");
          throw error;
        } finally {
          if (cursor) {
            try {
              await cursor.close();
            } catch (error) {
              releaseError ??= error instanceof Error ? error : new Error("PUBLIC_DAILY_EXPORT_CURSOR_CLOSE_FAILED");
            }
          }
          client.release(releaseError);
        }
        return { firstRowMs, durationMs: performance.now() - startedAt, rowCount, json: outputParts.join(",") };
      };
      if (cursorMode) {
        const cursorFirst = searchParams.get("probeOrder") === "cursor-first";
        const pair = cursorFirst
          ? await (async () => { const cursor = await readCursor(); const aggregate = await readAggregate(); return { cursor, aggregate }; })()
          : await (async () => { const aggregate = await readAggregate(); const cursor = await readCursor(); return { aggregate, cursor }; })();
        return NextResponse.json({
          ok: true,
          market,
          format,
          input: probeInput,
          checkedAt: new Date().toISOString(),
          executed: true,
          probeMode: "cursor",
          order: cursorFirst ? "cursor-first" : "aggregate-first",
          tickerCount: keys.rows.length,
          aggregate: { durationMs: Number(pair.aggregate.durationMs.toFixed(2)), utf16CodeUnits: pair.aggregate.json.length },
          cursor: {
            firstRowMs: pair.cursor.firstRowMs === null ? null : Number(pair.cursor.firstRowMs.toFixed(2)),
            durationMs: Number(pair.cursor.durationMs.toFixed(2)),
            rowCount: pair.cursor.rowCount,
            utf16CodeUnits: pair.cursor.json.length,
          },
          outputEquivalent: pair.aggregate.json === pair.cursor.json,
        }, { headers: { "cache-control": "no-store" } });
      }
      if (searchParams.get("probeMode") === "ordinal") {
        const ordinalFirst = searchParams.get("probeOrder") === "ordinal-first";
        const pair = ordinalFirst
          ? await (async () => { const ordinal = await readOrdinalAggregate(); const aggregate = await readAggregate(); return { ordinal, aggregate }; })()
          : await (async () => { const aggregate = await readAggregate(); const ordinal = await readOrdinalAggregate(); return { aggregate, ordinal }; })();
        return NextResponse.json({
          ok: true,
          market,
          format,
          input: probeInput,
          checkedAt: new Date().toISOString(),
          executed: true,
          probeMode: "ordinal",
          order: ordinalFirst ? "ordinal-first" : "aggregate-first",
          tickerCount: keys.rows.length,
          aggregate: { durationMs: Number(pair.aggregate.durationMs.toFixed(2)), utf16CodeUnits: pair.aggregate.json.length },
          ordinal: { durationMs: Number(pair.ordinal.durationMs.toFixed(2)), utf16CodeUnits: pair.ordinal.json.length },
          outputEquivalent: pair.aggregate.json === pair.ordinal.json,
        }, { headers: { "cache-control": "no-store" } });
      }
      const aggregateResult = order === "rows-first" ? await (async () => { const rows = await readRows(); const aggregate = await readAggregate(); return { rows, aggregate }; })() : await (async () => { const aggregate = await readAggregate(); const rows = await readRows(); return { aggregate, rows }; })();
      const aggregateJson = aggregateResult.aggregate.json;
      const rowJson = aggregateResult.rows.json;
      return NextResponse.json({
        ok: true,
        market,
        format,
        input: probeInput,
        checkedAt: new Date().toISOString(),
        executed: true,
        order,
        tickerCount: keys.rows.length,
        aggregate: { durationMs: Number(aggregateResult.aggregate.durationMs.toFixed(2)), utf16CodeUnits: aggregateJson.length },
        rows: { durationMs: Number(aggregateResult.rows.durationMs.toFixed(2)), rowCount: aggregateResult.rows.rowCount, utf16CodeUnits: rowJson.length },
        outputEquivalent: aggregateJson === rowJson,
      }, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      const rawCode = error && typeof error === "object" && "code" in error
        ? (error as { code?: unknown }).code
        : undefined;
      const rawPosition = error && typeof error === "object" && "position" in error
        ? Number((error as { position?: unknown }).position)
        : Number.NaN;
      const diagnosticErrorCode = typeof rawCode === "string" && /^[A-Z0-9_]{1,12}$/.test(rawCode) ? rawCode : undefined;
      const diagnosticErrorPosition = Number.isSafeInteger(rawPosition) && rawPosition > 0 ? rawPosition : undefined;
      return NextResponse.json({ ok: false, market, error: "EXPORT_TRANSFER_PROBE_UNAVAILABLE", ...(diagnosticErrorCode ? { diagnosticErrorCode } : {}), ...(diagnosticErrorPosition ? { diagnosticErrorPosition } : {}) }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  if (searchParams.get("exportSummaryPlanOnly") === "true" || searchParams.get("exportSummaryAnalyzeOnly") === "true" || searchParams.get("exportSummaryAnalyzeBatchOnly") === "true") {
    const analyzeBatch = searchParams.get("exportSummaryAnalyzeBatchOnly") === "true";
    const analyze = analyzeBatch || searchParams.get("exportSummaryAnalyzeOnly") === "true";
    const tickerLimit = analyzeBatch ? 1_000 : analyze ? 100 : 1_000;
    const useArrayInput = searchParams.get("exportSummaryInput") === "arrays";
    const useLateralSummary = searchParams.get("exportSummaryLookup") === "lateral";
    const universeTable = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
    const eligibility = market === "KR"
      ? "u.enabled=true AND u.instrument_type='COMMON_STOCK' AND u.is_etp=false AND u.is_warrant=false AND u.is_preferred=false"
      : `u.enabled=true AND u.instrument_type='COMMON_STOCK' AND u.is_etf=false AND u.is_warrant=false AND u.is_derivative=false AND u.is_dr=false AND u.is_leveraged=false AND u.is_inverse=false AND ${US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL_WITH_PREFILTER}`;
    const format = searchParams.get("format") === "full" ? "full" : "compact";
    const candleColumn = format === "compact" ? "compact_candles" : "full_candles";
    const candleSchema = format === "compact"
      ? ", 'candleEncoding', 'tuple-v1', 'candleFields', json_build_array('date', 'open', 'high', 'low', 'close', 'volume', 'tradingValue', 'fetchedAt')"
      : "";
    try {
      const pool = getPool();
      const keys = await pool.query<{ market: string; code: string; name: string }>(`
        SELECT u.market, u.code, u.name
          FROM ${universeTable} u
         WHERE ${eligibility}
         ORDER BY u.market, u.code
         LIMIT ${tickerLimit}`);
      if (keys.rows.length === 0) return NextResponse.json({ ok: false, market, error: "EXPORT_SUMMARY_UNIVERSE_EMPTY" }, { status: 503, headers: { "cache-control": "no-store" } });
      const requestedRowsSql = useArrayInput
        ? "SELECT market, code, name FROM unnest($1::text[], $2::text[], $3::text[]) AS item(market, code, name)"
        : "SELECT market, code, name FROM jsonb_to_recordset($1::jsonb) AS item(market text, code text, name text)";
      const requestedValues = useArrayInput
        ? [keys.rows.map((row) => row.market), keys.rows.map((row) => row.code), keys.rows.map((row) => row.name)]
        : [JSON.stringify(keys.rows)];
      const summaryJoinSql = useLateralSummary
        ? `LEFT JOIN LATERAL (
            SELECT summary.market, summary.code, summary.compact_candles, summary.full_candles,
                   summary.latest_candle_date, summary.data_updated_at, summary.returned_count
              FROM public_daily_export_candle_summaries summary
             WHERE summary.market = r.market AND summary.code = r.code
             LIMIT 1
          ) d ON TRUE`
        : `LEFT JOIN public_daily_export_candle_summaries d
            ON d.market = r.market AND d.code = r.code`;
      const explainOptions = analyze ? "ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON" : "FORMAT JSON";
      const planResult = await pool.query<{ "QUERY PLAN": unknown }>(`EXPLAIN (${explainOptions})
        /* public-daily-export-market: ${market.toLowerCase()} */
        WITH requested AS (
          ${requestedRowsSql}
        )
        SELECT '[' || COALESCE(string_agg(row_to_json(payload)::text, ',' ORDER BY r.market, r.code), '') || ']' AS items_json
          FROM requested r
          LEFT JOIN instrument_fundamental_snapshots f
            ON f.market = r.market AND f.code = r.code
          ${summaryJoinSql}
          CROSS JOIN LATERAL (
            SELECT json_build_object('market', r.market, 'code', r.code, 'name', r.name) AS ticker,
                   json_build_object(
                     'value', CASE WHEN f.market_cap > 0 AND f.market_cap < '1.7976931348623157e308'::double precision THEN f.market_cap ELSE NULL END,
                     'currency', COALESCE(NULLIF(f.currency, ''), CASE WHEN r.market IN ('KOSPI', 'KOSDAQ') THEN 'KRW' ELSE 'USD' END),
                     'observedAt', CASE WHEN f.observed_at IS NULL THEN NULL ELSE to_char(f.observed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
                     'fetchedAt', CASE WHEN f.fetched_at IS NULL THEN NULL ELSE to_char(f.fetched_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
                   ) AS "marketCap",
                   json_build_object(
                     'candles', COALESCE(d.${candleColumn}, '[]'::json)${candleSchema},
                     'metadata', json_build_object(
                       'latestCandleDate', d.latest_candle_date,
                       'dataUpdatedAt', CASE WHEN d.data_updated_at IS NULL THEN NULL ELSE to_char(d.data_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
                       'returnedCount', COALESCE(d.returned_count, 0)::int
                     )
                   ) AS daily
          ) payload`, requestedValues);
      return NextResponse.json({ ok: true, market, format, input: useArrayInput ? "arrays" : "jsonb", summaryLookup: useLateralSummary ? "lateral" : "join", checkedAt: new Date().toISOString(), plannedTickerCount: keys.rows.length, executed: analyze, plan: planResult.rows[0]?.["QUERY PLAN"] ?? null }, { headers: { "cache-control": "no-store" } });
    } catch {
      return NextResponse.json({ ok: false, market, error: "EXPORT_SUMMARY_DIAGNOSTICS_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  if (searchParams.get("exportPlanOnly") === "true" || searchParams.get("exportAnalyzeOnly") === "true") {
    const analyze = searchParams.get("exportAnalyzeOnly") === "true";
    const tickerLimit = analyze ? 100 : 1_000;
    const universeTable = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
    const candleTable = market === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
    const eligibility = market === "KR"
      ? "u.enabled=true AND u.instrument_type='COMMON_STOCK' AND u.is_etp=false AND u.is_warrant=false AND u.is_preferred=false"
      : `u.enabled=true AND u.instrument_type='COMMON_STOCK' AND u.is_etf=false AND u.is_warrant=false AND u.is_derivative=false AND u.is_dr=false AND u.is_leveraged=false AND u.is_inverse=false AND ${US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL}`;
    try {
      const pool = getPool();
      const keys = await pool.query<{ market: string; code: string; name: string; has_trading_value: boolean }>(`
        SELECT u.market, u.code, u.name,
               EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.${candleTable}'::regclass AND a.attname = 'trading_value' AND NOT a.attisdropped) AS has_trading_value
          FROM ${universeTable} u
         WHERE ${eligibility}
         ORDER BY u.market, u.code
         LIMIT ${tickerLimit}`);
      if (keys.rows.length === 0) return NextResponse.json({ ok: false, market, error: "EXPORT_PLAN_UNIVERSE_EMPTY" }, { status: 503, headers: { "cache-control": "no-store" } });
      const tradingValueExpression = keys.rows[0].has_trading_value
        ? market === "KR"
          ? `CASE WHEN c.trading_value > '-Infinity' AND c.trading_value < 'Infinity' THEN c.trading_value::double precision ELSE c.close * c.volume END`
          : `CASE WHEN c.trading_value::text ~ '^[+-]?[0-9]+([.][0-9]+)?([eE][+-]?[0-9]+)?$' THEN c.trading_value::double precision ELSE c.close * c.volume END`
        : "c.close * c.volume";
      const explainOptions = analyze ? "ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON" : "FORMAT JSON";
      const planResult = await pool.query<{ "QUERY PLAN": unknown }>(`EXPLAIN (${explainOptions})
        /* public-daily-export-market: ${market.toLowerCase()} */
        SELECT r.market, r.code,
               (SELECT json_agg(json_build_array(recent.candle_date, recent.open, recent.high, recent.low, recent.close, recent.volume, recent.trading_value, recent.fetched_at) ORDER BY recent.candle_date ASC)
                  FROM (
                    SELECT c.candle_date, c.open, c.high, c.low, c.close, c.volume,
                           ${tradingValueExpression} AS trading_value, c.fetched_at
                      FROM ${candleTable} c
                     WHERE c.market = r.market AND c.code = r.code AND c.timeframe = 'D'
                       AND ${validDailyCandleSql("c")}
                     ORDER BY c.candle_date DESC
                     LIMIT 20
                  ) recent) AS candles
          FROM jsonb_to_recordset($1::jsonb) AS r(market text, code text, name text)
         ORDER BY r.market, r.code`, [JSON.stringify(keys.rows.map(({ market: keyMarket, code, name }) => ({ market: keyMarket, code, name })))]);
      return NextResponse.json({ ok: true, market, checkedAt: new Date().toISOString(), plannedTickerCount: keys.rows.length, executed: analyze, plan: planResult.rows[0]?.["QUERY PLAN"] ?? null }, { headers: { "cache-control": "no-store" } });
    } catch {
      return NextResponse.json({ ok: false, market, error: "EXPORT_PLAN_DIAGNOSTICS_UNAVAILABLE" }, { status: 503, headers: { "cache-control": "no-store" } });
    }
  }
  const includeServerLogs = searchParams.get("includeServerLogs") === "true";
  const serverJournalOptions = includeServerLogs ? parseServerJournalOptions(searchParams) : null;
  if (includeServerLogs && serverJournalOptions == null) {
    return NextResponse.json({ ok: false, error: "INVALID_SERVER_LOG_QUERY", supportedUnits: SERVER_JOURNAL_UNITS, logMinutesRange: [1, 1440], logLimitRange: [1, 100] }, { status: 400, headers: { "cache-control": "no-store" } });
  }
  if (searchParams.get("logsOnly") === "true") {
    if (!serverJournalOptions) return NextResponse.json({ ok: false, error: "SERVER_LOG_QUERY_REQUIRED" }, { status: 400, headers: { "cache-control": "no-store" } });
    const serverLogs = await readServerJournal(serverJournalOptions);
    return NextResponse.json({ ok: true, market, checkedAt: new Date().toISOString(), serverLogs }, { headers: { "cache-control": "no-store" } });
  }
  const serverLogsPromise = serverJournalOptions
    ? readServerJournal(serverJournalOptions).catch(() => undefined)
    : undefined;
  try {
    const [settings, globalGateEnabled, debugWebhookConfigured, coverage, recentDates, retries, failures, runs, refreshLock, workerLock] = await Promise.all([
      loadFeatureModuleSettings(config.module),
      isDailyCandleAutomationEnabled(),
      loadFeatureDiscordDebugWebhook(config.module).then(Boolean),
      getPool().query(`WITH eligible AS (
          SELECT u.market, u.code, COALESCE(u.daily_active, false) AS daily_active FROM ${config.universe} u WHERE ${config.predicate}
      ), market_latest AS (
        SELECT c.market, MAX(c.candle_date) AS latest_date FROM ${config.cache} c
         WHERE ${validDailyCandleSql("c")} GROUP BY c.market
      )
      SELECT e.market, COUNT(*)::int AS eligible_count, COUNT(c.code)::int AS cached_count,
             COUNT(*) FILTER (WHERE e.daily_active)::int AS daily_active_count,
             COUNT(*) FILTER (WHERE c.candle_date = ml.latest_date)::int AS latest_date_count,
             COUNT(*) FILTER (WHERE c.code IS NULL OR c.candle_date < ml.latest_date)::int AS behind_latest_count,
             ml.latest_date AS latest_market_date, MAX(c.fetched_at) AS latest_fetched_at,
             MIN(c.fetched_at) AS oldest_current_latest_fetched_at
        FROM eligible e
        LEFT JOIN ${config.cache} c ON c.market = e.market AND c.code = e.code AND ${validDailyCandleSql("c")}
        LEFT JOIN market_latest ml ON ml.market = e.market
       GROUP BY e.market, ml.latest_date ORDER BY e.market`),
      getPool().query(`SELECT market, candle_date, COUNT(*)::int AS candle_count, MAX(fetched_at) AS latest_fetched_at
        FROM ${config.cache} c WHERE ${validDailyCandleSql("c")}
          AND candle_date >= to_char((NOW() AT TIME ZONE 'UTC') - INTERVAL '14 days', 'YYYYMMDD')
        GROUP BY market, candle_date ORDER BY market, candle_date DESC`),
      getPool().query(`SELECT market, timeframe, status, COUNT(*)::int AS count,
          MAX(attempts)::int AS max_attempts, MIN(next_attempt_at) AS next_attempt_at,
          MAX(updated_at) AS latest_updated_at
        FROM instrument_candle_cache_retries WHERE market IN (${market === "KR" ? "'KOSPI','KOSDAQ'" : "'NAS','NYS','AMS'"})
        GROUP BY market, timeframe, status ORDER BY market, timeframe, status`),
      getPool().query(`SELECT market, timeframe,
          CASE WHEN error ~* 'KIS API failed \\(4[0-9]{2}\\)' THEN 'KIS_HTTP_4XX'
               WHEN error ~* 'KIS API failed \\(5[0-9]{2}\\)' THEN 'KIS_HTTP_5XX'
               WHEN error ~* 'KIS returned no candles' THEN 'KIS_EMPTY_RESPONSE'
               WHEN error ~* 'KIS access token unavailable' THEN 'KIS_TOKEN_UNAVAILABLE'
               WHEN error ~* 'KIS returned candles but no valid rows were saved' THEN 'INVALID_CANDLE_DATA'
               WHEN error ~* '(duplicate key|violates .* constraint|connection terminated|connection refused|database is unavailable)' THEN 'DATABASE_WRITE'
               WHEN error ~* '(timeout|timed out|ETIMEDOUT)' THEN 'TIMEOUT'
               WHEN error ~* '(401|403|AUTH|token)' THEN 'AUTH_OR_PERMISSION'
               WHEN error ~* '(429|rate limit|EGW00201)' THEN 'RATE_LIMIT'
               WHEN error ~* '(5[0-9][0-9]|ECONN|network|fetch failed)' THEN 'TRANSPORT_OR_UPSTREAM'
               WHEN error ~* '(no valid rows|no usable|discarded)' THEN 'NO_VALID_CANDLES'
               ELSE 'OTHER' END AS error_class,
          COUNT(*)::int AS count, MAX(observed_at) AS latest_observed_at
        FROM instrument_candle_cache_failures
        WHERE observed_at >= NOW() - INTERVAL '24 hours'
          AND market IN (${market === "KR" ? "'KOSPI','KOSDAQ'" : "'NAS','NYS','AMS'"})
        GROUP BY market, timeframe, error_class ORDER BY market, count DESC`),
      getPool().query(`SELECT id, status, started_at, finished_at, duration_ms, trigger_type, market, timeframe, job_type, retry_count, summary, error_message
        FROM automation_runs WHERE module_key = $1 ORDER BY started_at DESC LIMIT 20`, [config.module]),
      readAdvisoryLockStatus(`public-daily-cache-refresh:${config.module}`),
      readAdvisoryLockStatus(market === "KR" ? "kr-daily-cache-worker" : "us-daily-cache-worker"),
    ]);

    let sourceProbe: Array<Record<string, unknown>> | undefined;
    const serverLogs = serverLogsPromise ? await serverLogsPromise : undefined;
    if (searchParams.get("probeSource") === "true") {
      const exchangeMarkets = market === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"];
      sourceProbe = await Promise.all(exchangeMarkets.map(async (exchange) => {
        const anchors = await getPool().query<{ market: string; code: string; cache_latest_date: string | null }>(
          `SELECT u.market, u.code, latest.candle_date AS cache_latest_date
             FROM ${config.universe} u
             LEFT JOIN ${config.cache} latest ON latest.market=u.market AND latest.code=u.code AND ${validDailyCandleSql("latest")}
            WHERE u.market=$1 AND ${config.predicate}
            ORDER BY COALESCE(latest.volume, 0) DESC, u.code
            LIMIT 3`,
          [exchange],
        );
        const attempts: Array<Record<string, unknown>> = [];
        let sourceLatestDate: string | null = null;
        for (const anchor of anchors.rows) {
          try {
            const response = market === "KR"
              ? await fetchKrDailyPrice({ code: anchor.code, timeframe: "D" })
              : await fetchUsDailyPrice({ code: anchor.code, market: exchange, timeframe: "D" });
            const latestDate = response?.ok
              ? response.candles.reduce<string | null>((latest, candle) => !latest || candle.date > latest ? candle.date : latest, null)
              : null;
            attempts.push({ code: anchor.code, httpStatus: response?.status ?? null, sourceLatestDate: latestDate, rtCd: response?.diagnostics?.rtCd ?? null, msgCd: response?.diagnostics?.msgCd ?? null });
            if (latestDate) { sourceLatestDate = latestDate; break; }
          } catch (error) {
            attempts.push({ code: anchor.code, sourceLatestDate: null, errorName: error instanceof Error ? error.name : "UnknownError" });
          }
        }
        const cachedLatestDate = coverage.rows.find((row) => String(row.market) === exchange)?.latest_market_date;
        return { market: exchange, sourceLatestDate, cachedLatestDate: cachedLatestDate == null ? null : String(cachedLatestDate), cacheBehindSource: Boolean(sourceLatestDate && cachedLatestDate && String(cachedLatestDate) < sourceLatestDate), attempts };
      }));
    }
    const now = new Date();
    return NextResponse.json({
      ok: true,
      market,
      checkedAt: now.toISOString(),
      automation: {
        module: config.module,
        globalGateEnabled,
        enabled: settings.enabled,
        debugWebhookConfigured,
        withinConfiguredSchedule: isWithinSchedule(settings, now),
        schedule: { startTime: settings.startTime, endTime: settings.endTime, activeDays: settings.activeDays, intervalSeconds: settings.intervalSeconds ?? null },
      },
      locks: { refresh: refreshLock, worker: workerLock },
      coverage: coverage.rows.map((row) => ({
        market: String(row.market), eligibleCount: Number(row.eligible_count), dailyActiveCount: Number(row.daily_active_count), dailyInactiveCount: Math.max(0, Number(row.eligible_count) - Number(row.daily_active_count)), cachedCount: Number(row.cached_count),
        latestDateCount: Number(row.latest_date_count), behindLatestCount: Number(row.behind_latest_count),
        latestMarketDate: row.latest_market_date == null ? null : String(row.latest_market_date),
        latestFetchedAt: row.latest_fetched_at == null ? null : new Date(row.latest_fetched_at).toISOString(),
        oldestCurrentLatestFetchedAt: row.oldest_current_latest_fetched_at == null ? null : new Date(row.oldest_current_latest_fetched_at).toISOString(),
      })),
      recentDailyDates: recentDates.rows.map((row) => ({ market: String(row.market), date: String(row.candle_date), candleCount: Number(row.candle_count), latestFetchedAt: row.latest_fetched_at == null ? null : new Date(row.latest_fetched_at).toISOString() })),
      retries: retries.rows.map((row) => ({ market: String(row.market), timeframe: String(row.timeframe), status: String(row.status), count: Number(row.count), maxAttempts: Number(row.max_attempts), nextAttemptAt: row.next_attempt_at == null ? null : new Date(row.next_attempt_at).toISOString(), latestUpdatedAt: row.latest_updated_at == null ? null : new Date(row.latest_updated_at).toISOString() })),
      failuresLast24Hours: failures.rows.map((row) => ({ market: String(row.market), timeframe: String(row.timeframe), errorClass: String(row.error_class), count: Number(row.count), latestObservedAt: row.latest_observed_at == null ? null : new Date(row.latest_observed_at).toISOString() })),
      recentRuns: runs.rows.map((row) => ({
        id: Number(row.id), status: String(row.status), startedAt: new Date(row.started_at).toISOString(),
        finishedAt: row.finished_at == null ? null : new Date(row.finished_at).toISOString(),
        durationMs: row.duration_ms == null ? null : Number(row.duration_ms), triggerType: String(row.trigger_type),
        market: row.market, timeframe: row.timeframe, jobType: row.job_type, retryCount: Number(row.retry_count ?? 0),
        summary: compactRunSummary(row.summary, row.error_message),
      })),
      ...(sourceProbe ? { sourceProbe } : {}),
      ...(serverLogs ? { serverLogs } : {}),
      notes: ["기본 진단은 DB 상태와 실행 이력만 읽습니다.", "probeSource=true이면 인증된 요청당 거래소별 최대 3개 종목의 KIS 일봉 GET을 실행합니다. DB 기록은 변경하지 않으며 원문 응답·자격증명·webhook URL은 반환하지 않습니다."],
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error(`[API /debug/daily-cache-status] market=${market} diagnostic query failed:`, error instanceof Error ? error.name : "unknown error");
    const serverLogs = serverLogsPromise ? await serverLogsPromise : undefined;
    return NextResponse.json({ ok: false, market, error: "DAILY_CACHE_DIAGNOSTICS_UNAVAILABLE", ...(serverLogs ? { serverLogs } : {}) }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
