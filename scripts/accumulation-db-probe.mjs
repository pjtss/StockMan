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
    const started = Date.now();
    try {
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL statement_timeout = '15000ms'");
      await client.query("SET LOCAL enable_nestloop = off");
      const estimate = (await client.query("EXPLAIN (FORMAT JSON) " + sql, values)).rows[0]["QUERY PLAN"][0];
      const nodes = [];
      const visit = node => {
        if (nodes.length >= 50) return;
        nodes.push({ type: node["Node Type"], relation: node["Relation Name"], index: node["Index Name"], rows: node["Plan Rows"], cost: node["Total Cost"] });
        for (const child of node.Plans ?? []) visit(child);
      };
      visit(estimate.Plan);
      emit({ region, phase: "estimate-no-nestloop", nodes });
      const actual = (await client.query("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) " + sql, values)).rows[0]["QUERY PLAN"][0];
      emit({ region, phase: "analyze-no-nestloop", executionMs: actual["Execution Time"], planningMs: actual["Planning Time"], rows: actual.Plan["Actual Rows"], sharedHits: actual.Plan["Shared Hit Blocks"], sharedReads: actual.Plan["Shared Read Blocks"] });
    } catch (error) { emit({ region, phase: "error", code: safeCode(error), elapsedMs: Date.now() - started }); }
    finally { await client.query("ROLLBACK").catch(() => {}); }
  }
} catch (error) {
  emit({ phase: "error", code: safeCode(error) });
  process.exitCode = 1;
} finally { if (client) await client.end().catch(() => {}); }
