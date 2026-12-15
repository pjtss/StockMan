import { describe, expect, it } from "vitest";
import { Client } from "pg";
import { disclosureBatchPlan } from "./disclosure-batch-plan";

const url = process.env.DISCLOSURE_TEST_DATABASE_URL;
describe.skipIf(!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname))("disclosure batches on PostgreSQL", () => {
  it("returns the same rows with no reads after a source is exhausted", async () => {
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      await client.query(`CREATE TEMP TABLE disclosure_batch_test (source int, id int) ON COMMIT DROP;
        INSERT INTO disclosure_batch_test SELECT 0, i FROM generate_series(1,1001) i;
        INSERT INTO disclosure_batch_test SELECT 1, i FROM generate_series(1,10) i`);
      const counts = { rss: 1001, filings: 10, sec: 0 };
      async function read(optimized: boolean) {
        const rows: string[] = [];
        let queries = 0;
        for (const batch of disclosureBatchPlan(counts)) {
          for (const [source, needed] of [batch.rss, batch.filings, batch.sec].entries()) {
            if (optimized && !needed) continue;
            const result = await client.query("SELECT source,id FROM disclosure_batch_test WHERE source=$1 ORDER BY id LIMIT 500 OFFSET $2", [source, batch.skip]);
            queries++;
            rows.push(...result.rows.map(row => row.source + ":" + row.id));
          }
        }
        return { rows, queries };
      }
      const before = await read(false), after = await read(true);
      expect(after.rows).toEqual(before.rows);
      expect(before.queries).toBe(9);
      expect(after.queries).toBe(4);
    } finally {
      await client.query("ROLLBACK");
      await client.end();
    }
  }, 60000);
});
