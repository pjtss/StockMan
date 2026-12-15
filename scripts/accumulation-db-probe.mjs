import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseEnv } from "node:util";

// Runs on OCI via the deployment SSH connection. Emit only plan metrics.
const emit = data => console.log("[AccumulationPlan] " + JSON.stringify(data));
const safeCode = error => /^[A-Z0-9_]{1,40}$/.test(error?.code ?? "") ? error.code : "PROBE_FAILED";
const tables = { KR: "kr_common_stock_universe", US: "us_common_stock_universe" };

function sampleSql(sql, region, size) {
  const anchor = "AND u.market=ANY($1::text[])";
  if (sql.split(anchor).length !== 2 || !tables[region] || ![1, 50].includes(size)) throw new Error("invalid sample");
  return sql.replace(anchor, anchor + " AND (u.market,u.code) IN (SELECT market,code FROM " + tables[region]
    + " WHERE market=ANY($1::text[]) AND enabled=true AND daily_active=true AND instrument_type='COMMON_STOCK'"
    + " ORDER BY market,code LIMIT " + size + ")");
}

function summarize(plan) {
  const nodes = [];
  const visit = node => {
    if (nodes.length >= 40) return;
    nodes.push({ type: node["Node Type"], relation: node["Relation Name"], index: node["Index Name"], join: node["Join Type"],
      estimatedRows: node["Plan Rows"], rows: node["Actual Rows"], loops: node["Actual Loops"],
      removed: node["Rows Removed by Filter"], hits: node["Shared Hit Blocks"], reads: node["Shared Read Blocks"] });
    for (const child of node.Plans ?? []) visit(child);
  };
  visit(plan);
  return nodes;
}

let client;
try {
  if (process.getuid?.() !== 0) throw new Error("root required");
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
    if (!tables[region]) throw new Error("invalid region");
    // Each sample and the first production partition are independently bounded.
    for (const size of [1, 50, "partition", 0]) {
      const started = Date.now();
      try {
        const statement = typeof size === "number" && size > 0 ? sampleSql(sql, region, size) : sql;
        await client.query("BEGIN READ ONLY");
        await client.query("SET LOCAL statement_timeout = '8000ms'");
        const options = size ? "ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON" : "FORMAT JSON";
        const result = (await client.query("EXPLAIN (" + options + ") " + statement, values)).rows[0]["QUERY PLAN"][0];
        emit({ region, size: size || "full-estimate", executionMs: result["Execution Time"],
          planningMs: result["Planning Time"], nodes: summarize(result.Plan) });
      } catch (error) {
        emit({ region, size: size || "full-estimate", phase: "error", code: safeCode(error), elapsedMs: Date.now() - started });
      } finally { await client.query("ROLLBACK").catch(() => {}); }
    }
  }
} catch (error) {
  emit({ phase: "error", code: safeCode(error) });
  process.exitCode = 1;
} finally { if (client) await client.end().catch(() => {}); }
