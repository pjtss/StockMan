import { sql, type SQL } from "drizzle-orm";

/** Prefer runs started in the window. Search older overlapping runs only when needed.
 * The materialized fallback bounds historical scans using the completion-time index.
 */
export function disclosureCoverageQuery(keys: string[], from: Date, to: Date): SQL {
  if (!keys.length) throw new Error("EMPTY_COVERAGE_MODULES");
  const modules = sql.join([...new Set(keys)].map(key => sql`(${key}::text)`), sql`, `);
  return sql`WITH wanted(module_key) AS (VALUES ${modules})
    SELECT wanted.module_key, r.id, r.status, r.started_at, r.finished_at, r.summary
    FROM wanted CROSS JOIN LATERAL (
      SELECT id, status, started_at, finished_at, summary FROM automation_runs
      WHERE id = COALESCE(
        (SELECT id FROM automation_runs
         WHERE module_key = wanted.module_key AND started_at >= ${from}::timestamptz AND started_at < ${to}::timestamptz
           AND COALESCE(finished_at, 'infinity'::timestamptz) >= ${from}::timestamptz
         ORDER BY started_at DESC, id DESC LIMIT 1),
        (WITH candidates AS MATERIALIZED (
           SELECT id, started_at FROM automation_runs
           WHERE module_key = wanted.module_key AND started_at < ${from}::timestamptz
             AND COALESCE(finished_at, 'infinity'::timestamptz) >= ${from}::timestamptz
         ) SELECT id FROM candidates ORDER BY started_at DESC, id DESC LIMIT 1)
      ) LIMIT 1
    ) r`;
}
