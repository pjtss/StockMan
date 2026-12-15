import { Client } from "pg";
import { describe, expect, it } from "vitest";

const url = process.env.DISCLOSURE_TEST_DATABASE_URL;
describe.skipIf(!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname))("RSS hydration by selected IDs", () => {
  it("returns the same rows without repeating search and ordering work", async () => {
    const db = new Client({ connectionString: url });
    await db.connect();
    try {
      await db.query(`BEGIN ISOLATION LEVEL REPEATABLE READ;
        CREATE TEMP TABLE rss_hydration_probe (id integer PRIMARY KEY, source text NOT NULL,
          external_id text NOT NULL, published_at timestamptz NOT NULL, content text NOT NULL) ON COMMIT DROP;
        INSERT INTO rss_hydration_probe SELECT i, 'SEC_EDGAR', i::text,
          timestamptz '2026-12-16 12:00Z' - i * interval '1 second', repeat('match ', 500)
          FROM generate_series(1,10000) i;
        ANALYZE rss_hydration_probe;`);
      const selected = (await db.query(`SELECT id FROM rss_hydration_probe
        WHERE source=$1 AND published_at >= $2 AND position(lower($3) in lower(content)) > 0
        ORDER BY published_at DESC,external_id,source,id LIMIT 200 OFFSET 1800`,
        ["SEC_EDGAR", "2026-12-15T00:00:00Z", "match"])).rows.map(row => row.id);
      const previous = `SELECT * FROM rss_hydration_probe WHERE id=ANY($1::int[]) AND source=$2
        AND published_at >= $3 AND position(lower($4) in lower(content)) > 0
        ORDER BY published_at DESC,external_id,source,id`;
      const current = "SELECT * FROM rss_hydration_probe WHERE id=ANY($1::int[])";
      const oldParams = [selected, "SEC_EDGAR", "2026-12-15T00:00:00Z", "match"];
      const before = (await db.query(previous, oldParams)).rows;
      const after = (await db.query(current, [selected])).rows;
      const byId = (a: { id: number }, b: { id: number }) => a.id - b.id;
      expect([...after].sort(byId)).toEqual([...before].sort(byId));
      async function plan(sql: string, params: unknown[]) {
        return (await db.query("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) " + sql, params)).rows[0]["QUERY PLAN"][0];
      }
      const oldPlan = await plan(previous, oldParams), newPlan = await plan(current, [selected]);
      const sorts = (node: any): number => Number(node["Node Type"] === "Sort") + (node.Plans ?? []).reduce((n: number, child: any) => n + sorts(child), 0);
      expect(sorts(oldPlan.Plan)).toBeGreaterThan(0);
      expect(sorts(newPlan.Plan)).toBe(0);
      process.stdout.write(`RSS hydration sort nodes: ${sorts(oldPlan.Plan)} -> ${sorts(newPlan.Plan)}; ms: ${oldPlan["Execution Time"]} -> ${newPlan["Execution Time"]}\n`);
    } finally {
      await db.query("ROLLBACK");
      await db.end();
    }
  }, 60000);
});
