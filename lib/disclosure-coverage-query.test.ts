import { PGlite } from "@electric-sql/pglite";
import { PgDialect } from "drizzle-orm/pg-core";
import { expect, it } from "vitest";
import { disclosureCoverageQuery } from "./disclosure-coverage-query";

it("selects the latest overlapping run per module with an indexed lookup", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE automation_runs (
      id bigint PRIMARY KEY, module_key text NOT NULL, status text NOT NULL,
      started_at timestamptz NOT NULL, finished_at timestamptz, summary jsonb NOT NULL);
      CREATE INDEX automation_runs_module_started_id_idx ON automation_runs(module_key, started_at DESC, id DESC);
      CREATE INDEX automation_runs_module_overlap_idx ON automation_runs(module_key, (COALESCE(finished_at, 'infinity'::timestamptz)), started_at DESC, id DESC);
      INSERT INTO automation_runs
      SELECT i, CASE i % 4 WHEN 0 THEN 'sec-realtime' WHEN 1 THEN 'market-rss' WHEN 2 THEN 'dart-realtime' ELSE 'other' END,
        'SUCCESS', timestamptz '2026-12-16 00:00Z' - i * interval '1 minute',
        timestamptz '2026-12-16 00:00Z' - i * interval '1 minute' + interval '1 second',
        jsonb_build_object('n', i) FROM generate_series(1, 30000) i;
      ANALYZE automation_runs;`);
    const from = new Date("2026-12-15T00:00:00Z"), to = new Date("2026-12-16T00:00:00Z");
    const keys = ["sec-realtime", "market-rss", "missing"];
    const query = new PgDialect().sqlToQuery(disclosureCoverageQuery(keys, from, to));
    const params = query.params.map(value => value instanceof Date ? value.toISOString() : value);
    const actual = (await db.query(query.sql + " ORDER BY wanted.module_key", params)).rows;
    const expected = (await db.query(`SELECT DISTINCT ON (module_key) module_key,id,status,started_at,finished_at,summary
      FROM automation_runs WHERE module_key = ANY($1::text[]) AND started_at < $2::timestamptz
        AND (finished_at IS NULL OR finished_at >= $3::timestamptz)
      ORDER BY module_key,started_at DESC,id DESC`, [keys, to.toISOString(), from.toISOString()])).rows;
    expect(actual).toEqual(expected);
    const plan = (await db.query("EXPLAIN (FORMAT JSON) " + query.sql, params)).rows;
    expect(JSON.stringify(plan)).toContain("automation_runs");
    const analyzed = (await db.query("EXPLAIN (ANALYZE, FORMAT JSON) " + query.sql, params)).rows[0] as Record<string, unknown>;
    const root = analyzed["QUERY PLAN"] as { Plan: Record<string, any> }[];
    function visited(node: Record<string, any>): number {
      return (node["Relation Name"] === "automation_runs"
        ? (node["Actual Rows"] + (node["Rows Removed by Filter"] ?? 0)) * node["Actual Loops"] : 0)
        + (node.Plans ?? []).reduce((sum: number, child: Record<string, any>) => sum + visited(child), 0);
    }
    const baselinePlan = (await db.query(`EXPLAIN (ANALYZE, FORMAT JSON)
      SELECT DISTINCT ON (module_key) module_key,id,status,started_at,finished_at,summary
      FROM automation_runs WHERE module_key = ANY($1::text[]) AND started_at < $2::timestamptz
        AND (finished_at IS NULL OR finished_at >= $3::timestamptz)
      ORDER BY module_key,started_at DESC,id DESC`, [keys, to.toISOString(), from.toISOString()])).rows[0] as Record<string, unknown>;
    const baselineRoot = baselinePlan["QUERY PLAN"] as { Plan: Record<string, any> }[];
    // EXPLAIN rounds per-loop averages, so allow a small margin.
    expect(visited(root[0].Plan)).toBeLessThan(10);
    expect(visited(baselineRoot[0].Plan)).toBeGreaterThan(1000);

    expect(() => disclosureCoverageQuery([], from, to)).toThrow("EMPTY_COVERAGE_MODULES");
  } finally { await db.close(); }
}, 30000);
