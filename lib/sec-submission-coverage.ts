type SubmissionOutcome = {
  submissions?: { ok: boolean; submissions: number; inserted: number; source?: { fetchedAt?: unknown } };
};

/** Summarize actual submission sync outcomes independently of later processing. */
export function summarizeSecSubmissionCoverage(results: SubmissionOutcome[], configuredCikCount: number) {
  const successful = results.flatMap(result => result.submissions?.ok === true ? [result.submissions] : []);
  const failed = results.filter(result => result.submissions?.ok === false).length;
  const times = successful.flatMap(result => {
    const value = result.source?.fetchedAt;
    if (typeof value !== "string" && !(value instanceof Date)) return [];
    const time = new Date(value).getTime();
    return Number.isFinite(time) ? [time] : [];
  });
  const rawItemCount = successful.reduce((sum, result) => sum + result.submissions, 0);
  const upsertAffectedRowCount = successful.reduce((sum, result) => sum + result.inserted, 0);
  return {
    configuredCikCount, fetchSuccessCikCount: successful.length, fetchFailureCikCount: failed,
    unknownCikOutcomeCount: Math.max(0, configuredCikCount - successful.length - failed),
    submissionCount: rawItemCount, insertedSubmissionCount: upsertAffectedRowCount,
    rawItemCount, upsertAffectedRowCount,
    // A successful sync awaits archiveSecSourceSnapshot before returning.
    snapshotStoredCikCount: successful.length,
    fetchedAt: times.length ? new Date(times.reduce((latest, time) => Math.max(latest, time))).toISOString() : null,
  };
}
