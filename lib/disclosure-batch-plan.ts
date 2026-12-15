type DisclosureCounts = { rss: number; filings: number; sec: number };

/** Request only batches that can contain rows from each source. */
export function* disclosureBatchPlan(counts: DisclosureCounts, batchSize = 500) {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) throw new Error("INVALID_BATCH_SIZE");
  const maximum = Math.max(counts.rss, counts.filings, counts.sec);
  for (let skip = 0; skip < maximum; skip += batchSize) {
    const size = (count: number) => Math.min(batchSize, Math.max(0, count - skip));
    yield { skip, rss: size(counts.rss), filings: size(counts.filings), sec: size(counts.sec) };
  }
}
