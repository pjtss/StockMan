import { EXCLUDED_US_OFFICIAL_NAME, loadStoredUsInstrumentScopes } from "@/lib/us-top-rising-universe";
import { fetchUsDailyPrice } from "@/lib/kis-us-daily-price";
import { saveUsDailyCandles } from "@/lib/us-daily-price-cache";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { recordCandleCacheFailure } from "@/lib/candle-cache-failure-history";
import { indexCandleCacheRetries, loadDueCandleCacheRetries, markCandleCacheRetrySuccess } from "@/lib/candle-cache-retry";
import { refreshDailyBollingerCaches, refreshDailyGoldenCrossCache } from "@/lib/daily-cache-followup";
import { withAutomationLock } from "@/lib/automation-lock";
import { validDailyCandleSql } from "@/lib/candle-sql-quality";
import { commonStockEligibilitySql } from "@/lib/instrument-eligibility";
import { syncDailyActivityStatusBestEffort } from "@/lib/daily-activity-status";
import { runBoundedProducerConsumer } from "@/lib/bounded-producer-consumer";

export function buildUsWarmEligibilitySql(alias = "u", requireDailyActive = false) {
  return commonStockEligibilitySql("US", alias, { requireDailyActive });
}

function usDailyPayloadEligibilityFingerprintSql(alias: "u") {
  return `md5(jsonb_build_array(${alias}.name, ${alias}.english_name,
    ${alias}.instrument_type, ${alias}.security_type, ${alias}.etp_type, ${alias}.is_etf,
    ${alias}.is_leveraged, ${alias}.is_inverse, ${alias}.is_warrant, ${alias}.is_derivative, ${alias}.is_dr)::text)`;
}

function buildUsUnderfilledClauses(alias: "u") {
  const candleEligibility = `c.market = ${alias}.market AND c.code = ${alias}.code AND c.timeframe = 'D'
            AND ${validDailyCandleSql("c")}`;
  return {
    shortHistory: `NOT EXISTS (
          SELECT 1 FROM us_instrument_universe_candles c
          WHERE ${candleEligibility}
          LIMIT 1 OFFSET 34
        )`,
    emptyRawPayload: `EXISTS (
          SELECT 1 FROM us_instrument_universe_candles c
          WHERE ${candleEligibility}
            AND COALESCE(c.raw_payload, '') = ''
            AND NOT EXISTS (
              SELECT 1 FROM us_daily_payload_backfill_state s
              WHERE s.market = u.market AND s.code = u.code
                AND s.eligibility_fingerprint = ${usDailyPayloadEligibilityFingerprintSql("u")}
            )
          LIMIT 1
        )`,
  };
}

function buildUsUnderfilledEligibilitySql(alias: "u") {
  const clauses = buildUsUnderfilledClauses(alias);
  return `(${clauses.shortHistory} OR ${clauses.emptyRawPayload})`;
}

/** Shared by the worker and protected diagnostics so EXPLAIN matches the production underfilled scan. */
export function buildUsUnderfilledDailyWarmQuery() {
  return `SELECT u.market, u.code
    FROM us_common_stock_universe u
    WHERE ${buildUsWarmEligibilitySql("u")}
      AND ${buildUsUnderfilledEligibilitySql("u")}`;
}

/** Candidate single grouped history pass. It is plan-only until production A/B data approves a worker change. */
export function buildUsGroupedUnderfilledDailyWarmQuery() {
  return `WITH daily_history AS (
    SELECT c.market, c.code, COUNT(*)::int AS valid_count,
           BOOL_OR(COALESCE(c.raw_payload, '') = '') AS has_empty_raw
      FROM us_instrument_universe_candles c
     WHERE c.timeframe = 'D' AND ${validDailyCandleSql("c")}
     GROUP BY c.market, c.code
  )
  SELECT u.market, u.code
    FROM us_common_stock_universe u
    LEFT JOIN daily_history h ON h.market = u.market AND h.code = u.code
    LEFT JOIN us_daily_payload_backfill_state s
      ON s.market = u.market AND s.code = u.code
     AND s.eligibility_fingerprint = ${usDailyPayloadEligibilityFingerprintSql("u")}
   WHERE ${buildUsWarmEligibilitySql("u")}
     AND (COALESCE(h.valid_count, 0) < 35 OR (COALESCE(h.has_empty_raw, false) AND s.code IS NULL))`;
}

/** Same deterministic sample as the correlated query, aggregated once for a bounded plan/runtime comparison. */
export function buildUsGroupedUnderfilledDailyWarmSampleQuery(sampleSize = 25, part: "combined" | "short_history" | "empty_payload" = "combined") {
  if (!Number.isInteger(sampleSize) || sampleSize < 1 || sampleSize > 50) throw new Error("INVALID_UNDERFILLED_SAMPLE_SIZE");
  if (!( ["combined", "short_history", "empty_payload"] as const).includes(part)) throw new Error("INVALID_UNDERFILLED_SAMPLE_PART");
  const shortHistory = "COALESCE(h.valid_count, 0) < 35";
  const emptyRawPayload = "(COALESCE(h.has_empty_raw, false) AND s.code IS NULL)";
  const predicate = part === "short_history" ? shortHistory : part === "empty_payload" ? emptyRawPayload : `(${shortHistory} OR ${emptyRawPayload})`;
  const hasEmptyRawExpression = part === "short_history" ? "false" : "BOOL_OR(COALESCE(c.raw_payload, '') = '')";
  return `WITH sample_universe AS MATERIALIZED (
    SELECT u.market, u.code, u.name, u.english_name, u.instrument_type,
           u.security_type, u.etp_type, u.is_etf, u.is_leveraged, u.is_inverse,
           u.is_warrant, u.is_derivative, u.is_dr
      FROM us_common_stock_universe u
     WHERE ${buildUsWarmEligibilitySql("u")}
     ORDER BY md5(u.market || ':' || u.code)
     LIMIT ${sampleSize}
  ), daily_history AS MATERIALIZED (
    SELECT c.market, c.code, COUNT(*)::int AS valid_count,
           ${hasEmptyRawExpression} AS has_empty_raw
      FROM sample_universe u
      JOIN us_instrument_universe_candles c ON c.market = u.market AND c.code = u.code
     WHERE c.timeframe = 'D' AND ${validDailyCandleSql("c")}
     GROUP BY c.market, c.code
  )
  SELECT u.market, u.code
    FROM sample_universe u
    LEFT JOIN daily_history h ON h.market = u.market AND h.code = u.code
    LEFT JOIN us_daily_payload_backfill_state s
      ON s.market = u.market AND s.code = u.code
     AND s.eligibility_fingerprint = ${usDailyPayloadEligibilityFingerprintSql("u")}
   WHERE ${predicate}`;
}

/** Bounded execution sample of the exact worker predicate for protected low-impact profiling. */
export function buildUsUnderfilledDailyWarmSampleQuery(sampleSize = 25, part: "combined" | "short_history" | "empty_payload" = "combined") {
  if (!Number.isInteger(sampleSize) || sampleSize < 1 || sampleSize > 50) throw new Error("INVALID_UNDERFILLED_SAMPLE_SIZE");
  if (!(["combined", "short_history", "empty_payload"] as const).includes(part)) throw new Error("INVALID_UNDERFILLED_SAMPLE_PART");
  const clauses = buildUsUnderfilledClauses("u");
  const predicate = part === "short_history" ? clauses.shortHistory : part === "empty_payload" ? clauses.emptyRawPayload : `(${clauses.shortHistory} OR ${clauses.emptyRawPayload})`;
  return `WITH sample_universe AS MATERIALIZED (
    SELECT u.market, u.code, u.name, u.english_name, u.instrument_type,
           u.security_type, u.etp_type, u.is_etf, u.is_leveraged, u.is_inverse,
           u.is_warrant, u.is_derivative, u.is_dr
      FROM us_common_stock_universe u
     WHERE ${buildUsWarmEligibilitySql("u")}
     ORDER BY md5(u.market || ':' || u.code)
     LIMIT ${sampleSize}
  )
  SELECT u.market, u.code
    FROM sample_universe u
   WHERE ${predicate}`;
}

const DEFAULT_US_DAILY_WARM_CONCURRENCY = 4;

export function resolveUsDailyWarmConcurrency(requested?: number) {
  const value = requested !== undefined && Number.isFinite(requested) ? requested : DEFAULT_US_DAILY_WARM_CONCURRENCY;
  return Math.max(1, Math.min(Math.floor(value), 8));
}

export function durationPercentiles(samples: number[], percentiles: number[]) {
  if (samples.length === 0) return percentiles.map(() => null);
  const sorted = [...samples].sort((left, right) => left - right);
  return percentiles.map((percentile) =>
    Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(percentile * sorted.length) - 1)]));
}

export function durationPercentile(samples: number[], percentile: number) {
  return durationPercentiles(samples, [percentile])[0];
}

let activeWarm: Promise<Awaited<ReturnType<typeof executeWarm>>> | null = null;
let activeWarmHeartbeat: ReturnType<typeof setInterval> | null = null;
let activeWarmReportProgress: (() => void) | null = null;

export type WarmProgress = { stage: "planning" | "fetch_save" | "followups" | "coverage"; planningPhase?: "scope" | "retries" | "stale_scan" | "underfilled_scan" | "ready"; phaseElapsedMs: number; processedCount: number; totalCount: number; inFlightCount?: number; successCount: number; failureCount: number; savedCandleCount: number; lastCode?: string; elapsedMs: number; etaMs: number | null };
type WarmOptions = { concurrency?: number; onProgress?: (progress: WarmProgress) => void; timeframes?: ReadonlyArray<"D" | "W" | "M">; force?: boolean };
async function executeWarm(options: WarmOptions = {}) {
  const startedAt = new Date().toISOString();
  const progressStarted = Date.now();
  let currentStage: WarmProgress["stage"] = "planning";
  let currentPlanningPhase: WarmProgress["planningPhase"] = "scope";
  let phaseStartedAt = progressStarted;
  let processedCount = 0;
  let inFlightCount = 0;
  let currentTotalCount = 0;
  let fetchSaveStartedAt: number | null = null;
  const reportStage = (stage: WarmProgress["stage"], processed = processedCount, totalCount = 0, planningPhase = currentPlanningPhase) => {
    if (stage === "fetch_save" && fetchSaveStartedAt == null) fetchSaveStartedAt = Date.now();
    if (stage !== currentStage || planningPhase !== currentPlanningPhase) phaseStartedAt = Date.now();
    currentStage = stage;
    currentPlanningPhase = planningPhase;
    const fetchElapsedMs = Date.now() - (fetchSaveStartedAt ?? progressStarted);
    options.onProgress?.({ stage, planningPhase, phaseElapsedMs: Date.now() - phaseStartedAt, processedCount: processed, totalCount, inFlightCount, successCount, failureCount: failures.length, savedCandleCount: candleCount, elapsedMs: Date.now() - progressStarted, etaMs: processed ? Math.round(fetchElapsedMs / processed * Math.max(0, totalCount - processed)) : null });
  };
  let successCount = 0;
  let candleCount = 0;
  const failures: Array<{ market: string; code: string; error: string }> = [];
  const successfulDailyBackfillKeys = new Set<string>();
  activeWarmReportProgress = () => reportStage(currentStage, processedCount, currentTotalCount, currentPlanningPhase);
  activeWarmHeartbeat = setInterval(() => activeWarmReportProgress?.(), 30_000);
  activeWarmHeartbeat.unref?.();
  reportStage("planning");
  const planningStarted = performance.now();
  const planningDurations: Record<string, number> = {};
  let phaseStarted = performance.now();
  const universe = await loadStoredUsInstrumentScopes();
  const instruments = universe.scopes;
  currentTotalCount = instruments.length;
  planningDurations.scopeLoadDurationMs = Math.round(performance.now() - phaseStarted);
  // The current-day candle is partial during market hours, so refresh it
  // The current-day candle is partial during market hours. Keep the daily
  // lane frequent, while the completed weekly/monthly lanes stay bounded.
  // 주봉은 1일, 월봉은 7일 주기로 KIS 원본을 독립 적재한다.
  const freshness = { D: 60 * 60 * 1000, W: 24 * 60 * 60 * 1000, M: 7 * 24 * 60 * 60 * 1000 } as const;
  currentPlanningPhase = "retries";
  reportStage("planning", 0, instruments.length, currentPlanningPhase);
  phaseStarted = performance.now();
  const retryRows = await loadDueCandleCacheRetries(instruments);
  planningDurations.retryLookupDurationMs = Math.round(performance.now() - phaseStarted);
  const { keys: retryKeys, rowsByKey: retryRowsByKey, timeframes: retryTimeframes } = indexCandleCacheRetries(retryRows);
  const allTimeframes = Object.keys(freshness) as Array<keyof typeof freshness>;
  const timeframes = options.timeframes ? allTimeframes.filter((timeframe) => options.timeframes?.includes(timeframe)) : allTimeframes;
  const staleKeysByTimeframe = new Map<keyof typeof freshness, Set<string>>();
  const dailyGapKeys = new Set<string>();
  currentPlanningPhase = "stale_scan";
  reportStage("planning", 0, instruments.length, currentPlanningPhase);
  phaseStarted = performance.now();
  // The refresh indexes support these three bounded scans. Keep the lanes
  // sequential to respect the upstream quota, but determine all due sets in
  // parallel so DB planning does not add latency before the first request.
  await Promise.all((options.force ? [] : timeframes).map(async (timeframe) => {
    const latestTable = timeframe === "D" ? "us_latest_daily_candles" : "us_instrument_universe_candles";
    const timeframeFilter = timeframe === "D" ? "" : ` AND c.timeframe = '${timeframe}'`;
    const stale = await getDb().execute(sql.raw(timeframe === "D" ? `SELECT u.market, u.code,
      latest.code IS NULL OR COALESCE(latest.candle_date < market_latest.candle_date, false) AS daily_gap
      FROM us_common_stock_universe u
      LEFT JOIN us_latest_daily_candles latest ON latest.market = u.market AND latest.code = u.code AND ${validDailyCandleSql("latest")}
      LEFT JOIN (SELECT s.market, MAX(s.candle_date) AS candle_date FROM us_latest_daily_candles s WHERE ${validDailyCandleSql("s")} GROUP BY s.market) market_latest ON market_latest.market = u.market
      WHERE ${buildUsWarmEligibilitySql("u")}
        AND (latest.fetched_at IS NULL
          OR latest.fetched_at <= NOW() - (${freshness[timeframe]} * INTERVAL '1 millisecond')
          OR latest.candle_date < market_latest.candle_date)` : `SELECT u.market, u.code
      FROM us_common_stock_universe u
      LEFT JOIN LATERAL (
        SELECT c.fetched_at, c.candle_date
        FROM ${latestTable} c
        WHERE c.market = u.market AND c.code = u.code${timeframeFilter} AND ${validDailyCandleSql("c")}
        ORDER BY c.candle_date DESC, c.fetched_at DESC
        LIMIT 1
      ) latest ON true
      WHERE ${buildUsWarmEligibilitySql("u")}
        AND (latest.fetched_at IS NULL
          OR latest.fetched_at <= NOW() - (${freshness[timeframe]} * INTERVAL '1 millisecond'))`));
    const keys = new Set<string>();
    for (const row of stale.rows as Array<{ market: string; code: string; daily_gap?: boolean }>) {
      const key = `${row.market.toUpperCase()}:${row.code.toUpperCase()}`;
      keys.add(key);
      if (row.daily_gap) dailyGapKeys.add(key);
    }
    staleKeysByTimeframe.set(timeframe, keys);
  }));
  planningDurations.staleScanDurationMs = Math.round(performance.now() - phaseStarted);
  const dueTimeframes = options.force ? [...timeframes] : timeframes.filter((timeframe) => (staleKeysByTimeframe.get(timeframe)?.size ?? 0) > 0 || retryTimeframes.has(timeframe));
  // A global MAX(fetched_at) cannot prove that every ticker has enough
  // history. Backfill only symbols whose daily cache is below the scanner's
  // minimum history, even when the normal daily timeframe is not due yet.
  const underfilledDaily = new Set<string>();
  currentPlanningPhase = "underfilled_scan";
  reportStage("planning", 0, instruments.length, currentPlanningPhase);
  phaseStarted = performance.now();
  const underfilled = !options.force && timeframes.includes("D")
    ? await getDb().execute(sql.raw(buildUsUnderfilledDailyWarmQuery()))
    : { rows: [] };
  for (const row of underfilled.rows as Array<{ market: string; code: string }>) underfilledDaily.add(`${String(row.market).toUpperCase()}:${String(row.code).toUpperCase()}`);
  planningDurations.underfilledLookupDurationMs = Math.round(performance.now() - phaseStarted);
  planningDurations.planningDurationMs = Math.round(performance.now() - planningStarted);
  reportStage("planning", 0, instruments.length, "ready");
  const concurrency = resolveUsDailyWarmConcurrency(options.concurrency);
  if (timeframes.includes("D") && underfilledDaily.size && !dueTimeframes.includes("D")) dueTimeframes.push("D");
  let dailySuccessCount = 0;
  let writtenCandleCount = 0;
  let discardedOrDuplicateCandleCount = 0;
  let dbWriteDurationMs = 0;
  let fetchDurationMs = 0;
  const fetchDurationsMs: number[] = [];
  const dbWriteDurationsMs: number[] = [];
  reportStage("fetch_save", 0, instruments.length);
  const laneConcurrency: Record<keyof typeof freshness, number> = {
    D: concurrency,
    W: Math.max(1, Math.min(concurrency, 3)),
    M: Math.max(1, Math.min(concurrency, 2)),
  };
  async function runLane(timeframe: keyof typeof freshness) {
    const laneItems = instruments.filter((item) => {
      const key = `${item.market.toUpperCase()}:${item.code.toUpperCase()}`;
      return options.force || retryKeys.has(`${key}:${timeframe}`) || staleKeysByTimeframe.get(timeframe)?.has(key) || (timeframe === "D" && underfilledDaily.has(key));
    });
    const priority = (item: (typeof laneItems)[number]) => {
      const key = `${item.market.toUpperCase()}:${item.code.toUpperCase()}`;
      if (timeframe === "D" && dailyGapKeys.has(key)) return 0;
      if (retryKeys.has(`${key}:${timeframe}`)) return 1;
      return timeframe === "D" && underfilledDaily.has(key) ? 2 : 3;
    };
    laneItems.sort((a, b) => priority(a) - priority(b));
    type FetchedItem = { item: (typeof laneItems)[number]; claimedRetry: (typeof retryRowsByKey extends Map<string, infer V> ? V : never) | undefined; response: NonNullable<Awaited<ReturnType<typeof fetchUsDailyPrice>>> };
    function reportInstrumentProgress(code: string) {
      const elapsedMs = Date.now() - progressStarted;
      const fetchElapsedMs = Date.now() - (fetchSaveStartedAt ?? progressStarted);
      options.onProgress?.({ stage: "fetch_save", phaseElapsedMs: fetchElapsedMs, processedCount, totalCount: instruments.length, inFlightCount, successCount, failureCount: failures.length, savedCandleCount: candleCount, lastCode: code, elapsedMs, etaMs: processedCount ? Math.round(fetchElapsedMs / processedCount * Math.max(0, instruments.length - processedCount)) : null });
    }
    async function saveFetchedItem({ item, claimedRetry, response }: FetchedItem) {
      try {
        const dbWriteStartedAt = Date.now();
        let savedCount = 0;
        try {
          savedCount = await saveUsDailyCandles(item.market, item.code, response.candles, timeframe, {
            onRowsWritten: (count) => { writtenCandleCount += count; },
          });
          candleCount += savedCount;
        } finally {
          const duration = Date.now() - dbWriteStartedAt;
          dbWriteDurationMs += duration;
          dbWriteDurationsMs.push(duration);
        }
        response.diagnostics.savedCandleCount = savedCount;
        response.diagnostics.discardedOrDuplicateCandleCount = Math.max(0, response.candles.length - savedCount);
        discardedOrDuplicateCandleCount += response.diagnostics.discardedOrDuplicateCandleCount;
        if (savedCount === 0) {
          const error = `${timeframe}: KIS returned candles but no valid rows were saved`;
          const failure = { market: item.market, code: item.code, error, retryQueued: true };
          failures.push(failure);
          try { failure.retryQueued = await recordCandleCacheFailure({ market: item.market, code: item.code, timeframe, expectedAttempts: claimedRetry?.attempts, error }); }
          catch (queueError) { failure.retryQueued = false; failure.error += `; retry persistence failed: ${queueError instanceof Error ? queueError.message : String(queueError)}`; }
        } else {
          if (timeframe === "D") successfulDailyBackfillKeys.add(`${item.market}\t${item.code}`);
          if (timeframe === "D") dailySuccessCount += 1;
          if (claimedRetry && !await markCandleCacheRetrySuccess({ market: item.market, code: item.code, timeframe, attempts: claimedRetry.attempts })) failures.push({ market: item.market, code: item.code, error: `${timeframe}: retry success marker not updated (stale claim or database error)` });
          successCount += 1;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const failure = { market: item.market, code: item.code, error: message, retryQueued: true };
        failures.push(failure);
        try { failure.retryQueued = await recordCandleCacheFailure({ market: item.market, code: item.code, timeframe, expectedAttempts: claimedRetry?.attempts, error: message }); }
        catch (queueError) { failure.retryQueued = false; failure.error += `; retry persistence failed: ${queueError instanceof Error ? queueError.message : String(queueError)}`; }
      } finally {
        processedCount += 1;
        inFlightCount = Math.max(0, inFlightCount - 1);
        reportInstrumentProgress(item.code);
      }
    }
    await runBoundedProducerConsumer({
      items: laneItems,
      producerConcurrency: laneConcurrency[timeframe],
      consumerConcurrency: laneConcurrency[timeframe],
      queueCapacity: laneConcurrency[timeframe],
      produce: async (item): Promise<FetchedItem | null> => {
      const key = `${item.market.toUpperCase()}:${item.code.toUpperCase()}`;
      const claimedRetry = retryRowsByKey.get(`${key}:${timeframe}`);
      inFlightCount += 1;
      reportStage("fetch_save", processedCount, instruments.length);
      try {
        const fetchStartedAt = performance.now();
        const response = await fetchUsDailyPrice({ code: item.code, market: item.market, timeframe })
          .finally(() => {
            const duration = performance.now() - fetchStartedAt;
            fetchDurationMs += duration;
            fetchDurationsMs.push(duration);
          });
        if (!response?.ok || response.candles.length === 0) {
          const error = `${timeframe}: ${!response ? "KIS access token unavailable" : !response.ok ? `KIS API failed (${response.status})` : "KIS returned no candles"}`;
          const failure = { market: item.market, code: item.code, error, retryQueued: true };
          failures.push(failure);
          try { failure.retryQueued = await recordCandleCacheFailure({ market: item.market, code: item.code, timeframe, expectedAttempts: claimedRetry?.attempts, error }); }
          catch (queueError) { failure.retryQueued = false; failure.error += `; retry persistence failed: ${queueError instanceof Error ? queueError.message : String(queueError)}`; }
          processedCount += 1;
          inFlightCount = Math.max(0, inFlightCount - 1);
          reportInstrumentProgress(item.code);
          return null;
        } else {
          return { item, claimedRetry, response };
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const failure = { market: item.market, code: item.code, error: message, retryQueued: true };
        failures.push(failure);
        try { failure.retryQueued = await recordCandleCacheFailure({ market: item.market, code: item.code, timeframe, expectedAttempts: claimedRetry?.attempts, error: message }); }
        catch (queueError) { failure.retryQueued = false; failure.error += `; retry persistence failed: ${queueError instanceof Error ? queueError.message : String(queueError)}`; }
        processedCount += 1;
        inFlightCount = Math.max(0, inFlightCount - 1);
        reportInstrumentProgress(item.code);
        return null;
      }
      },
      consume: async (entry) => saveFetchedItem(entry),
    });
  }
  for (const timeframe of ["D", "W", "M"] as const) {
    if (dueTimeframes.includes(timeframe)) await runLane(timeframe);
    if (timeframe === "D" && successfulDailyBackfillKeys.size > 0) {
      const phaseStartedAt = performance.now();
      const attempted = [...successfulDailyBackfillKeys].map((key) => {
        const separator = key.indexOf("\t");
        return { market: key.slice(0, separator), code: key.slice(separator + 1) };
      });
      try {
        await getDb().execute(sql`INSERT INTO us_daily_payload_backfill_state (market, code, eligibility_fingerprint, attempted_at)
          SELECT u.market, u.code, md5(jsonb_build_array(u.name, u.english_name,
            u.instrument_type, u.security_type, u.etp_type, u.is_etf,
            u.is_leveraged, u.is_inverse, u.is_warrant, u.is_derivative, u.is_dr)::text), NOW()
            FROM jsonb_to_recordset(${JSON.stringify(attempted)}::jsonb) AS attempted(market text, code text)
            JOIN us_common_stock_universe u ON u.market = attempted.market AND u.code = attempted.code
          ON CONFLICT (market, code) DO UPDATE SET
            eligibility_fingerprint = EXCLUDED.eligibility_fingerprint,
            attempted_at = EXCLUDED.attempted_at`);
      } finally {
        const duration = performance.now() - phaseStartedAt;
        dbWriteDurationMs += duration;
        planningDurations.payloadBackfillStateDurationMs = Math.round(duration);
      }
    }
  }
  const universeAvailable = Boolean((universe.universe as any).ok) && instruments.length > 0;
  const weeklyDerived = { skipped: true, reason: "US_WEEKLY_USES_KIS_ORIGINAL_CANDLES", source: "KIS" as const };
  // Partial KIS failures must not block follow-up caches for instruments
  // whose candles were saved successfully. The scanners read the DB cache
  // and naturally omit the failed instruments.
  // Indicator follow-ups consume the daily candle cache. Weekly/monthly
  // success must not make them run when every daily request failed.
  reportStage("followups", processedCount, instruments.length);
  const followupBlocked = dailySuccessCount === 0;
  const skippedFollowup = { skipped: true, reason: "no_successful_daily_candles", failureCount: failures.length };
  const dailyActivityStatus = dailySuccessCount > 0
    ? await syncDailyActivityStatusBestEffort("US")
    : { status: "SKIPPED" as const, reason: "no_successful_daily_candles" };
  if (dailyActivityStatus.status === "FAILED") console.warn(`[US_DAILY_REFRESH] daily activity follow-up failed code=${dailyActivityStatus.errorCode}`);
  const followupStartedAt = performance.now();
  const [bollingerCache, goldenCrossCache] = followupBlocked
    ? [skippedFollowup, skippedFollowup]
    : await Promise.all([refreshDailyBollingerCaches("US"), refreshDailyGoldenCrossCache("US")]);
  const followupDurationMs = performance.now() - followupStartedAt;
  reportStage("coverage", processedCount, instruments.length);
  const coverageResult = await getDb().execute(sql.raw(`WITH eligible AS (
    SELECT market, code, daily_active FROM us_common_stock_universe
     WHERE enabled = true AND instrument_type = 'COMMON_STOCK'
       AND COALESCE(is_etf, false) = false AND COALESCE(is_warrant, false) = false
       AND COALESCE(is_derivative, false) = false AND COALESCE(is_dr, false) = false
       AND COALESCE(is_leveraged, false) = false AND COALESCE(is_inverse, false) = false
       AND NOT (COALESCE(name, '') || ' ' || COALESCE(english_name, '') ~* '${EXCLUDED_US_OFFICIAL_NAME.source}')
       AND market IN ('NAS', 'NYS', 'AMS')
  ), market_latest AS (
    SELECT market, MAX(candle_date) AS latest_date FROM us_latest_daily_candles
     WHERE ${validDailyCandleSql("us_latest_daily_candles")} GROUP BY market
  )
  SELECT e.market, COUNT(*)::int AS eligible_count,
         COUNT(*) FILTER (WHERE e.daily_active)::int AS daily_active_count,
         COUNT(c.code)::int AS cached_count,
         COUNT(*) FILTER (WHERE c.candle_date = ml.latest_date)::int AS latest_date_count,
         COUNT(*) FILTER (WHERE c.code IS NULL OR c.candle_date < ml.latest_date)::int AS gap_count,
         ml.latest_date AS latest_market_date, MAX(c.fetched_at) AS latest_fetched_at
    FROM eligible e
    LEFT JOIN us_latest_daily_candles c ON c.market = e.market AND c.code = e.code AND ${validDailyCandleSql("c")}
    LEFT JOIN market_latest ml ON ml.market = e.market
   GROUP BY e.market, ml.latest_date ORDER BY e.market`)).catch((error) => {
    console.warn("[US_DAILY_REFRESH] coverage diagnostics query failed:", error instanceof Error ? error.name : "unknown error");
    return { rows: [] as Array<Record<string, unknown>> };
  });
  const dailyCoverage = (coverageResult.rows as Array<Record<string, unknown>>).map((row) => ({
    market: String(row.market), eligibleCount: Number(row.eligible_count), cachedCount: Number(row.cached_count),
    dailyActiveCount: Number(row.daily_active_count), dailyInactiveCount: Math.max(0, Number(row.eligible_count) - Number(row.daily_active_count)),
    latestDateCount: Number(row.latest_date_count), gapCount: Number(row.gap_count),
    latestMarketDate: row.latest_market_date == null ? null : String(row.latest_market_date),
    latestFetchedAt: row.latest_fetched_at == null ? null : new Date(row.latest_fetched_at as string | Date).toISOString(),
  }));
  const completedAt = new Date().toISOString();
  const durationMs = Date.parse(completedAt) - Date.parse(startedAt);
  const [fetchDurationP50Ms, fetchDurationP95Ms] = durationPercentiles(fetchDurationsMs, [0.5, 0.95]);
  const [dbWriteDurationP50Ms, dbWriteDurationP95Ms] = durationPercentiles(dbWriteDurationsMs, [0.5, 0.95]);
  const metrics = {
    writtenCandleCount,
    fetchDurationMs,
    fetchDurationP50Ms,
    fetchDurationP95Ms,
    dbWriteDurationMs,
    dbWriteDurationP50Ms,
    dbWriteDurationP95Ms,
    followupDurationMs,
    ...planningDurations,
  };
  return { ok: universeAvailable && failures.length === 0, status: universeAvailable ? undefined : "FAILED", universeAvailable, universe: universe.universe, dueTimeframes, dailySuccessCount, dailyActivityStatus, dailyCoverage, dailyCoverageStatus: dailyCoverage.length ? "AVAILABLE" : "UNAVAILABLE", weeklyDerived, backfillDailyCount: underfilledDaily.size, skippedTimeframes: (Object.keys(freshness) as Array<keyof typeof freshness>).filter((timeframe) => !dueTimeframes.includes(timeframe)), startedAt, completedAt, durationMs, durationSeconds: Number((durationMs / 1000).toFixed(2)), instrumentCount: instruments.length, concurrency, successCount, failureCount: failures.length, savedCandleCount: candleCount, discardedOrDuplicateCandleCount, ...metrics, failures, bollingerCache, goldenCrossCache };
}

export function warmUsDailyPriceCache(options: WarmOptions = {}) {
  if (!activeWarm) activeWarm = withAutomationLock("us-daily-cache-worker", async () => {
    const result = await executeWarm(options);
    return result;
  }).then((result) => {
    if (!result) throw new Error("US candle cache worker is already running");
    return result;
  }).finally(() => {
    if (activeWarmHeartbeat) clearInterval(activeWarmHeartbeat);
    activeWarmHeartbeat = null;
    activeWarmReportProgress = null;
    activeWarm = null;
  });
  return activeWarm;
}
