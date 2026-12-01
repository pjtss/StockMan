import { constants as zlibConstants, createGzip } from "node:zlib";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "@/lib/db";
import { US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL_WITH_PREFILTER } from "@/lib/us-depositary-receipt-classification";
import { recordCompletedPublicDailyExportTiming, type CompletedPublicDailyExportTiming, type PublicDailyExportMarket } from "@/lib/public-daily-export-timing";
import { getCachedPublicDailyExport, setCachedPublicDailyExport } from "@/lib/public-daily-export-response-cache";
import { getOrLoadPublicDailyExportUniverse, type PublicDailyExportUniverseCacheStatus } from "@/lib/public-daily-export-universe-cache";
import { getOrLoadPublicDailyExportQuery } from "@/lib/public-daily-export-query-flight";
import { minifyPublicDailyExportBatch } from "@/lib/public-daily-export-json";

type ExportMarket = PublicDailyExportMarket;
export type PublicDailyExportFormat = "full" | "compact" | "compact-v2" | "compact-v3" | "compact-v4";

const COMPACT_V3_HEADER = JSON.stringify({
  format: "compact-v3",
  alignment: "same index within each chunk",
  fields: {
    ticker: ["market", "code", "name"],
    marketCap: ["value", "currency", "observedAt", "fetchedAt"],
    daily: ["candles", "latestCandleDate", "dataUpdatedAt", "returnedCount"],
    candle: ["date", "open", "high", "low", "close", "volume", "tradingValue", "fetchedAt"],
  },
});
const COMPACT_V3_PREFIX = `${COMPACT_V3_HEADER.slice(0, -1)},"chunks":[`;
const COMPACT_V4_HEADER = JSON.stringify({
  format: "compact-v4",
  alignment: "same index within each chunk; same index within each ticker candle column",
  fields: {
    ticker: ["market", "code", "name"],
    marketCap: ["value", "currency", "observedAt", "fetchedAt"],
    daily: ["candleColumns", "latestCandleDate", "dataUpdatedAt", "returnedCount"],
    candle: ["date", "open", "high", "low", "close", "volume", "tradingValue", "fetchedAt"],
  },
});
const COMPACT_V4_PREFIX = `${COMPACT_V4_HEADER.slice(0, -1)},"chunks":[`;

const PUBLIC_EXPORT_GZIP_LEVEL: Record<ExportMarket, Record<PublicDailyExportFormat, number>> = {
  KR: { compact: 5, "compact-v2": 7, "compact-v3": 7, "compact-v4": 7, full: 5 },
  US: { compact: 5, "compact-v2": 7, "compact-v3": 7, "compact-v4": 7, full: 5 },
};

export function getPublicDailyExportGzipLevel(market: ExportMarket, format: PublicDailyExportFormat) {
  // Compact-v2 is the default format; its cached gzip bytes are reused by every later HIT.
  return PUBLIC_EXPORT_GZIP_LEVEL[market][format];
}

const EXPORT_BATCH_SIZE = 500;

type ExportRow = { item_json?: string; items_json?: string };

type ExportKey = { market: string; code: string; name: string };

type ExportPerformanceMetrics = {
  requestId: string;
  market: ExportMarket;
  format: PublicDailyExportFormat;
  requestStartedAt: number;
  requestStartedAtIso: string;
  processCpuUsageStart: { user: number; system: number };
  tickerCount: number;
  universeCacheStatus: PublicDailyExportUniverseCacheStatus;
  batchCount: number;
  universeQueryMs: number;
  batchQueryCount: number;
  batchQueryCoalescedCount: number;
  batchWaveCount: number;
  batchQuerySamples: Array<{ completionMs: number; resultCodeUnits: number }>;
  jsonMinifyDurationMs: number;
  gzipInputWriteCallbackDurationMs: number;
  gzipFlushCallbackDurationMs: number;
  gzipOutputChunkCount: number;
  gzipBatchWriteSamples: Array<{
    batchIndex: number;
    inputCodeUnits: number;
    minifiedBytes: number;
    minifyMs: number;
    writeCallbackMs: number;
  }>;
  batchQueryWallMs: number;
  batchQueryDurationMs: number;
  maxBatchQueryMs: number;
  poolAcquireDurationMs: number;
  maxPoolAcquireMs: number;
  queryExecutionDurationMs: number;
  maxQueryExecutionMs: number;
  poolTotalCountPeakObserved: number;
  poolIdleCountMinObserved: number;
  poolWaitingCountPeakObserved: number;
};

type PoolDiagnostics = Pick<ExportPerformanceMetrics,
  | "poolTotalCountPeakObserved" | "poolIdleCountMinObserved" | "poolWaitingCountPeakObserved"
  | "poolAcquireDurationMs" | "maxPoolAcquireMs" | "queryExecutionDurationMs" | "maxQueryExecutionMs"
>;

// Sample process-wide pool counters around existing queries; this adds no SQL or timer polling.
function observePool(pool: ReturnType<typeof getPool>, diagnostics: PoolDiagnostics) {
  diagnostics.poolTotalCountPeakObserved = Math.max(diagnostics.poolTotalCountPeakObserved, pool.totalCount);
  diagnostics.poolIdleCountMinObserved = Math.min(diagnostics.poolIdleCountMinObserved, pool.idleCount);
  diagnostics.poolWaitingCountPeakObserved = Math.max(diagnostics.poolWaitingCountPeakObserved, pool.waitingCount);
}

async function queryWithPoolDiagnostics<T>(
  pool: ReturnType<typeof getPool>,
  diagnostics: PoolDiagnostics,
  runQuery: (client: PoolClient) => Promise<T>,
) {
  observePool(pool, diagnostics);
  const acquireStartedAt = performance.now();
  let client: PoolClient;
  try {
    client = await pool.connect();
  } finally {
    const acquireDurationMs = performance.now() - acquireStartedAt;
    diagnostics.poolAcquireDurationMs += acquireDurationMs;
    diagnostics.maxPoolAcquireMs = Math.max(diagnostics.maxPoolAcquireMs, acquireDurationMs);
    observePool(pool, diagnostics);
  }

  try {
    const queryStartedAt = performance.now();
    let releaseError: Error | undefined;
    try {
      return await runQuery(client);
    } catch (error) {
      releaseError = error instanceof Error ? error : new Error("PUBLIC_DAILY_EXPORT_QUERY_FAILED");
      throw error;
    } finally {
      const queryExecutionMs = performance.now() - queryStartedAt;
      diagnostics.queryExecutionDurationMs += queryExecutionMs;
      diagnostics.maxQueryExecutionMs = Math.max(diagnostics.maxQueryExecutionMs, queryExecutionMs);
      client.release(releaseError);
    }
  } finally {
    observePool(pool, diagnostics);
  }
}

const EXPORT_CONFIG: Record<ExportMarket, {
  universeTable: string;
  eligibility: string;
  batchSize: number;
  compactBatchSize?: number;
  firstBatchSize?: number;
  compactFirstBatchSize?: number;
}> = {
  KR: {
    universeTable: "kr_common_stock_universe",
    eligibility: "u.enabled=true AND u.instrument_type='COMMON_STOCK' AND u.is_etp=false AND u.is_warrant=false AND u.is_preferred=false",
    batchSize: EXPORT_BATCH_SIZE,
  },
  US: {
    universeTable: "us_common_stock_universe",
    eligibility: `u.enabled=true AND u.instrument_type='COMMON_STOCK' AND u.is_etf=false AND u.is_warrant=false AND u.is_derivative=false AND u.is_dr=false AND u.is_leveraged=false AND u.is_inverse=false AND ${US_MASTER_NOT_DEPOSITARY_RECEIPT_SQL_WITH_PREFILTER}`,
    // Full format is larger and showed a repeatable one-wave query wall improvement with 800-row batches.
    batchSize: 800,
    // Compact-v2 is the compatibility default and compact-v3 uses the same batch sizes.
    // Production totals did not consistently improve at 800 rows.
    compactBatchSize: 1_000,
    // Compact starts with50 keys to reduce first-data query work without adding a query at current universe size.
    compactFirstBatchSize: 100,
    // Full returns to250 to avoid the extra query observed with a100-key first batch.
    firstBatchSize: 250,
  },
};

const backgroundRefreshes = new Map<string, Promise<void>>();
let backgroundRefreshQueue: Promise<void> = Promise.resolve();

async function drainResponseBody(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return;

  try {
    while (!(await reader.read()).done) {
      // Discard each chunk; background refresh only needs the side effect that fills the gzip cache.
    }
  } finally {
    reader.releaseLock();
  }
}

function queryEligibleUniverse(pool: Pick<PoolClient, "query">, market: ExportMarket) {
  const { universeTable, eligibility } = EXPORT_CONFIG[market];
  return pool.query<ExportKey>(`
        SELECT u.market, u.code, u.name
          FROM ${universeTable} u
         WHERE ${eligibility}
         ORDER BY u.market, u.code
      `);
}

export async function warmPublicDailyExportUniverse(market: ExportMarket) {
  const startedAt = performance.now();
  const pool = getPool();
  const eligible = await getOrLoadPublicDailyExportUniverse(market, async () => {
    const result = await queryEligibleUniverse(pool, market);
    return result.rows;
  });
  return {
    cacheStatus: eligible.status,
    tickerCount: eligible.rows.length,
    elapsedMs: Math.round(performance.now() - startedAt),
  };
}

function startBackgroundRefresh(market: ExportMarket, format: PublicDailyExportFormat) {
  const refreshKey = `${market}:${format}`;
  if (backgroundRefreshes.has(refreshKey)) return;

  // Keep stale responses immediate while serializing the four process-local refreshes.
  // A single export can fan out across the whole PostgreSQL pool; refreshing all
  // markets/formats at once only queues more pool clients and delays every refresh.
  const refresh = backgroundRefreshQueue.then(async () => {
    try {
      const response = await getPublicDailyExport(market, format, { bypassResponseCache: true, cacheOnly: true });
      if (response.status !== 200) {
        await response.body?.cancel();
        console.warn(`[API /public/daily-export/${market.toLowerCase()}] stale refresh returned HTTP ${response.status}`);
        return;
      }
      // Reading chunk-by-chunk avoids allocating a second contiguous ArrayBuffer
      // for a gzip body already assembled into the response cache.
      await drainResponseBody(response);
    } catch (error) {
      console.warn(`[API /public/daily-export/${market.toLowerCase()}] stale refresh failed:`, error instanceof Error ? error.message : "unknown error");
    } finally {
      backgroundRefreshes.delete(refreshKey);
    }
  });
  backgroundRefreshQueue = refresh.catch(() => undefined);
  backgroundRefreshes.set(refreshKey, refresh);
}

function gzipJsonStream(
  items: AsyncIterable<string>,
  level: number,
  metrics: ExportPerformanceMetrics,
  poolDiagnostics: PoolDiagnostics,
  options: { discardOutput?: boolean; prefix?: string; suffix?: string } = {},
) {
  let compressor: ReturnType<typeof createGzip> | null = null;
  let stopHeartbeat = () => undefined;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const streamStartedAt = performance.now();
      let firstGzipByteAt: number | null = null;
      let firstTickerWriteAt: number | null = null;
      let gzipBytes = 0;
      const compressedChunks: Buffer[] = [];
      const activeCompressor = createGzip({
        level,
        // Production-payload streaming A/B favored windowBits 12 for both markets.
        windowBits: 12,
        memLevel: metrics.market === "US" ? 9 : 8,
        chunkSize: 64 * 1024,
        // Latest compact production replay was faster with default; filtered saved 0.4–1.6% bytes.
        strategy: zlibConstants.Z_DEFAULT_STRATEGY,
      });
      compressor = activeCompressor;
      let ended = false;
      let flushing = false;
      const heartbeat = setInterval(() => {
        if (ended || flushing) return;
        flushing = true;
        // A periodic heartbeat only needs to emit pending bytes; avoid the default Z_FULL_FLUSH, which resets compression history.
        activeCompressor.flush(zlibConstants.Z_SYNC_FLUSH, () => { flushing = false; });
      }, 5_000);
      stopHeartbeat = () => {
        ended = true;
        clearInterval(heartbeat);
      };
      activeCompressor.on("data", (chunk: Buffer) => {
        firstGzipByteAt ??= performance.now();
        gzipBytes += chunk.length;
        metrics.gzipOutputChunkCount += 1;
        // Retain zlib-owned buffers directly; cache assembly happens once at stream end.
        compressedChunks.push(chunk);
        if (!options.discardOutput) controller.enqueue(chunk);
      });
      activeCompressor.on("error", (error) => {
        stopHeartbeat();
        controller.error(error);
      });
      activeCompressor.on("end", () => {
        stopHeartbeat();
        const completedBytes = Buffer.concat(compressedChunks, gzipBytes);
        setCachedPublicDailyExport(metrics.market, metrics.format, completedBytes, { takeOwnership: true });
        const completedAt = performance.now();
        const processCpuUsage = process.cpuUsage(metrics.processCpuUsageStart);
        Object.assign(metrics, poolDiagnostics);
        const timing: CompletedPublicDailyExportTiming = {
          requestId: metrics.requestId,
          market: metrics.market,
          format: metrics.format,
          startedAt: metrics.requestStartedAtIso,
          completedAt: new Date().toISOString(),
          tickerCount: metrics.tickerCount,
          universeCacheStatus: metrics.universeCacheStatus,
          batchCount: metrics.batchCount,
          batchQueryCount: metrics.batchQueryCount,
          batchQueryCoalescedCount: metrics.batchQueryCoalescedCount,
          batchWaveCount: metrics.batchWaveCount,
          batchQuerySamples: metrics.batchQuerySamples,
          jsonMinifyDurationMs: Math.round(metrics.jsonMinifyDurationMs),
          gzipInputWriteCallbackDurationMs: Math.round(metrics.gzipInputWriteCallbackDurationMs),
          gzipFlushCallbackDurationMs: Math.round(metrics.gzipFlushCallbackDurationMs),
          gzipOutputChunkCount: metrics.gzipOutputChunkCount,
          gzipBatchWriteSamples: metrics.gzipBatchWriteSamples,
          universeQueryMs: Math.round(metrics.universeQueryMs),
          batchQueryWallMs: Math.round(metrics.batchQueryWallMs),
          batchQueryDurationMs: Math.round(metrics.batchQueryDurationMs),
          maxBatchQueryMs: Math.round(metrics.maxBatchQueryMs),
          poolAcquireDurationMs: Math.round(metrics.poolAcquireDurationMs),
          maxPoolAcquireMs: Math.round(metrics.maxPoolAcquireMs),
          queryExecutionDurationMs: Math.round(metrics.queryExecutionDurationMs),
          maxQueryExecutionMs: Math.round(metrics.maxQueryExecutionMs),
          poolTotalCountPeakObserved: metrics.poolTotalCountPeakObserved,
          poolIdleCountMinObserved: metrics.poolIdleCountMinObserved,
          poolWaitingCountPeakObserved: metrics.poolWaitingCountPeakObserved,
          timeToFirstGzipByteMs: firstGzipByteAt === null ? null : Math.round(firstGzipByteAt - metrics.requestStartedAt),
          timeToFirstTickerWriteMs: firstTickerWriteAt === null ? null : Math.round(firstTickerWriteAt - metrics.requestStartedAt),
          streamDurationMs: Math.round(completedAt - streamStartedAt),
          totalElapsedMs: Math.round(completedAt - metrics.requestStartedAt),
          // These are process-wide deltas; overlapping requests can contribute to the same interval.
          processCpuUserMs: Math.round(processCpuUsage.user / 1_000),
          processCpuSystemMs: Math.round(processCpuUsage.system / 1_000),
          gzipBytes,
        };
        recordCompletedPublicDailyExportTiming(timing);
        console.info(`[API /public/daily-export/${metrics.market.toLowerCase()}] performance`, {
          requestId: timing.requestId,
          market: metrics.market,
          format: metrics.format,
          tickerCount: metrics.tickerCount,
          universeCacheStatus: metrics.universeCacheStatus,
          batchCount: metrics.batchCount,
          universeQueryMs: Math.round(metrics.universeQueryMs),
          batchQueryCount: metrics.batchQueryCount,
          batchQueryCoalescedCount: metrics.batchQueryCoalescedCount,
          batchWaveCount: metrics.batchWaveCount,
          batchQuerySamples: metrics.batchQuerySamples,
          jsonMinifyDurationMs: timing.jsonMinifyDurationMs,
          gzipInputWriteCallbackDurationMs: timing.gzipInputWriteCallbackDurationMs,
          gzipFlushCallbackDurationMs: timing.gzipFlushCallbackDurationMs,
          gzipOutputChunkCount: timing.gzipOutputChunkCount,
          gzipBatchWriteSamples: timing.gzipBatchWriteSamples,
          batchQueryWallMs: Math.round(metrics.batchQueryWallMs),
          batchQueryDurationMs: Math.round(metrics.batchQueryDurationMs),
          maxBatchQueryMs: Math.round(metrics.maxBatchQueryMs),
          poolAcquireDurationMs: Math.round(metrics.poolAcquireDurationMs),
          maxPoolAcquireMs: Math.round(metrics.maxPoolAcquireMs),
          queryExecutionDurationMs: Math.round(metrics.queryExecutionDurationMs),
          maxQueryExecutionMs: Math.round(metrics.maxQueryExecutionMs),
          poolTotalCountPeakObserved: metrics.poolTotalCountPeakObserved,
          poolIdleCountMinObserved: metrics.poolIdleCountMinObserved,
          poolWaitingCountPeakObserved: metrics.poolWaitingCountPeakObserved,
          timeToFirstGzipByteMs: timing.timeToFirstGzipByteMs,
          timeToFirstTickerWriteMs: timing.timeToFirstTickerWriteMs,
          streamDurationMs: timing.streamDurationMs,
          totalElapsedMs: timing.totalElapsedMs,
          processCpuUserMs: timing.processCpuUserMs,
          processCpuSystemMs: timing.processCpuSystemMs,
          gzipBytes: timing.gzipBytes,
        });
        controller.close();
      });

      const write = (chunk: string | Buffer) => new Promise<void>((resolve, reject) => {
        const writeStartedAt = performance.now();
        activeCompressor.write(chunk, (error) => {
          metrics.gzipInputWriteCallbackDurationMs += performance.now() - writeStartedAt;
          if (error) reject(error);
          else resolve();
        });
      });
      const flush = () => new Promise<void>((resolve) => {
        const flushStartedAt = performance.now();
        activeCompressor.flush(() => {
          metrics.gzipFlushCallbackDurationMs += performance.now() - flushStartedAt;
          resolve();
        });
      });

      void (async () => {
        await write(options.prefix ?? "[");
        await flush();
        let hasWrittenBatch = false;
        let batchIndex = 0;
        let pendingBatchWrite: Promise<void> | null = null;
        for await (const batchItems of items) {
          if (!batchItems) continue;
          firstTickerWriteAt ??= performance.now();
          const minifyStartedAt = performance.now();
          const minifiedBatch = minifyPublicDailyExportBatch(batchItems);
          const minifyMs = performance.now() - minifyStartedAt;
          metrics.jsonMinifyDurationMs += minifyMs;
          // Minify the next ready DB batch while zlib processes the previous one.
          // Keep at most one batch write pending to bound additional memory.
          if (pendingBatchWrite) await pendingBatchWrite;
          if (hasWrittenBatch) await write(",");
          const currentBatchIndex = batchIndex;
          const writeStartedAt = performance.now();
          pendingBatchWrite = write(minifiedBatch).then(() => {
            metrics.gzipBatchWriteSamples.push({
              batchIndex: currentBatchIndex,
              inputCodeUnits: batchItems.length,
              minifiedBytes: minifiedBatch.length,
              minifyMs: Number(minifyMs.toFixed(2)),
              writeCallbackMs: Number((performance.now() - writeStartedAt).toFixed(2)),
            });
          });
          batchIndex += 1;
          hasWrittenBatch = true;
        }
        if (pendingBatchWrite) await pendingBatchWrite;
        activeCompressor.end(options.suffix ?? "]");
      })().catch((error: unknown) => activeCompressor.destroy(error instanceof Error ? error : new Error("GZIP_STREAM_FAILED")));
    },
    cancel() {
      stopHeartbeat();
      compressor?.destroy();
    },
  });
}

function errorResponse() {
  return Response.json({ ok: false, error: "DAILY_EXPORT_UNAVAILABLE" }, {
    status: 503,
    headers: { "cache-control": "no-store" },
  });
}

export async function getPublicDailyExport(
  market: ExportMarket,
  format: PublicDailyExportFormat = "compact-v2",
  options: { bypassResponseCache?: boolean; cacheOnly?: boolean } = {},
) {
  const cached = options.bypassResponseCache ? null : getCachedPublicDailyExport(market, format, { copyBytes: false });
  if (cached) {
    if (cached.state === "STALE") startBackgroundRefresh(market, format);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        // This response borrows the cache-owned immutable bytes; avoid copying multi-megabyte gzip bodies.
        controller.enqueue(cached.bytes);
        controller.close();
      },
    });
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": "application/gzip",
        "content-disposition": `attachment; filename="daily-candles-${market.toLowerCase()}${format === "full" ? "" : `-${format}`}.json.gz"`,
        "cache-control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        pragma: "no-cache",
        expires: "0",
        "x-content-type-options": "nosniff",
        "x-accel-buffering": "no",
        "x-public-daily-export-cache": cached.state,
      },
    });
  }
  const requestStartedAt = performance.now();
  const requestId = randomUUID();
  const requestStartedAtIso = new Date().toISOString();
  const processCpuUsageStart = process.cpuUsage();
  const { batchSize, compactBatchSize, firstBatchSize, compactFirstBatchSize } = EXPORT_CONFIG[market];
  const selectedBatchSize = format !== "full" ? compactBatchSize ?? batchSize : batchSize;
  const selectedFirstBatchSize = format !== "full" ? compactFirstBatchSize ?? firstBatchSize : firstBatchSize;
  try {
    const pool = getPool();
    const poolDiagnostics: PoolDiagnostics = {
      poolAcquireDurationMs: 0,
      maxPoolAcquireMs: 0,
      queryExecutionDurationMs: 0,
      maxQueryExecutionMs: 0,
      poolTotalCountPeakObserved: pool.totalCount,
      poolIdleCountMinObserved: pool.idleCount,
      poolWaitingCountPeakObserved: pool.waitingCount,
    };
    const universeQueryStartedAt = performance.now();
    const eligible = await getOrLoadPublicDailyExportUniverse(market, async () => {
      const result = await queryWithPoolDiagnostics(pool, poolDiagnostics, (client) => queryEligibleUniverse(client, market));
      return result.rows;
    });
    const metrics: ExportPerformanceMetrics = {
      requestId,
      market,
      format,
      requestStartedAt,
      requestStartedAtIso,
      processCpuUsageStart,
      tickerCount: eligible.rows.length,
      universeCacheStatus: eligible.status,
      batchCount: 0,
      universeQueryMs: performance.now() - universeQueryStartedAt,
      batchQueryCount: 0,
      batchQueryCoalescedCount: 0,
      batchWaveCount: 0,
      batchQuerySamples: [],
      jsonMinifyDurationMs: 0,
      gzipInputWriteCallbackDurationMs: 0,
      gzipFlushCallbackDurationMs: 0,
      gzipOutputChunkCount: 0,
      gzipBatchWriteSamples: [],
      batchQueryWallMs: 0,
      batchQueryDurationMs: 0,
      maxBatchQueryMs: 0,
      ...poolDiagnostics,
    };
    if (eligible.rows.length === 0) return errorResponse();

    const chunks: ExportKey[][] = [];
    let chunkStart = 0;
    if (selectedFirstBatchSize && eligible.rows.length > selectedFirstBatchSize) {
      chunks.push(eligible.rows.slice(0, selectedFirstBatchSize));
      chunkStart = selectedFirstBatchSize;
    }
    for (let index = chunkStart; index < eligible.rows.length; index += selectedBatchSize) {
      chunks.push(eligible.rows.slice(index, index + selectedBatchSize));
    }
    metrics.batchCount = chunks.length;
    const concurrency = market === "US" ? 10 : 5;
    const compactCandleSchema = format === "compact"
      ? `, 'candleEncoding', 'tuple-v1',
                   'candleFields', json_build_array('date', 'open', 'high', 'low', 'close', 'volume', 'tradingValue', 'fetchedAt')`
      : "";
    const isColumnarFormat = format === "compact-v3" || format === "compact-v4";
    const items = (async function* (): AsyncGenerator<string> {
      for (let offset = 0; offset < chunks.length; offset += concurrency) {
        const waveStartedAt = performance.now();
        const chunkPromises = chunks.slice(offset, offset + concurrency).map(async (keys) => {
          const queryStartedAt = performance.now();
          try {
            // node-postgres caches a named prepared statement per connection.
            // Format-specific SQL texts must not share a prepared statement name.
            const queryName = `public-daily-export-${market.toLowerCase()}-${format}-batch-v${isColumnarFormat ? "1" : "4"}`;
            const serializedKeys = JSON.stringify(keys);
            const queryFlight = getOrLoadPublicDailyExportQuery(`${queryName}:${serializedKeys}`, () => queryWithPoolDiagnostics(pool, poolDiagnostics, (client) => client.query<ExportRow>({
              name: queryName,
              text: isColumnarFormat ? `/* public-daily-export-market: ${market.toLowerCase()} */
      WITH requested AS (
        SELECT market, code, name
          FROM jsonb_to_recordset($1::jsonb) AS item(market text, code text, name text)
      )
      SELECT json_build_object(
               'ticker', COALESCE(json_agg(json_build_array(r.market, r.code, r.name) ORDER BY r.market, r.code), '[]'::json),
               'marketCap', COALESCE(json_agg(json_build_array(
                 CASE WHEN f.market_cap > 0 AND f.market_cap < '1.7976931348623157e308'::double precision THEN f.market_cap ELSE NULL END,
                 COALESCE(NULLIF(f.currency, ''), CASE WHEN r.market IN ('KOSPI', 'KOSDAQ') THEN 'KRW' ELSE 'USD' END),
                 CASE WHEN f.observed_at IS NULL THEN NULL ELSE to_char(f.observed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
                 CASE WHEN f.fetched_at IS NULL THEN NULL ELSE to_char(f.fetched_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
               ) ORDER BY r.market, r.code), '[]'::json),
               'daily', COALESCE(json_agg(json_build_array(
                 ${format === "compact-v4" ? "candle_columns.candles" : "COALESCE(d.compact_candles, '[]'::json)"}, d.latest_candle_date,
                 CASE WHEN d.data_updated_at IS NULL THEN NULL ELSE to_char(d.data_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
                 COALESCE(d.returned_count, 0)::int
               ) ORDER BY r.market, r.code), '[]'::json)
             )::text AS items_json
        FROM requested r
        LEFT JOIN instrument_fundamental_snapshots f
          ON f.market = r.market AND f.code = r.code
        LEFT JOIN public_daily_export_candle_summaries d
          ON d.market = r.market AND d.code = r.code
        ${format === "compact-v4" ? `CROSS JOIN LATERAL (
          SELECT json_build_array(
            COALESCE(json_agg(c.candle -> 0 ORDER BY c.ordinality), '[]'::json),
            COALESCE(json_agg(c.candle -> 1 ORDER BY c.ordinality), '[]'::json),
            COALESCE(json_agg(c.candle -> 2 ORDER BY c.ordinality), '[]'::json),
            COALESCE(json_agg(c.candle -> 3 ORDER BY c.ordinality), '[]'::json),
            COALESCE(json_agg(c.candle -> 4 ORDER BY c.ordinality), '[]'::json),
            COALESCE(json_agg(c.candle -> 5 ORDER BY c.ordinality), '[]'::json),
            COALESCE(json_agg(c.candle -> 6 ORDER BY c.ordinality), '[]'::json),
            COALESCE(json_agg(c.candle -> 7 ORDER BY c.ordinality), '[]'::json)
          ) AS candles
          FROM json_array_elements(COALESCE(d.compact_candles, '[]'::json)) WITH ORDINALITY AS c(candle, ordinality)
        ) candle_columns ON TRUE` : ""}
              ` : `/* public-daily-export-market: ${market.toLowerCase()} */
      WITH requested AS (
        SELECT market, code, name
          FROM jsonb_to_recordset($1::jsonb) AS item(market text, code text, name text)
      )
      SELECT COALESCE(string_agg(row_to_json(payload)::text, ',' ORDER BY r.market, r.code), '') AS items_json
        FROM requested r
        LEFT JOIN instrument_fundamental_snapshots f
          ON f.market = r.market AND f.code = r.code
        LEFT JOIN public_daily_export_candle_summaries d
          ON d.market = r.market AND d.code = r.code
        CROSS JOIN LATERAL (
          SELECT json_build_object('market', r.market, 'code', r.code, 'name', r.name) AS ticker,
                 json_build_object(
                 'value', CASE
                   WHEN f.market_cap > 0
                    AND f.market_cap < '1.7976931348623157e308'::double precision THEN f.market_cap
                   ELSE NULL
                 END,
                 'currency', COALESCE(NULLIF(f.currency, ''), CASE WHEN r.market IN ('KOSPI', 'KOSDAQ') THEN 'KRW' ELSE 'USD' END),
                 'observedAt', CASE WHEN f.observed_at IS NULL THEN NULL ELSE to_char(f.observed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
                 'fetchedAt', CASE WHEN f.fetched_at IS NULL THEN NULL ELSE to_char(f.fetched_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
                 ) AS "marketCap",
                 json_build_object(
                 'candles', COALESCE(d.${format === "full" ? "full_candles" : "compact_candles"}, '[]'::json)${compactCandleSchema},
                 'metadata', json_build_object(
                   'latestCandleDate', d.latest_candle_date,
                   'dataUpdatedAt', CASE WHEN d.data_updated_at IS NULL THEN NULL ELSE to_char(d.data_updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
                   'returnedCount', COALESCE(d.returned_count, 0)::int
                 )
                 ) AS daily
        ) payload
              `,
              values: [serializedKeys],
            })));
            if (queryFlight.coalesced) metrics.batchQueryCoalescedCount += 1;
            const result = await queryFlight.promise;
            const resultCodeUnits = result.rows.reduce((total, row) => {
              if (typeof row.items_json === "string") return total + row.items_json.length;
              return total + (typeof row.item_json === "string" ? row.item_json.length : 0);
            }, 0);
            metrics.batchQuerySamples.push({
              completionMs: Math.round(performance.now() - queryStartedAt),
              resultCodeUnits,
            });
            return result;
          } finally {
            const queryDurationMs = performance.now() - queryStartedAt;
            metrics.batchQueryCount += 1;
            metrics.batchQueryDurationMs += queryDurationMs;
            metrics.maxBatchQueryMs = Math.max(metrics.maxBatchQueryMs, queryDurationMs);
            observePool(pool, poolDiagnostics);
          }
        });
        const waveResults = Promise.all(chunkPromises);
        void waveResults.then(() => {
          metrics.batchQueryWallMs += performance.now() - waveStartedAt;
          metrics.batchWaveCount += 1;
        }, () => undefined);

        // Preserve the public market/code order while emitting each completed
        // batch as soon as all preceding batches are ready. The remaining DB
        // queries in this wave continue concurrently during gzip streaming.
        for (const resultPromise of chunkPromises) {
          const result = await resultPromise;
          const itemsJson = result.rows[0]?.items_json;
          if (result.rows.length === 1 && typeof itemsJson === "string") {
            if (itemsJson.length === 0) throw new Error("EMPTY_PUBLIC_DAILY_EXPORT_BATCH");
            yield itemsJson;
          } else {
            for (const row of result.rows) {
              if (typeof row.item_json !== "string") throw new Error("EMPTY_PUBLIC_DAILY_EXPORT_BATCH");
              yield row.item_json;
            }
          }
        }
        await waveResults;
      }
    })();

    const filename = `daily-candles-${market.toLowerCase()}${format === "full" ? "" : `-${format}`}.json.gz`;
    const gzipLevel = getPublicDailyExportGzipLevel(market, format);
    return new Response(gzipJsonStream(items, gzipLevel, metrics, poolDiagnostics, {
      discardOutput: options.cacheOnly,
      ...(format === "compact-v3" ? { prefix: COMPACT_V3_PREFIX, suffix: "]}" } : {}),
      ...(format === "compact-v4" ? { prefix: COMPACT_V4_PREFIX, suffix: "]}" } : {}),
    }), {
      status: 200,
      headers: {
        "content-type": "application/gzip",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        pragma: "no-cache",
        expires: "0",
        "x-content-type-options": "nosniff",
        "x-accel-buffering": "no",
        "x-public-daily-export-cache": "MISS",
      },
    });
  } catch (error) {
    console.error(`[API /public/daily-export/${market.toLowerCase()}] Error:`, error instanceof Error ? error.message : "unknown error");
    return errorResponse();
  }
}

export function getPublicDailyExportFromRequest(market: ExportMarket, requestedFormat: string | null) {
  if (requestedFormat !== null && requestedFormat !== "full" && requestedFormat !== "compact" && requestedFormat !== "compact-v2" && requestedFormat !== "compact-v3" && requestedFormat !== "compact-v4") {
    return Response.json({ ok: false, error: "INVALID_FORMAT" }, {
      status: 400,
      headers: { "cache-control": "no-store" },
    });
  }
  return getPublicDailyExport(market, requestedFormat === "full" ? "full" : requestedFormat === "compact" ? "compact" : requestedFormat === "compact-v3" ? "compact-v3" : requestedFormat === "compact-v4" ? "compact-v4" : "compact-v2");
}
