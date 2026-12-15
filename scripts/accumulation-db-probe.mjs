import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseEnv } from "node:util";

// Executed on OCI through the existing deployment SSH connection. Never print
// connection strings, SQL, plan filters, row values or exception messages.
const emit = data => console.log("[AccumulationPlan] " + JSON.stringify(data));
const safeCode = error => /^[A-Z0-9_]{1,40}$/.test(error?.code ?? "") ? error.code : "PROBE_FAILED";
let client;
try {
  if (process.getuid?.() !== 0) throw new Error("root required to read service environment");
  const { DATABASE_URL } = parseEnv(readFileSync("/etc/stockman/stockman.env", "utf8"));
  const payload = JSON.parse(readFileSync(process.argv[2], "utf8"));
  if (!DATABASE_URL || !Array.isArray(payload) || payload.length !== 2) throw new Error("invalid configuration");
  const uid = Number(execFileSync("/usr/bin/id", ["-u", "stockman"], { encoding: "utf8" }).trim());
  const gid = Number(execFileSync("/usr/bin/id", ["-g", "stockman"], { encoding: "utf8" }).trim());
  process.initgroups("stockman", gid);
  process.setgid(gid);
  process.setuid(uid);
  const require = createRequire(process.cwd() + "/server.js");
  const { Client } = require("pg");
  const local = ["localhost", "127.0.0.1"].includes(new URL(DATABASE_URL).hostname);
  client = new Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5000, ...(local ? {} : { ssl: { rejectUnauthorized: false } }) });
  await client.connect();
  for (const { region, sql, values } of payload) {
    if (!["KR", "US"].includes(region)) throw new Error("invalid region");
    const boundary = sql.indexOf("SELECT e.market");
    if (boundary < 0) throw new Error("invalid query shape");
    for (const sample of ["eligible-count", 1, 10, 100]) {
      const started = Date.now();
      try {
        await client.query("BEGIN READ ONLY");
        await client.query("SET LOCAL statement_timeout = '5000ms'");
        if (sample === "eligible-count") {
          const result = await client.query(sql.slice(0, boundary) + "SELECT count(*) AS count FROM eligible", values.slice(0, 2));
          emit({ region, sample, count: Number(result.rows[0].count), elapsedMs: Date.now() - started });
        } else {
          const actual = (await client.query("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) " + sql + " LIMIT " + sample, values)).rows[0]["QUERY PLAN"][0];
          const nodes = [];
          const visit = node => {
            if (nodes.length >= 30) return;
            nodes.push({ type: node["Node Type"], relation: node["Relation Name"], index: node["Index Name"], rows: node["Actual Rows"], loops: node["Actual Loops"], removed: node["Rows Removed by Filter"] });
            for (const child of node.Plans ?? []) visit(child);
          };
          visit(actual.Plan);
          emit({ region, sample, executionMs: actual["Execution Time"], sharedHits: actual.Plan["Shared Hit Blocks"], sharedReads: actual.Plan["Shared Read Blocks"], nodes });
        }
      } catch (error) { emit({ region, sample, code: safeCode(error), elapsedMs: Date.now() - started }); }
      finally { await client.query("ROLLBACK").catch(() => {}); }
    }
  }
} catch (error) {
  emit({ phase: "error", code: safeCode(error) });
  process.exitCode = 1;
} finally { if (client) await client.end().catch(() => {}); }
