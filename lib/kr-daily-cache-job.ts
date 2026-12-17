import crypto from "node:crypto";
import { loadStoredKrInstrumentScopes } from "@/lib/kr-instruments";
import { refreshKrDailyCandles } from "@/lib/kr-daily-price-cache";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { recordCandleCacheFailure } from "@/lib/candle-cache-failure-history";
import { listDueCandleCacheRetryTimeframes, loadDueCandleCacheRetries, markCandleCacheRetrySuccess } from "@/lib/candle-cache-retry";
import { refreshDailyBollingerCaches, refreshDailyGoldenCrossCache } from "@/lib/daily-cache-followup";
import { upsertWeeklyFromDaily } from "@/lib/daily-to-weekly-upsert";
import { measureCandleRefresh } from "@/lib/candle-refresh-observability";
import { withAutomationLock } from "@/lib/automation-lock";
import { validDailyCandleSql } from "@/lib/candle-sql-quality";
import { syncDailyActivityStatusBestEffort, type DailyActivityStatusSyncReport } from "@/lib/daily-activity-status";

type JobStatus = "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED";
type KrDailyCacheOptions = { timeframes?: ReadonlyArray<"D" | "W" | "M">; force?: boolean; onProgress?: (progress: Record<string, unknown>) => void };
type Job = {
  jobId: string;
  status: JobStatus;
  startedAt: string;
  completedAt?: string;
  instrumentCount: number;
  processedCount: number;
  successCount: number;
  failureCount: number;
  dailySavedCandleCount: number;
  savedCandleCount: number;
  dailyDiscardedOrDuplicateCandleCount: number;
  dailyCoverage?: Array<{ market: string; eligibleCount: number; cachedCount: number; latestDateCount: number; gapCount: number; latestMarketDate: string | null }>;
  dailyActivityStatus?: DailyActivityStatusSyncReport | { status: "SKIPPED"; reason: string };
  partialFailureCount: number;
  historyLookupDurationMs?: number;
  fetchDurationMs?: number;
  dbWriteDurationMs?: number;
  writtenCandleCount?: number;
  followupDurationMs?: number;
  results: any[];
  error?: string;
  dueTimeframes?: Array<"D" | "W" | "M">;
  progress?: { elapsedMs: number; etaMs: number | null; lastCode?: string };
};

const jobs = new Map<string, Job>();
const MAX_RETAINED_JOBS = 20;
const PERIODIC_SYMBOLS_PER_DAILY_RUN = 100;

function trimJobs() {
  while (jobs.size > MAX_RETAINED_JOBS) jobs.delete(jobs.keys().next().value as string);
}

async function run(job: Job, options: KrDailyCacheOptions = {}) {
  job.status = "PROCESSING";
  const progressStartedAt = Date.now();
  try {
    const { scopes } = await loadStoredKrInstrumentScopes();
    const eligibleKeys = new Set(scopes.map(({ market, code }) => `${market.toUpperCase()}:${code.toUpperCase()}`));
    job.instrumentCount = scopes.length;
    if (options.force && scopes.length === 0) throw new Error("KR manual candle refresh found no eligible COMMON_STOCK instruments");
    const nowMs = Date.now();
    // The current-day candle is partial during market hours, so refresh it
    // frequently while keeping weekly/monthly traffic bounded.
    // 일봉·주봉은 매일 1회, 월봉은 주 1회 갱신한다. 실패한 캔들은 retry queue가 우선한다.
    const freshness = { D: 60 * 60 * 1000, W: 24 * 60 * 60 * 1000, M: 7 * 24 * 60 * 60 * 1000 } as const;
    const selectedTimeframes = (Object.keys(freshness) as Array<keyof typeof freshness>).filter((timeframe) => !options.timeframes || options.timeframes.includes(timeframe));
    const staleKeysByTimeframe = new Map<keyof typeof freshness, Set<string>>();
    const dailyGapKeys = new Set<string>();
    await Promise.all(selectedTimeframes.map(async (timeframe) => {
      const stale = await getDb().execute(timeframe === "D" ? sql`SELECT u.market, u.code,
        latest.code IS NULL OR COALESCE(latest.candle_date < market_latest.candle_date, false) AS daily_gap
        FROM kr_common_stock_universe u
        LEFT JOIN kr_latest_daily_candles latest ON latest.market = u.market AND latest.code = u.code AND ${sql.raw(validDailyCandleSql("latest"))}
        LEFT JOIN (SELECT s.market, MAX(s.candle_date) AS candle_date FROM kr_latest_daily_candles s WHERE ${sql.raw(validDailyCandleSql("s"))} GROUP BY s.market) market_latest ON market_latest.market = u.market
        WHERE u.enabled = true AND u.instrument_type = 'COMMON_STOCK'
          AND (latest.fetched_at IS NULL
            OR latest.fetched_at <= NOW() - (${freshness[timeframe]} * INTERVAL '1 millisecond')
            OR latest.candle_date < market_latest.candle_date)` : sql`SELECT u.market, u.code
        FROM kr_common_stock_universe u
        LEFT JOIN LATERAL (
          SELECT c.fetched_at, c.candle_date
          FROM kr_instrument_universe_candles c
          WHERE c.market = u.market AND c.code = u.code AND c.timeframe = ${timeframe} AND ${sql.raw(validDailyCandleSql("c"))}
          ORDER BY c.candle_date DESC, c.fetched_at DESC
          LIMIT 1
        ) latest ON true
        WHERE u.enabled = true AND u.instrument_type = 'COMMON_STOCK'
          AND NOT EXISTS (
            SELECT 1 FROM instrument_candle_cache_retries retry
            WHERE retry.market = u.market AND retry.code = u.code AND retry.timeframe = ${timeframe}
              AND retry.status IN ('PENDING', 'PROCESSING')
          )
          AND (latest.fetched_at IS NULL
            OR latest.fetched_at <= NOW() - (${freshness[timeframe]} * INTERVAL '1 millisecond')
            OR latest.candle_date < (SELECT MAX(c2.candle_date) FROM kr_instrument_universe_candles c2 WHERE c2.timeframe = ${timeframe} AND ${sql.raw(validDailyCandleSql("c2"))}))
        ORDER BY latest.fetched_at ASC NULLS FIRST, u.market, u.code`);
      const keys = new Set<string>();
      for (const row of stale.rows as Array<{ market: string; code: string; daily_gap?: boolean }>) {
        const key = `${row.market.toUpperCase()}:${row.code.toUpperCase()}`;
        if (!eligibleKeys.has(key)) continue;
        keys.add(key);
        if (row.daily_gap) dailyGapKeys.add(key);
      }
      staleKeysByTimeframe.set(timeframe, keys);
    }));
    const dueTimeframes = options.force ? [...selectedTimeframes] : selectedTimeframes.filter((timeframe) => (staleKeysByTimeframe.get(timeframe)?.size ?? 0) > 0);
    // Reserve a bounded share for the least recently refreshed weekly and
    // monthly symbols even when the hourly daily lane is always due.
    if (!options.force && dueTimeframes.includes("D")) {
      for (const timeframe of ["W", "M"] as const) {
        const keys = staleKeysByTimeframe.get(timeframe);
        if (keys && keys.size > PERIODIC_SYMBOLS_PER_DAILY_RUN) {
          staleKeysByTimeframe.set(timeframe, new Set([...keys].slice(0, PERIODIC_SYMBOLS_PER_DAILY_RUN)));
        }
      }
    }
    const dueRetryTimeframes = (await listDueCandleCacheRetryTimeframes(scopes)).filter((timeframe) => selectedTimeframes.includes(timeframe));
    for (const timeframe of dueRetryTimeframes) if (!dueTimeframes.includes(timeframe)) dueTimeframes.push(timeframe);
    // Persistent retry rows have their own budget and are ordered by due time.
    const retryRows = await loadDueCandleCacheRetries(scopes, 500, dueRetryTimeframes);
    const retryKeys = new Set(retryRows.map((row) => `${row.market.toUpperCase()}:${row.code.toUpperCase()}:${row.timeframe}`));
    const priority = (item: (typeof scopes)[number]) => {
      const key = `${item.market.toUpperCase()}:${item.code.toUpperCase()}`;
      if (dailyGapKeys.has(key)) return 0;
      if (dueTimeframes.some((timeframe) => retryKeys.has(`${key}:${timeframe}`))) return 1;
      if (dueTimeframes.some((timeframe) => timeframe !== "D" && staleKeysByTimeframe.get(timeframe)?.has(key))) return 2;
      return 3;
    };
    const orderedScopes = [...scopes].sort((a, b) => priority(a) - priority(b));
    job.dueTimeframes = dueTimeframes;
  let cursor = 0;
    let dailySuccessCount = 0;
    const worker = async () => {
      while (true) {
        const item = orderedScopes[cursor++];
        if (!item) return;
        const key = `${item.market.toUpperCase()}:${item.code.toUpperCase()}`;
        const requestedTimeframes = dueTimeframes.filter((timeframe) => options.force || staleKeysByTimeframe.get(timeframe)?.has(key) || retryKeys.has(`${key}:${timeframe}`));
        if (!requestedTimeframes.length) continue;
        try {
          const dailyMeasured = requestedTimeframes.includes("D") ? await measureCandleRefresh({market:item.market,timeframe:"D",instrumentCount:1}, async()=>{const x=await refreshKrDailyCandles(item.code,"D",item.market,{skipUniverseCheck:true}); return {ok:Number(x?.diagnostics?.savedCandleCount??0)>0,savedCandleCount:Number(x?.diagnostics?.savedCandleCount??0),diagnostics:x?.diagnostics}}) : null;
          const weeklyMeasured = requestedTimeframes.includes("W") ? await measureCandleRefresh({market:item.market,timeframe:"W",instrumentCount:1}, async()=>{const x=await refreshKrDailyCandles(item.code,"W",item.market,{skipUniverseCheck:true}); return {ok:Number(x?.diagnostics?.savedCandleCount??0)>0,savedCandleCount:Number(x?.diagnostics?.savedCandleCount??0),diagnostics:x?.diagnostics}}) : null;
          const monthlyMeasured = requestedTimeframes.includes("M") ? await measureCandleRefresh({market:item.market,timeframe:"M",instrumentCount:1}, async()=>{const x=await refreshKrDailyCandles(item.code,"M",item.market,{skipUniverseCheck:true}); return {ok:Number(x?.diagnostics?.savedCandleCount??0)>0,savedCandleCount:Number(x?.diagnostics?.savedCandleCount??0),diagnostics:x?.diagnostics}}) : null;
          const daily=dailyMeasured?.value, weekly=weeklyMeasured?.value, monthly=monthlyMeasured?.value;
          const result = { market: item.market, code: item.code, daily: (daily as any)?.diagnostics ?? null, weekly: (weekly as any)?.diagnostics ?? null, monthly: (monthly as any)?.diagnostics ?? null, retryQueueFailures: [] as string[] };
          for (const diagnostic of [result.daily, result.weekly, result.monthly]) {
            job.historyLookupDurationMs = (job.historyLookupDurationMs ?? 0) + Number(diagnostic?.historyLookupDurationMs ?? 0);
            job.fetchDurationMs = (job.fetchDurationMs ?? 0) + Number(diagnostic?.fetchDurationMs ?? 0);
            job.dbWriteDurationMs = (job.dbWriteDurationMs ?? 0) + Number(diagnostic?.dbWriteDurationMs ?? 0);
            job.writtenCandleCount = (job.writtenCandleCount ?? 0) + Number(diagnostic?.writtenCandleCount ?? 0);
          }
          if (Number(result.daily?.savedCandleCount ?? 0) > 0) dailySuccessCount += 1;
          job.dailySavedCandleCount += Number(result.daily?.savedCandleCount ?? 0);
          job.savedCandleCount += requestedTimeframes.reduce((total, timeframe) => total + Number((timeframe === "D" ? result.daily : timeframe === "W" ? result.weekly : result.monthly)?.savedCandleCount ?? 0), 0);
          job.dailyDiscardedOrDuplicateCandleCount += Number(result.daily?.discardedOrDuplicateCandleCount ?? 0);
          job.results.push(result);
          const success = requestedTimeframes.every((timeframe) => Number((timeframe === "D" ? result.daily : timeframe === "W" ? result.weekly : result.monthly)?.savedCandleCount ?? 0) > 0);
          for (const timeframe of requestedTimeframes) {
            const diagnostic = timeframe === "D" ? result.daily : timeframe === "W" ? result.weekly : result.monthly;
            const retry = retryRows.find((row) => `${row.market.toUpperCase()}:${row.code.toUpperCase()}:${row.timeframe}` === `${key}:${timeframe}`);
            if (Number(diagnostic?.savedCandleCount ?? 0) > 0 && retry && !await markCandleCacheRetrySuccess({ market: item.market, code: item.code, timeframe, attempts: retry.attempts })) result.retryQueueFailures.push(`${timeframe}: success marker not updated (stale claim or database error)`);
          }
          const retryStateFailed = result.retryQueueFailures.length > 0;
          if (success && !retryStateFailed) job.successCount += 1;
          else {
            job.failureCount += 1;
            for (const timeframe of requestedTimeframes) {
              const diagnostic = timeframe === "D" ? result.daily : timeframe === "W" ? result.weekly : result.monthly;
              if (Number(diagnostic?.savedCandleCount ?? 0) <= 0) {
                const retry = retryRows.find((row) => `${row.market.toUpperCase()}:${row.code.toUpperCase()}:${row.timeframe}` === `${key}:${timeframe}`);
                if (!await recordCandleCacheFailure({ market: item.market, code: item.code, timeframe, expectedAttempts: retry?.attempts, error: `${timeframe}: ${diagnostic?.error ?? diagnostic?.msg1 ?? "KIS returned no saved candles"}` })) result.retryQueueFailures.push(timeframe);
              }
            }
          }
        } catch (error) {
          job.failureCount += 1;
          const message = error instanceof Error ? error.message : String(error);
          job.results.push({ market: item.market, code: item.code, error: message });
          const retryQueueFailures: string[] = [];
          for (const timeframe of requestedTimeframes) {
            try {
              const retry = retryRows.find((row) => `${row.market.toUpperCase()}:${row.code.toUpperCase()}:${row.timeframe}` === `${key}:${timeframe}`);
              if (!await recordCandleCacheFailure({ market: item.market, code: item.code, timeframe, expectedAttempts: retry?.attempts, error: message })) retryQueueFailures.push(timeframe);
            } catch (queueError) {
              retryQueueFailures.push(`${timeframe}: retry persistence threw (${queueError instanceof Error ? queueError.message : String(queueError)})`);
            }
          }
          if (retryQueueFailures.length) job.results.push({ market: item.market, code: item.code, retryQueueFailures });
      } finally {
        job.processedCount += 1;
        const elapsedMs = Date.now() - progressStartedAt;
        job.progress = { elapsedMs, etaMs: job.processedCount ? Math.round(elapsedMs / job.processedCount * (job.instrumentCount - job.processedCount)) : null, lastCode: item.code };
        options.onProgress?.({ processedCount: job.processedCount, totalCount: job.instrumentCount, successCount: job.successCount, failureCount: job.failureCount, ...job.progress });
        if (job.processedCount === 1 || job.processedCount % 100 === 0) console.info(`[KR_DAILY_REFRESH] processed=${job.processedCount}/${job.instrumentCount} success=${job.successCount} failures=${job.failureCount} elapsedMs=${elapsedMs} etaMs=${job.progress.etaMs ?? "-"} last=${item.market}:${item.code}`);
      }
      }
    };
    // Each worker performs daily, weekly, monthly and quote requests. Keep
    // the fan-out below KIS per-second limits instead of creating bursts.
    await Promise.all(Array.from({ length: Math.min(2, Math.max(1, scopes.length)) }, worker));
    if (scopes.length > 0 && dueTimeframes.includes("D") && dailySuccessCount === 0) {
      throw new Error(`KR daily candle refresh returned no usable candles for ${scopes.length} instruments`);
    }
    const coverage = await getDb().execute(sql`WITH market_latest AS (
      SELECT s.market, MAX(s.candle_date) AS latest_date
      FROM kr_latest_daily_candles s
      WHERE ${sql.raw(validDailyCandleSql("s"))}
      GROUP BY s.market
    )
    SELECT u.market,
      COUNT(*)::int AS eligible_count,
      COUNT(latest.code)::int AS cached_count,
      COUNT(*) FILTER (WHERE latest.candle_date = market_latest.latest_date)::int AS latest_date_count,
      COUNT(*) FILTER (WHERE latest.code IS NULL OR latest.candle_date < market_latest.latest_date)::int AS gap_count,
      market_latest.latest_date AS latest_market_date,
      MAX(latest.fetched_at) AS latest_fetched_at
    FROM kr_common_stock_universe u
    LEFT JOIN kr_latest_daily_candles latest ON latest.market = u.market AND latest.code = u.code AND ${sql.raw(validDailyCandleSql("latest"))}
    LEFT JOIN market_latest ON market_latest.market = u.market
    WHERE u.enabled = true AND u.instrument_type = 'COMMON_STOCK'
    GROUP BY u.market, market_latest.latest_date
    ORDER BY u.market`);
    job.dailyCoverage = (coverage.rows as Array<Record<string, unknown>>).map((row) => ({
      market: String(row.market),
      eligibleCount: Number(row.eligible_count),
      cachedCount: Number(row.cached_count),
      latestDateCount: Number(row.latest_date_count),
      gapCount: Number(row.gap_count),
      latestMarketDate: row.latest_market_date == null ? null : String(row.latest_market_date),
      latestFetchedAt: row.latest_fetched_at == null ? null : new Date(row.latest_fetched_at as string | Date).toISOString(),
    }));
    job.partialFailureCount = selectedTimeframes.includes("D") ? job.dailyCoverage.reduce((total, market) => total + market.gapCount, 0) : 0;
    if (selectedTimeframes.includes("D") && dailySuccessCount > 0) {
      job.dailyActivityStatus = await syncDailyActivityStatusBestEffort("KR");
      if (job.dailyActivityStatus.status === "FAILED") console.warn(`[KR_DAILY_REFRESH] daily activity follow-up failed code=${job.dailyActivityStatus.errorCode}`);
    } else {
      job.dailyActivityStatus = { status: "SKIPPED", reason: "no_successful_daily_candles" };
    }
    job.status = "COMPLETED";
    (job as any).dailySuccessCount = dailySuccessCount;
    const followupStartedAt = performance.now();
    if (selectedTimeframes.includes("W") && dailySuccessCount > 0) {
      (job as any).weeklyDerived = await upsertWeeklyFromDaily("KR", { runDailyTotal: scopes.length, runDailySuccess: dailySuccessCount });
    }
    // Partial KIS failures must not block follow-up caches for instruments
    // whose candles were saved successfully. The scanners read the DB cache
    // and naturally omit the failed instruments.
    if (dailySuccessCount > 0) {
      const [bollingerCache, goldenCrossCache] = await Promise.all([
        refreshDailyBollingerCaches("KR"),
        refreshDailyGoldenCrossCache("KR"),
      ]);
      (job as any).bollingerCache = bollingerCache;
      (job as any).goldenCrossCache = goldenCrossCache;
    } else {
      (job as any).bollingerCache = { skipped: true, reason: "daily_candle_failures", failureCount: job.failureCount };
      (job as any).goldenCrossCache = { skipped: true, reason: "daily_candle_failures", failureCount: job.failureCount };
    }
    job.followupDurationMs = performance.now() - followupStartedAt;
  } catch (error) {
    job.status = "FAILED";
    job.error = error instanceof Error ? error.message : String(error);
  } finally {
    job.completedAt = new Date().toISOString();
  }
}

export function startKrDailyCacheJob() {
  const job = createJob();
  jobs.set(job.jobId, job);
  trimJobs();
  void withAutomationLock("kr-daily-cache-worker", () => run(job)).then((result) => {
    if (result === null) {
      job.status = "FAILED";
      job.error = "KR daily cache job is already running";
      job.completedAt = new Date().toISOString();
    }
  });
  return job;
}

function createJob(): Job {
  return { jobId: crypto.randomUUID(), status: "QUEUED", startedAt: new Date().toISOString(), instrumentCount: 0, processedCount: 0, successCount: 0, failureCount: 0, dailySavedCandleCount: 0, savedCandleCount: 0, dailyDiscardedOrDuplicateCandleCount: 0, partialFailureCount: 0, results: [] };
}

/** Synchronous application-service entry point used by OCI cron. */
export async function runKrDailyCacheNow(options: KrDailyCacheOptions = {}) {
  const job = createJob();
  jobs.set(job.jobId, job);
  trimJobs();
  const result = await withAutomationLock("kr-daily-cache-worker", () => run(job, options));
  if (result === null) {
    job.status = "FAILED";
    job.error = "KR daily cache job is already running";
    job.completedAt = new Date().toISOString();
  }
  return job;
}

export function getKrDailyCacheJob(jobId: string) {
  return jobs.get(jobId) ?? null;
}
