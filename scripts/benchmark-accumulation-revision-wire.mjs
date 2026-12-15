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
  await client.query(`CREATE TEMP TABLE revision_wire_bench ON COMMIT DROP AS
    SELECT i AS id,gen_random_uuid() AS revision,json_build_object('v',1,'c',json_agg(json_build_array(
      to_char(date '2026-12-15' - d,'YYYYMMDD'),NULL,
      1765800000000::bigint - i::bigint*120000 - d*1000,
      123.4567,125.5,120.5,124.125,1234567) ORDER BY d DESC)) AS packed
    FROM generate_series(1,4820) i CROSS JOIN generate_series(0,119) d GROUP BY i`);
  const revisions = Object.fromEntries((await client.query("SELECT id,revision::text FROM revision_wire_bench")).rows
    .map(row => [row.id, row.revision]));
  const sizes = (await client.query("SELECT sum(octet_length(packed::text)) AS bytes FROM revision_wire_bench")).rows[0];
  async function measure(reuse) {
    const start = performance.now();
    let historyCount = 0;
    for (let lower = 1; lower <= 4820; lower += 300) {
      const expression = reuse ? "CASE WHEN revision::text = ($3::jsonb ->> id::text) THEN NULL ELSE packed END" : "packed";
      const partition = Object.fromEntries(Object.entries(revisions).filter(([id]) => Number(id) >= lower && Number(id) < lower + 300));
      const values = reuse ? [lower, lower + 299, JSON.stringify(partition)] : [lower, lower + 299];
      const result = await client.query(`SELECT id,${expression} AS packed FROM revision_wire_bench
        WHERE id BETWEEN $1 AND $2 ORDER BY id`, values);
      assert.equal(result.rows.length, Math.min(300, 4821 - lower));
      historyCount += result.rows.filter(row => row.packed !== null).length;
    }
    return { ms: Math.round(performance.now() - start), historyCount };
  }
  const original = await measure(false);
  const reused = await measure(true);
  assert.equal(original.historyCount, 4820);
  assert.equal(reused.historyCount, 0);
  await client.query("UPDATE revision_wire_bench SET revision=gen_random_uuid() WHERE id=1");
  const changed = (await client.query(`SELECT CASE WHEN revision::text = ($1::jsonb ->> id::text)
    THEN NULL ELSE packed END AS packed FROM revision_wire_bench WHERE id=1`, [JSON.stringify(revisions)])).rows[0];
  assert.ok(changed.packed);
  console.log(JSON.stringify({ historyBytes: sizes.bytes, original, reused, changedReturned: true }));
} finally {
  await client.query("ROLLBACK").catch(() => {});
  await client.end();
}
