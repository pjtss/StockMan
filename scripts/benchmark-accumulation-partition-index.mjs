import { Client } from "pg";
import { strict as assert } from "node:assert";

// Synthetic, transaction-scoped benchmark. Never connect to a remote database.
const url = process.env.ACCUMULATION_TEST_DATABASE_URL;
if (!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) {
  throw new Error("LOCAL_TEST_DATABASE_REQUIRED");
}
const client = new Client({ connectionString: url });
await client.connect();
try {
  await client.query("BEGIN");
  await client.query(`CREATE TEMP TABLE accumulation_universe_bench (
    market text, code text, name text, enabled boolean, daily_active boolean,
    instrument_type text, padding text, PRIMARY KEY(market,code)
  ) ON COMMIT DROP`);
  await client.query(`INSERT INTO accumulation_universe_bench
    SELECT 'NAS',i::text,'Name ' || i,true,true,'COMMON_STOCK',repeat(md5(i::text),40)
    FROM generate_series(1,6800) i`);
  await client.query("ANALYZE accumulation_universe_bench");
  const hash = "((hashtext(u.market || ':' || u.code)::bigint & 2147483647) % 16)";
  const eligible = "u.enabled=true AND u.daily_active=true AND u.instrument_type='COMMON_STOCK'";
  const query = `SELECT u.market,u.code,u.name FROM accumulation_universe_bench u WHERE ${eligible} AND ${hash} = $1::bigint`;
  const expected = [];
  for (let i = 0; i < 16; i++) expected.push((await client.query(query, [i])).rows.map(r => r.code).sort());
  async function measure() {
    let executionMs = 0, blocks = 0;
    const types = new Set();
    for (let i = 0; i < 16; i++) {
      const plan = (await client.query("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) " + query, [i])).rows[0]["QUERY PLAN"][0];
      executionMs += plan["Execution Time"];
      blocks += (plan.Plan["Local Hit Blocks"] ?? 0) + (plan.Plan["Local Read Blocks"] ?? 0);
      types.add(plan.Plan["Node Type"]);
      assert.deepEqual((await client.query(query, [i])).rows.map(r => r.code).sort(), expected[i]);
    }
    return { executionMs: Math.round(executionMs), blocks, types: [...types] };
  }
  const baseline = await measure();
  await client.query(`CREATE INDEX accumulation_universe_bench_partition_idx ON accumulation_universe_bench
    (((hashtext(market || ':' || code)::bigint & 2147483647) % 16))
    WHERE enabled=true AND daily_active=true AND instrument_type='COMMON_STOCK'`);
  await client.query("ANALYZE accumulation_universe_bench");
  const indexed = await measure();
  console.log(JSON.stringify({ instruments: 6800, partitions: 16, baseline, indexed }));
} finally {
  await client.query("ROLLBACK").catch(() => {});
  await client.end();
}
