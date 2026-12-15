import { Client } from "pg";
import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";

const url = process.env.ACCUMULATION_TEST_DATABASE_URL;
if (!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) {
  throw new Error("LOCAL_TEST_DATABASE_REQUIRED");
}
const client = new Client({ connectionString: url });
await client.connect();
try {
  await client.query("BEGIN");
  await client.query(`CREATE TEMP TABLE accumulation_wire_bench ON COMMIT DROP AS
    SELECT i AS id,json_build_object('v',1,'c',json_agg(json_build_array(
      to_char(date '2026-12-15' - d,'YYYYMMDD'),NULL,
      1765800000000::bigint - i::bigint*120000 - d*1000,
      123.4567,125.5,120.5,124.125,1234567) ORDER BY d DESC)) AS packed
    FROM generate_series(1,4820) i CROSS JOIN generate_series(0,119) d GROUP BY i`);
  // Match JSON strings first so whitespace inside strings is preserved.
  const pattern = String.raw`("(?:[^"\\]|\\.)*")|[[:space:]]+`;
  const compact = "regexp_replace(packed::text,$1,$2,'g')::json";
  const args = [pattern, String.raw`\1`];
  const prepareStarted = performance.now();
  await client.query("ALTER TABLE accumulation_wire_bench ADD COLUMN compact json");
  await client.query(`UPDATE accumulation_wire_bench SET compact=${compact}`, args);
  const prepareMs = Math.round(performance.now() - prepareStarted);
  const sizes = (await client.query(`SELECT sum(octet_length(packed::text)) AS original,
    sum(octet_length(compact::text)) AS compact FROM accumulation_wire_bench`)).rows[0];
  async function measure(useCompact) {
    const start = performance.now();
    for (let lower = 1; lower <= 4820; lower += 300) {
      const values = [lower, lower + 299];
      const bounds = "$1 AND $2";
      const expression = useCompact ? "compact" : "packed";
      const result = await client.query(`SELECT id,${expression} AS packed FROM accumulation_wire_bench
        WHERE id BETWEEN ${bounds} ORDER BY id`, values);
      assert.equal(result.rows.length, Math.min(300, 4821 - lower));
    }
    return Math.round(performance.now() - start);
  }
  const originalMs = await measure(false);
  const compactMs = await measure(true);
  const differences = (await client.query(`SELECT count(*) AS n FROM accumulation_wire_bench
    WHERE packed::jsonb IS DISTINCT FROM compact::jsonb`)).rows[0].n;
  assert.equal(differences, "0");
  console.log(JSON.stringify({ sizes, prepareMs, originalMs, compactMs, differences }));
} finally {
  await client.query("ROLLBACK").catch(() => {});
  await client.end();
}
