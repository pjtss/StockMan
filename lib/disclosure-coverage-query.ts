import { sql, type SQL } from "drizzle-orm";

/** Select the latest overlapping run per requested module using the module/time index. */
export function disclosureCoverageQuery(keys: string[], from: Date, to: Date): SQL {
  if (!keys.length) throw new Error("EMPTY_COVERAGE_MODULES");
  const modules = sql.join([...new Set(keys)].map(key => sql`(${key}::text)`), sql`, `);
  return sql`WITH wanted(module_key) AS (VALUES ${modules})
    SELECT wanted.module_key, r.id, r.status, r.started_at, r.finished_at, r.summary
    FROM wanted CROSS JOIN LATERAL (
      SELECT id, status, started_at, finished_at, summary FROM automation_runs
      WHERE module_key = wanted.module_key AND started_at < ${to}::timestamptz
        AND (finished_at IS NULL OR finished_at >= ${from}::timestamptz)
      ORDER BY started_at DESC, id DESC LIMIT 1
    ) r`;
}
