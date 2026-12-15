import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseEnv } from "node:util";

// Runs on OCI via the deployment SSH connection. Emit only plan metrics.
const emit = data => console.log("[AccumulationPlan] " + JSON.stringify(data));
const safeCode = error => /^[A-Z0-9_]{1,40}$/.test(error?.code ?? "") ? error.code : "PROBE_FAILED";
const regions = new Set(["KR", "US"]);

function summarize(plan) {
  const nodes = [];
  const visit = node => {
    if (nodes.length >= 40) return;
    nodes.push({ type: node["Node Type"], relation: node["Relation Name"], index: node["Index Name"], join: node["Join Type"],
      estimatedRows: node["Plan Rows"], rows: node["Actual Rows"], loops: node["Actual Loops"],
      removed: node["Rows Removed by Filter"], heapFetches: node["Heap Fetches"],
      hits: node["Shared Hit Blocks"], reads: node["Shared Read Blocks"] });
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
  for (const { region, sql, samples, values } of payload) {
    if (!regions.has(region) || !Array.isArray(samples) || samples.length !== 3) throw new Error("invalid region or samples");
    // Samples contain eligible instruments with valid candles, selected before history loading.
    for (const { size, sql: statement } of [...samples, { size: "partition", sql }, { size: 0, sql }]) {
      const started = Date.now();
      try {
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
    // Compare the same named statement under the two PostgreSQL plan-cache modes.
    // Only fixed market lists and validated numeric/date parameters enter EXECUTE.
    const [markets, cutoff, bars, partitions, partition] = values;
    const expectedMarkets = region === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"];
    if (JSON.stringify(markets) !== JSON.stringify(expectedMarkets) || !/^\d{8}$/.test(cutoff)
      || !Number.isSafeInteger(bars) || bars < 1 || !Number.isSafeInteger(partitions) || partitions < 1
      || !Number.isSafeInteger(partition) || partition < 0 || partition >= partitions) throw new Error("invalid parameters");
    const args = "ARRAY[" + expectedMarkets.map(m => "'" + m + "'").join(",") + "]::text[],'"
      + cutoff + "'," + bars + "," + partitions + "," + partition;
    for (const mode of ["force_generic_plan", "force_custom_plan"]) {
      const started = Date.now();
      try {
        await client.query("BEGIN READ ONLY");
        await client.query("SET LOCAL statement_timeout = '8000ms'");
        await client.query("SET LOCAL plan_cache_mode = " + mode);
        await client.query("PREPARE accumulation_plan_probe(text[],text,integer,bigint,bigint) AS " + sql);
        const result = (await client.query("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) EXECUTE accumulation_plan_probe(" + args + ")")).rows[0]["QUERY PLAN"][0];
        emit({ region, mode, executionMs: result["Execution Time"], planningMs: result["Planning Time"], nodes: summarize(result.Plan) });
      } catch (error) {
        emit({ region, mode, phase: "error", code: safeCode(error), elapsedMs: Date.now() - started });
      } finally {
        await client.query("ROLLBACK").catch(() => {});
        await client.query("DEALLOCATE accumulation_plan_probe").catch(() => {});
      }
    }
  }
} catch (error) {
  emit({ phase: "error", code: safeCode(error) });
  process.exitCode = 1;
} finally { if (client) await client.end().catch(() => {}); }
