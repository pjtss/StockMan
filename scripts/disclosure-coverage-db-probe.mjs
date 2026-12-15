import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { execFileSync } from "node:child_process";

// OCI-only, bounded read-only diagnostics. Never emit SQL, parameters or row data.
const emit = value => console.log("[DisclosurePlan] " + JSON.stringify(value));
const safeCode = error => /^[A-Z0-9_]{1,40}$/.test(error?.code ?? "") ? error.code : "PROBE_FAILED";
let client;
try {
  if (process.getuid?.() !== 0) throw new Error("root required");
  for (const unit of ["stockman-disclosure.timer", "stockman-disclosure.service"]) {
    try {
      const output = execFileSync("/usr/bin/systemctl", ["show", unit,
        "--property=ActiveState,SubState,Result,ExecMainStatus,ExecMainStartTimestamp,ExecMainExitTimestamp,LastTriggerUSec,NextElapseUSecRealtime"],
      { encoding: "utf8", timeout: 3000 });
      const properties = Object.fromEntries(output.trim().split("\n").filter(Boolean).map(line => {
        const split = line.indexOf("=");
        return [line.slice(0, split), line.slice(split + 1)];
      }));
      emit({ name: "disclosure-systemd", unit, properties });
    } catch (error) { emit({ name: "disclosure-systemd", unit, code: safeCode(error) }); }
  }
  try {
    const journal = execFileSync("/usr/bin/journalctl", ["--unit=stockman-disclosure.service", "--no-pager", "--output=cat", "--lines=30"],
      { encoding: "utf8", timeout: 3000, maxBuffer: 131072 });
    const outcomes = [...journal.matchAll(/\[Cron\] (sync-filings|sec-edgar) (success|failed|skipped)(?:-with-deferred)?/g)]
      .map(match => ({ endpoint: match[1], outcome: match[2] }));
    const httpStatuses = [...journal.matchAll(/(?:returned error: |HTTP\/\S+"?\s+)([45]\d\d)\b/g)].map(match => Number(match[1]));
    const categories = ["unbound variable", "No such file or directory", "Permission denied", "command not found"]
      .filter(value => journal.includes(value));
    emit({ name: "disclosure-journal-summary", outcomes: outcomes.slice(-8), httpStatuses: httpStatuses.slice(-8), categories });
  } catch (error) { emit({ name: "disclosure-journal-summary", code: safeCode(error) }); }
  const { DATABASE_URL } = parseEnv(readFileSync("/etc/stockman/stockman.env", "utf8"));
  if (!DATABASE_URL) throw new Error("configuration required");
  const uid = Number(execFileSync("/usr/bin/id", ["-u", "stockman"], { encoding: "utf8" }).trim());
  const gid = Number(execFileSync("/usr/bin/id", ["-g", "stockman"], { encoding: "utf8" }).trim());
  process.initgroups("stockman", gid);
  process.setgid(gid);
  process.setuid(uid);
  const { Client } = createRequire(process.cwd() + "/server.js")("pg");
  const local = ["localhost", "127.0.0.1"].includes(new URL(DATABASE_URL).hostname);
  client = new Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5000,
    ...(local ? {} : { ssl: { rejectUnauthorized: false } }) });
  await client.connect();
  const visit = node => ({
    type: node["Node Type"], relation: node["Relation Name"], index: node["Index Name"],
    cost: node["Total Cost"], estimatedRows: node["Plan Rows"],
    rows: node["Actual Rows"], loops: node["Actual Loops"], removed: node["Rows Removed by Filter"],
    hits: node["Shared Hit Blocks"], reads: node["Shared Read Blocks"],
    children: (node.Plans ?? []).map(visit),
  });
  const indexes = (await client.query(`SELECT c.relname AS name, i.indisvalid AS valid, i.indisready AS ready
    FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
    WHERE i.indrelid='automation_runs'::regclass ORDER BY c.relname`)).rows;
  emit({ name: "automation-indexes", indexes });
  const locks = (await client.query(`SELECT mode, granted, count(*)::int AS count FROM pg_locks
    WHERE relation='automation_runs'::regclass GROUP BY mode,granted ORDER BY mode,granted`)).rows;
  emit({ name: "automation-locks", locks });
  // Inspect the latest attempts independently of the public query window.
  // Return metadata only, even when a run summary contains provider responses.
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '3000ms'");
    await client.query("SET LOCAL lock_timeout = '1000ms'");
    const attempts = (await client.query(`WITH wanted(module_key) AS (
      VALUES ('sec-realtime'), ('sec-edgar'), ('dart-realtime'), ('market-rss')
    ) SELECT wanted.module_key, r.status, r.started_at, r.finished_at,
      COALESCE(r.summary ? 'submissionCoverage', false) AS has_submission_coverage
      FROM wanted LEFT JOIN LATERAL (
        SELECT status, started_at, finished_at, summary FROM automation_runs
        WHERE module_key = wanted.module_key ORDER BY started_at DESC, id DESC LIMIT 1
      ) r ON true ORDER BY wanted.module_key`)).rows;
    emit({ name: "latest-disclosure-attempts", attempts });
  } catch (error) {
    emit({ name: "latest-disclosure-attempts", code: safeCode(error) });
  } finally { await client.query("ROLLBACK").catch(() => {}); }
  const window = (await client.query(`SELECT
    (date_trunc('day', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul') AS day_start,
    (date_trunc('day', now() AT TIME ZONE 'Asia/Seoul') + interval '1 day') AT TIME ZONE 'Asia/Seoul' AS day_end,
    (now() AT TIME ZONE 'Asia/Seoul')::date AS filing_date`)).rows[0];
  const probes = [
    ["sec-day-count", "SELECT count(*) FROM sec_submissions WHERE filing_date = $1::date", [window.filing_date]],
    ["coverage-overlap-index", `WITH wanted(module_key) AS (VALUES ($1::text))
      SELECT wanted.module_key,r.id,r.status,r.started_at,r.finished_at,r.summary
      FROM wanted CROSS JOIN LATERAL (
        SELECT id,status,started_at,finished_at,summary FROM automation_runs
        WHERE id = COALESCE(
          (SELECT id FROM automation_runs WHERE module_key = wanted.module_key
            AND started_at >= $3 AND started_at < $2
            AND COALESCE(finished_at, 'infinity'::timestamptz) >= $3
            ORDER BY started_at DESC,id DESC LIMIT 1),
          (WITH candidates AS MATERIALIZED (
            SELECT id,started_at FROM automation_runs WHERE module_key = wanted.module_key
              AND started_at < $3 AND COALESCE(finished_at, 'infinity'::timestamptz) >= $3
          ) SELECT id FROM candidates ORDER BY started_at DESC,id DESC LIMIT 1)
        ) LIMIT 1
      ) r`, ["sec-realtime", window.day_end, window.day_start]],
  ];
  for (const [name, statement, values] of probes) {
    const start = Date.now();
    try {
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL statement_timeout = '8000ms'");
      await client.query("SET LOCAL lock_timeout = '1000ms'");
      const estimate = (await client.query("EXPLAIN (FORMAT JSON) " + statement, values)).rows[0]["QUERY PLAN"][0];
      emit({ name, estimate: visit(estimate.Plan) });
      const result = (await client.query("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) " + statement, values)).rows[0]["QUERY PLAN"][0];
      emit({ name, executionMs: result["Execution Time"], planningMs: result["Planning Time"], plan: visit(result.Plan) });
    } catch (error) {
      emit({ name, code: safeCode(error), elapsedMs: Date.now() - start });
    } finally { await client.query("ROLLBACK").catch(() => {}); }
  }
} catch (error) {
  emit({ phase: "error", code: safeCode(error) });
  process.exitCode = 1;
} finally { if (client) await client.end().catch(() => {}); }
