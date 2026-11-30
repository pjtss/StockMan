import { describe, expect, it } from "vitest";
import { getRecentPublicDailyExportTimings, recordCompletedPublicDailyExportTiming, type CompletedPublicDailyExportTiming } from "./public-daily-export-timing";

const timing = (requestId: string, market: "KR" | "US"): CompletedPublicDailyExportTiming => ({
  requestId,
  market,
  format: "compact",
  startedAt: "2026-11-27T00:00:00.000Z",
  completedAt: "2026-11-27T00:00:01.000Z",
  tickerCount: 1,
  universeCacheStatus: "MISS",
  batchCount: 1,
  batchQueryCount: 1,
  batchQueryCoalescedCount: 0,
  batchWaveCount: 1,
  batchQuerySamples: [{ completionMs: 1, resultCodeUnits: 100 }],
  jsonReconstructionDurationMs: 1,
  jsonMinifyDurationMs: 1,
  gzipInputWriteCallbackDurationMs: 1,
  gzipFlushCallbackDurationMs: 1,
  gzipOutputChunkCount: 1,
  gzipBatchWriteSamples: [{ batchIndex: 0, inputCodeUnits: 100, minifiedBytes: 90, minifyMs: 1, writeCallbackMs: 1 }],
  universeQueryMs: 1,
  batchQueryWallMs: 1,
  batchQueryDurationMs: 1,
  maxBatchQueryMs: 1,
  poolAcquireDurationMs: 1,
  maxPoolAcquireMs: 1,
  queryExecutionDurationMs: 1,
  maxQueryExecutionMs: 1,
  poolTotalCountPeakObserved: 1,
  poolIdleCountMinObserved: 0,
  poolWaitingCountPeakObserved: 0,
  timeToFirstGzipByteMs: 1,
  timeToFirstTickerWriteMs: 1,
  streamDurationMs: 1,
  totalElapsedMs: 1,
  processCpuUserMs: 1,
  processCpuSystemMs: 1,
  gzipBytes: 1,
});

describe("public daily export timing buffer", () => {
  it("bounds retained samples and returns newest entries per market first", () => {
    for (let index = 0; index < 35; index += 1) {
      recordCompletedPublicDailyExportTiming(timing(`kr-${index}`, "KR"));
    }
    recordCompletedPublicDailyExportTiming(timing("us-0", "US"));
    recordCompletedPublicDailyExportTiming(timing("us-1", "US"));

    expect(getRecentPublicDailyExportTimings("KR").map((sample) => sample.requestId))
      .toEqual(["kr-34", "kr-33", "kr-32", "kr-31", "kr-30", "kr-29", "kr-28", "kr-27", "kr-26", "kr-25"]);
    expect(getRecentPublicDailyExportTimings("US").map((sample) => sample.requestId)).toEqual(["us-1", "us-0"]);
  });
});
