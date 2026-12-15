-- Support date-only disclosure counts and ordered SEC batches.
CREATE INDEX CONCURRENTLY IF NOT EXISTS sec_submissions_filing_accession_idx
  ON sec_submissions (filing_date, accession);
