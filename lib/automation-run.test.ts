import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ finished: [] as Array<{ status: string; summary: Record<string, unknown> }>, progress: [] as Array<{ id: number | undefined; value: Record<string, unknown> }> }));

vi.mock("@/lib/automation-run-repository", () => ({
  finishAutomationRun: async (_id: number, status: string, summary: Record<string, unknown>) => { state.finished.push({ status, summary }); },
  startAutomationRun: async () => 1,
  updateAutomationRunProgress: async (id: number | undefined, value: Record<string, unknown>) => { state.progress.push({ id, value: { ...value, heartbeatAt: new Date().toISOString() } }); },
}));
vi.mock("@/lib/request-trace", () => ({ readRequestTrace: async () => null }));
vi.mock("@/lib/automation-completion-discord", () => ({ notifyAutomationCompletion: async () => ({ sent: false, skipped: true }) }));

import { compactAutomationSummary, withAutomationRun } from "./automation-run";

beforeEach(() => { state.finished = []; state.progress = []; });

describe("automation run result status", () => {
  it("persists bounded progress for an active run", async () => {
    await withAutomationRun("kr-daily-cache", async (reportProgress) => {
      reportProgress?.({ stage: "processing_instruments", processedCount: 100, totalCount: 200 });
      return { ok: true, instrumentCount: 200, successCount: 100, failureCount: 0 };
    });
    expect(state.progress).toHaveLength(2);
    expect(state.progress.at(-1)).toMatchObject({ id: 1, value: { stage: "processing_instruments", processedCount: 100, totalCount: 200 } });
    expect(state.progress.at(-1)?.value.heartbeatAt).toEqual(expect.any(String));
  });
  it("persists stage transitions immediately while keeping a stage heartbeat rate limit", async () => {
    await withAutomationRun("us-daily-cache", async (reportProgress) => {
      reportProgress?.({ stage: "planning", processedCount: 0, totalCount: 10 });
      reportProgress?.({ stage: "fetch_save", processedCount: 0, totalCount: 10 });
      reportProgress?.({ stage: "fetch_save", processedCount: 1, totalCount: 10 });
      reportProgress?.({ stage: "followups", processedCount: 10, totalCount: 10 });
      return { ok: true, instrumentCount: 10, successCount: 10, failureCount: 0 };
    });
    expect(state.progress.map((entry) => entry.value.stage)).toEqual(["starting", "planning", "fetch_save", "followups"]);
  });
  it("persists partial provider failures as PARTIAL rather than SUCCESS", async () => {
    await withAutomationRun("instrument-fundamentals", async () => ({ ok: false, instrumentCount: 10, successCount: 9, failureCount: 1 }));
    expect(state.finished.at(-1)?.status).toBe("PARTIAL");
  });

  it("persists a complete failure as FAILED", async () => {
    await withAutomationRun("instrument-fundamentals", async () => ({ ok: false, instrumentCount: 10, successCount: 0, failureCount: 10 }));
    expect(state.finished.at(-1)?.status).toBe("FAILED");
  });

  it("does not mark an explicitly incomplete run successful when counters omit provider failures", async () => {
    await withAutomationRun("instrument-fundamentals", async () => ({ ok: false, instrumentCount: 10, successCount: 9, failureCount: 0, unattemptedCount: 1 }));
    expect(state.finished.at(-1)?.status).toBe("PARTIAL");
  });

  it("persists an incomplete result without enough detail as PARTIAL, not SUCCESS", async () => {
    await withAutomationRun("instrument-fundamentals", async () => ({ ok: false, instrumentCount: 10, successCount: 9, failureCount: 0 }));
    expect(state.finished.at(-1)?.status).toBe("PARTIAL");
  });

  it("treats malformed result counters as incomplete instead of defaulting to SUCCESS", async () => {
    await withAutomationRun("instrument-fundamentals", async () => ({ ok: true, instrumentCount: "unknown", failureCount: 0 }));
    expect(state.finished.at(-1)?.status).toBe("PARTIAL");
  });

  it("retains SUCCESS for a fully successful result", async () => {
    await withAutomationRun("instrument-fundamentals", async () => ({ ok: true, instrumentCount: 10, successCount: 10, failureCount: 0 }));
    expect(state.finished.at(-1)?.status).toBe("SUCCESS");
  });

  it("records advisory-lock contention as SKIPPED, not a successful refresh", async () => {
    await withAutomationRun("instrument-fundamentals", async () => ({ ok: true, skipped: true, reason: "already_running" }));
    expect(state.finished.at(-1)?.status).toBe("SKIPPED");
    expect(state.finished.at(-1)?.summary.notifications).toMatchObject({ completion: { skipped: true, reason: "already_running" } });
  });
});

describe("automation run summary compaction", () => {
  it("stores array counts and only a small sample", () => {
    expect(compactAutomationSummary({ results: [{ ticker: "A" }, { ticker: "B" }, { ticker: "C" }, { ticker: "D" }] })).toEqual({
      results: { count: 4, sample: [{ ticker: "A" }, { ticker: "B" }, { ticker: "C" }] },
    });
  });

  it("preserves every bounded market aggregate for fundamentals diagnostics", () => {
    const markets = ["KOSPI", "KOSDAQ", "NAS", "NYS", "AMS"].map((market) => ({ market, instrumentCount: 100, failureCount: 1 }));
    expect(compactAutomationSummary({ markets })).toEqual({ markets });
  });

  it("limits oversized strings", () => {
    const value = compactAutomationSummary({ raw: "x".repeat(2_100) }) as { raw: string };
    expect(value.raw.length).toBe(2_001);
    expect(value.raw.endsWith("…")).toBe(true);
  });

});
