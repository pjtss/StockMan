import { Client } from "pg";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { disclosureCoverageQuery } from "./disclosure-coverage-query";

const url = process.env.DISCLOSURE_OVERLAP_TEST_DATABASE_URL;
describe.skipIf(!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname))("coverage overlap index", () => {
  it("preserves boundary and open runs while bounding stale history scans", async () => {
    const db = new Client({ connectionString: url });
    await db.connect();
    try {
      await db.query(`BEGIN;
        CREATE TEMP TABLE automation_runs (id bigint PRIMARY KEY, module_key text NOT NULL,
          status text NOT NULL, started_at timestamptz NOT NULL, finished_at timestamptz, summary jsonb NOT NULL) ON COMMIT DROP;
        CREATE INDEX ON automation_runs(module_key, started_at DESC);
        INSERT INTO automation_runs SELECT i,'sec-realtime','SUCCESS',
          timestamptz '2025-01-01Z' - i * interval '1 minute',
          timestamptz '2025-01-01Z' - i * interval '1 minute' + interval '1 second', '{}'::jsonb
          FROM generate_series(1,100000) i;
        INSERT INTO automation_runs SELECT 200000+i,'hot-module','SUCCESS',
          timestamptz '2026-12-15Z' + i * interval '1 second',
          timestamptz '2026-12-15Z' + i * interval '1 second' + interval '1 second', '{}'::jsonb
          FROM generate_series(1,20000) i;
        INSERT INTO automation_runs VALUES
          (100001,'dart-realtime','SUCCESS','2026-12-14Z','2026-12-15Z','{}'),
          (100002,'market-rss','RUNNING','2026-12-15Z',NULL,'{}'),
          (100003,'market-rss','SUCCESS','2026-12-15Z','2026-12-16Z','{}'),
          (100004,'market-rss','SUCCESS','2026-12-16Z','2026-12-17Z','{}');`);
      const migration = readFileSync("db/migration/V208__automation_run_overlap_index.sql", "utf8");
      await db.query(migration.replaceAll("CONCURRENTLY ", ""));
      await db.query("ANALYZE automation_runs");
      const from = new Date("2026-12-15T00:00:00Z"), to = new Date("2026-12-16T00:00:00Z");
      const keys = ["sec-realtime", "dart-realtime", "market-rss"];
      const q = new PgDialect().sqlToQuery(disclosureCoverageQuery(keys, from, to));
      const params = q.params.map(v => v instanceof Date ? v.toISOString() : v);
      const baseline = `SELECT DISTINCT ON (module_key) module_key,id,status,started_at,finished_at,summary
        FROM automation_runs WHERE module_key = ANY($1::text[]) AND started_at < $2::timestamptz
          AND (finished_at IS NULL OR finished_at >= $3::timestamptz)
        ORDER BY module_key,started_at DESC,id DESC`;
      const old = (await db.query(baseline, [keys, to, from])).rows;
      expect((await db.query(q.sql + " ORDER BY wanted.module_key", params)).rows).toEqual(old);
      const previous = `SELECT id,status,started_at,finished_at,summary FROM automation_runs
        WHERE module_key = $1 AND started_at < $2 AND (finished_at IS NULL OR finished_at >= $3)
        ORDER BY started_at DESC,id DESC LIMIT 1`;
      async function visited(sql: string, values: unknown[]) {
        const plan = (await db.query("EXPLAIN (ANALYZE, FORMAT JSON) " + sql, values)).rows[0]["QUERY PLAN"][0].Plan;
        function walk(n: any): number {
          return (n["Relation Name"] === "automation_runs"
            ? (n["Actual Rows"] + (n["Rows Removed by Filter"] ?? 0)) * n["Actual Loops"] : 0)
            + (n.Plans ?? []).reduce((sum: number, child: any) => sum + walk(child), 0);
        }
        return walk(plan);
      }
      const before = await visited(previous, ["sec-realtime", to, from]);
      const after = await visited(q.sql, params);
      process.stdout.write(`coverage rows: ${before} -> ${after}\n`);
      expect(after).toBeLessThan(before / 100);
      const hot = new PgDialect().sqlToQuery(disclosureCoverageQuery(["hot-module"], from, to));
      const hotParams = hot.params.map(v => v instanceof Date ? v.toISOString() : v);
      const hotRows = await visited(hot.sql, hotParams);
      process.stdout.write(`recent coverage rows: ${hotRows}\n`);
      expect(hotRows).toBeLessThan(1000);
    } finally {
      await db.query("ROLLBACK");
      await db.end();
    }
  }, 60000);
});
