import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";

it("uses the filing-date index for SEC disclosure counts and ordered batches", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE sec_submissions (accession text PRIMARY KEY, filing_date date NOT NULL);
      INSERT INTO sec_submissions SELECT 'a' || i, date '2026-12-16' - (i % 365)
        FROM generate_series(1, 50000) i;
      ANALYZE sec_submissions;`);
    const query = "SELECT accession FROM sec_submissions WHERE filing_date = date '2026-12-16' ORDER BY filing_date DESC, accession ASC LIMIT 500";
    const before = (await db.query(query)).rows;
    const migration = await readFile("db/migration/V207__sec_disclosure_filing_date_index.sql", "utf8");
    // PGlite has one connection. Production uses the concurrent migration.
    await db.exec(migration.replace("INDEX CONCURRENTLY", "INDEX"));
    await db.exec("ANALYZE sec_submissions");
    const plan = (await db.query("EXPLAIN (FORMAT JSON) " + query)).rows;
    expect(JSON.stringify(plan)).toContain("sec_submissions_filing_accession_idx");
    expect((await db.query(query)).rows).toEqual(before);
    expect(migration).toContain("CREATE INDEX CONCURRENTLY IF NOT EXISTS");
  } finally { await db.close(); }
}, 30000);
