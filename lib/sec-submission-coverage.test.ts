import { describe, expect, it } from "vitest";
import { summarizeSecSubmissionCoverage } from "./sec-submission-coverage";
import { projectMarketRssSourceCoverage } from "./disclosure-source-coverage";

describe("SEC submission coverage", () => {
  it("records known sync results and keeps missing outcomes unknown", () => {
    const coverage = summarizeSecSubmissionCoverage([
      { submissions: { ok: true, submissions: 4, inserted: 4, source: { fetchedAt: "2026-12-16T01:00:00Z" } } },
      { submissions: { ok: false, submissions: 0, inserted: 0 } }, {},
    ], 3);
    expect(coverage).toMatchObject({ fetchSuccessCikCount: 1, fetchFailureCikCount: 1, unknownCikOutcomeCount: 1,
      rawItemCount: 4, upsertAffectedRowCount: 4, snapshotStoredCikCount: 1 });
    const run = { id: 1, status: "PARTIAL", startedAt: new Date("2026-12-16T01:00:00Z"),
      finishedAt: new Date("2026-12-16T01:01:00Z"), summary: { submissionCoverage: coverage } };
    const projected = projectMarketRssSourceCoverage(null, "SEC", null, run, {
      kind: "KST_CALENDAR_DAY", from: "2026-12-15T15:00:00Z", to: "2026-12-16T15:00:00Z",
    });
    expect(projected[0].latestAttempt).toMatchObject({ fetchState: "PARTIAL", persistState: "UNKNOWN", itemCount: 4 });
  });
  it("reports a complete successful sync without inferring absent timestamps", () => {
    expect(summarizeSecSubmissionCoverage([{ submissions: { ok: true, submissions: 0, inserted: 0 } }], 1))
      .toMatchObject({ unknownCikOutcomeCount: 0, snapshotStoredCikCount: 1, fetchedAt: null });
  });
});
