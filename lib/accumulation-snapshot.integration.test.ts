import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ pool: null as Pool | null }));
vi.mock("./db", () => ({ getPool: () => state.pool }));
import { buildAccumulationSql, buildRevisionAccumulationSql, getAccumulationSourceLoadTimings, groupAccumulationRows, loadAccumulationInstruments, type AccumulationDbRow } from "./accumulation-repository";

const url = process.env.ACCUMULATION_TEST_DATABASE_URL;
const schema = "accumulation_test_" + randomUUID().replaceAll("-", "");
let created = false;
let admin: Pool;
let pool: Pool;
let beforeCompact: Array<{ region: string; market: string; code: string; valid: boolean; raw: string; packed: string }>;

describe.skipIf(!url)("PostgreSQL accumulation snapshots", () => {
  beforeAll(async () => {
    if (!url || !["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Local test database required");
    admin = new Pool({ connectionString: url });
    await admin.query("CREATE SCHEMA " + schema);
    created = true;
    pool = new Pool({ connectionString: url, options: "-c search_path=" + schema, max: 10 });
    state.pool = pool;
    await pool.query("CREATE TABLE instrument_fundamental_snapshots (market text,code text,market_cap numeric,listed_shares numeric,observed_at timestamptz,fetched_at timestamptz,currency text,UNIQUE(market,code))");
    const flags = ["is_etp", "is_warrant", "is_preferred", "is_suspended", "is_etf", "is_derivative", "is_dr", "is_leveraged", "is_inverse"];
    for (const [prefix, market] of [["kr", "KOSPI"], ["us", "NAS"]]) {
      await pool.query(`
        CREATE TABLE ${prefix}_common_stock_universe (market text,code text,name text,enabled boolean,daily_active boolean,instrument_type text,${flags.map(f => f + " boolean").join(",")},trading_halt_code text,liquidation_code text,managed_issue_code text);
        CREATE TABLE ${prefix}_instrument_universe_candles (market text,code text,timeframe text,candle_date text,candle_time timestamptz,fetched_at timestamptz,open numeric,high numeric,low numeric,close numeric,volume numeric,UNIQUE(market,code,timeframe,candle_date));
        INSERT INTO ${prefix}_common_stock_universe(market,code,name,enabled,daily_active,instrument_type)
          SELECT '${market}',lpad(i::text,4,'0'),i::text,true,true,'COMMON_STOCK' FROM generate_series(1,205) i;
        INSERT INTO ${prefix}_common_stock_universe(market,code,name,enabled,daily_active,instrument_type)
          VALUES ('${market}','ETF','ETF',true,true,'ETF');
        INSERT INTO instrument_fundamental_snapshots
          SELECT '${market}',lpad(i::text,4,'0'),40000000000,100,'2026-12-01','2026-12-15T00:00:00Z','KRW' FROM generate_series(1,205) i;
        INSERT INTO ${prefix}_instrument_universe_candles
          SELECT '${market}',lpad(i::text,4,'0'),'D',to_char(date '2026-12-14' - d,'YYYYMMDD'),now(),now(),2,3,1,2,100
          FROM generate_series(1,205) i CROSS JOIN generate_series(0,119) d;
      `);
    }
    await pool.query(readFileSync("db/migration/V199__accumulation_daily_history_cache.sql", "utf8"));
    const backfill = readFileSync("db/migration/V200__backfill_accumulation_daily_history.sql", "utf8");
    const [definition] = backfill.split("\nCALL backfill_accumulation_daily_history();");
    await pool.query(definition);
    await pool.query("CALL backfill_accumulation_daily_history()");
    await pool.query("DROP PROCEDURE backfill_accumulation_daily_history()");
    await pool.query(readFileSync("db/migration/V201__pack_accumulation_candles.sql", "utf8"));
    const packedBackfill = readFileSync("db/migration/V202__backfill_packed_accumulation_candles.sql", "utf8");
    await pool.query(packedBackfill.split("\nCALL backfill_packed_accumulation_candles();")[0]);
    await pool.query("CALL backfill_packed_accumulation_candles()");
    await pool.query("DROP PROCEDURE backfill_packed_accumulation_candles()");
    beforeCompact = (await pool.query(`SELECT region,market,code,valid,candles::text AS raw,packed_candles::text AS packed
      FROM accumulation_daily_history_cache WHERE packed_candles IS NOT NULL ORDER BY region,market,code`)).rows;
    await pool.query(readFileSync("db/migration/V203__compact_accumulation_json.sql", "utf8"));
    const compactBackfill = readFileSync("db/migration/V204__backfill_compact_accumulation_json.sql", "utf8");
    await pool.query(compactBackfill.split("\nCALL backfill_compact_accumulation_json();")[0]);
    await pool.query("CALL backfill_compact_accumulation_json()");
    await pool.query("DROP PROCEDURE backfill_compact_accumulation_json()");
    await pool.query(readFileSync("db/migration/V205__accumulation_cache_revision.sql", "utf8"));
    const revisionBackfill = readFileSync("db/migration/V206__backfill_accumulation_cache_revision.sql", "utf8");
    await pool.query(revisionBackfill.split("\nCALL backfill_accumulation_cache_revision();")[0]);
    await pool.query("CALL backfill_accumulation_cache_revision()");
    await pool.query("DROP PROCEDURE backfill_accumulation_cache_revision()");
  }, 60000);

  afterAll(async () => {
    state.pool = null;
    await pool?.end();
    if (admin) {
      try { if (created) await admin.query("DROP SCHEMA " + schema + " CASCADE"); }
      finally { await admin.end(); }
    }
  });

  it("backfills compact JSON without changing history or validity", async () => {
    const after = (await pool.query(`SELECT region,market,code,valid,candles::text AS raw,packed_candles::text AS packed
      FROM accumulation_daily_history_cache WHERE packed_candles IS NOT NULL ORDER BY region,market,code`)).rows;
    expect(beforeCompact.length).toBeGreaterThan(0);
    expect(after).toHaveLength(beforeCompact.length);
    expect(after.some((row, i) => row.packed.length < beforeCompact[i].packed.length)).toBe(true);
    for (let i = 0; i < after.length; i++) {
      expect({ ...after[i], packed: JSON.parse(after[i].packed) })
        .toEqual({ ...beforeCompact[i], packed: JSON.parse(beforeCompact[i].packed) });
    }
  });

  it.each(["KR", "US"] as const)("reuses only matching snapshot revisions in %s", async region => {
    const asOf = new Date("2026-12-15T12:00:00Z");
    const first = await loadAccumulationInstruments(region, asOf);
    const second = await loadAccumulationInstruments(region, asOf);
    expect(second).toEqual(first);
    expect(getAccumulationSourceLoadTimings(second)?.cache.reused).toBe(205);
    expect(getAccumulationSourceLoadTimings(second)?.cache.fallback).toBe(0);
    const market = region === "KR" ? "KOSPI" : "NAS";
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const revision = (await client.query("SELECT cache_revision::text AS revision FROM accumulation_daily_history_cache WHERE region=$1 AND market=$2 AND code='0001'", [region, market])).rows[0].revision;
      const partition = (await client.query("SELECT ((hashtext($1 || ':' || '0001')::bigint & 2147483647) % 16)::int AS n", [market])).rows[0].n;
      const values = [[market], "20261215", 120, 16, partition, JSON.stringify({ [market + ":0001"]: revision })];
      const sql = buildRevisionAccumulationSql(region);
      const before = (await client.query(sql, values)).rows.find(row => row.code === "0001");
      expect(before).toMatchObject({ history_reused: true, candles: null });
      await client.query("UPDATE accumulation_daily_history_cache SET packed_candles=packed_candles WHERE region=$1 AND market=$2 AND code='0001'", [region, market]);
      const refreshed = (await client.query(sql, values)).rows.find(row => row.code === "0001");
      expect(refreshed).toMatchObject({ history_reused: false, cache_hit: true });
      expect(refreshed.candles).toBeTruthy();
      expect(refreshed.history_revision).not.toBe(revision);
      await client.query("UPDATE accumulation_daily_history_cache SET valid=false WHERE region=$1 AND market=$2 AND code='0001'", [region, market]);
      const after = (await client.query(sql, values)).rows.find(row => row.code === "0001");
      expect(after).toMatchObject({ history_reused: false, cache_hit: false });
      expect(after.candles).toBeTruthy();
      const changed = (await client.query("SELECT cache_revision::text AS revision FROM accumulation_daily_history_cache WHERE region=$1 AND market=$2 AND code='0001'", [region, market])).rows[0].revision;
      expect(changed).not.toBe(revision);
    } finally { await client.query("ROLLBACK"); client.release(); }
  }, 60000);

  it("compacts JSON without changing strings, escapes or numeric representations", async () => {
    const input = '{ "a" : ["space , inside", "quote \\" and slash \\\\", 1.2300, null], "b": true }';
    const output = (await pool.query("SELECT compact_accumulation_json($1::json)::text AS value", [input])).rows[0].value as string;
    expect(JSON.parse(output)).toEqual(JSON.parse(input));
    expect(output).toContain("1.2300");
    expect(output.length).toBeLessThan(input.length);
    expect((await pool.query("SELECT compact_accumulation_json(NULL::json) AS value")).rows[0].value).toBeNull();
  });

  it("writes compact packed JSON while retaining the original candle data", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(`UPDATE accumulation_daily_history_cache SET candles=candles
        WHERE candles IS NOT NULL RETURNING candles::text AS raw,packed_candles::text AS packed`);
      expect(result.rows.length).toBeGreaterThan(0);
      for (const row of result.rows) {
        expect(JSON.parse(row.packed).v).toBe(1);
        expect(row.packed).toBe((await client.query(
          "SELECT compact_accumulation_json(pack_accumulation_candles($1::json))::text AS value", [row.raw])).rows[0].value);
      }
    } finally { await client.query("ROLLBACK"); client.release(); }
  });

  it.each(["KR", "US"] as const)("matches the full query across multiple batches for %s", async region => {
    const markets = region === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"];
    const full = await pool.query<AccumulationDbRow>(buildAccumulationSql(region), [markets, "20261215", 120]);
    const batched = await loadAccumulationInstruments(region, new Date("2026-12-15T12:00:00Z"));
    expect(batched).toHaveLength(205);
    const byKey = (a: { market: string; code: string }, b: { market: string; code: string }) =>
      a.market.localeCompare(b.market) || a.code.localeCompare(b.code);
    // Partition order differs from the full query's order.
    expect(batched.sort(byKey)).toEqual(groupAccumulationRows(full.rows, { deferPackedTimestamps: true }).sort(byKey));
  }, 60000);

  it.each(["KR", "US"] as const)("invalidates changed history and falls back to source for %s", async region => {
    const prefix = region.toLowerCase(), market = region === "KR" ? "KOSPI" : "NAS";
    const markets = [market], sql = buildAccumulationSql(region);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const hit = await client.query("SELECT valid, json_array_length(candles) AS n FROM accumulation_daily_history_cache WHERE region=$1 AND market=$2 AND code='0001'", [region, market]);
      expect(hit.rows).toEqual([{ valid: true, n: 120 }]);
      await client.query("UPDATE " + prefix + "_instrument_universe_candles SET close=2.5 WHERE market=$1 AND code='0001' AND candle_date='20261214'", [market]);
      const dirty = await client.query("SELECT valid FROM accumulation_daily_history_cache WHERE region=$1 AND market=$2 AND code='0001'", [region, market]);
      expect(dirty.rows[0].valid).toBe(false);
      const source = await client.query(sql, [markets, "20261215", 120]);
      expect(source.rows.find(row => row.code === "0001")).toMatchObject({ cache_hit: false, packed_cache_hit: false });
      await client.query("INSERT INTO accumulation_daily_history_cache(region,market,code,valid,latest_date,candles) SELECT $1,$2,'0001',true,h.latest_date,h.candles FROM accumulation_daily_history($1,$2,'0001') h ON CONFLICT(region,market,code) DO UPDATE SET valid=true,latest_date=EXCLUDED.latest_date,candles=EXCLUDED.candles", [region, market]);
      const rebuilt = await client.query(sql, [markets, "20261215", 120]);
      expect(rebuilt.rows.find(row => row.code === "0001")).toMatchObject({ cache_hit: true, packed_cache_hit: true });
      expect(groupAccumulationRows(rebuilt.rows)).toEqual(groupAccumulationRows(source.rows));
      if (region === "KR") await client.query("UPDATE instrument_fundamental_snapshots SET fetched_at=$1 WHERE market=$2 AND code=$3", ["2026-12-10T12:00:00Z", market, "0001"]);
      const oldCutoff = await client.query(sql, [markets, "20261210", 120]);
      expect(oldCutoff.rows[0].candles.at(-1)[0]).toBe("20261210");
    } finally { await client.query("ROLLBACK"); client.release(); }
  }, 60000);

  it.each(["KR", "US"] as const)("matches uncached history and skips source scans on hits for %s", async region => {
    const market = region === "KR" ? "KOSPI" : "NAS";
    const sql = buildAccumulationSql(region);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const args = [[market], "20261215", 120];
      const cached = await client.query(sql, args);
      const explain = async () => (await client.query("EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON) " + sql, args)).rows[0]["QUERY PLAN"][0];
      const cachedPlan = await explain();
      const sourceLoops = (plan: any): number =>
        (plan["Relation Name"] === region.toLowerCase() + "_instrument_universe_candles" ? plan["Actual Loops"] : 0)
        + (plan.Plans ?? []).reduce((sum: number, child: any) => sum + sourceLoops(child), 0);
      expect(sourceLoops(cachedPlan.Plan)).toBe(0);
      await client.query("UPDATE accumulation_daily_history_cache SET valid=false WHERE region=$1", [region]);
      const source = await client.query(sql, args);
      const sourcePlan = await explain();
      expect(sourceLoops(sourcePlan.Plan)).toBeGreaterThan(0);
      expect(groupAccumulationRows(cached.rows)).toEqual(groupAccumulationRows(source.rows));
      console.info(JSON.stringify({ region, cachedMs: cachedPlan["Execution Time"], sourceMs: sourcePlan["Execution Time"], sourceLoops: sourceLoops(sourcePlan.Plan) }));
      const short = await client.query(sql, [[market], "20261215", 10]);
      expect(short.rows[0].candles).toHaveLength(10);
    } finally { await client.query("ROLLBACK"); client.release(); }
  }, 60000);

  it.each(["KR", "US"] as const)("invalidates inserts and deletes without caching non-common stocks for %s", async region => {
    const prefix = region.toLowerCase(), market = region === "KR" ? "KOSPI" : "NAS";
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM " + prefix + "_instrument_universe_candles WHERE market=$1 AND code='0002' AND candle_date='20261214'", [market]);
      await client.query("INSERT INTO " + prefix + "_instrument_universe_candles(market,code,timeframe,candle_date,open,high,low,close,volume) VALUES ($1,'0003','D','20261215',2,3,1,2,100),($1,'ETF','D','20261215',2,3,1,2,100)", [market]);
      const entries = await client.query("SELECT code,valid FROM accumulation_daily_history_cache WHERE region=$1 AND market=$2 AND code IN ('0002','0003','ETF') ORDER BY code", [region, market]);
      expect(entries.rows).toEqual([{ code: "0002", valid: false }, { code: "0003", valid: false }]);
      const rows = await client.query(buildAccumulationSql(region), [[market], "20261215", 120]);
      expect(rows.rows.find(row => row.code === "0003").candles.at(-1)[0]).toBe("20261215");
      expect(rows.rows.find(row => row.code === "0002").candles.at(-1)[0]).toBe("20261213");
    } finally { await client.query("ROLLBACK"); client.release(); }
  }, 60000);

  it("preserves millisecond timestamps and candle values through packing", async () => {
    const row: AccumulationDbRow = { market: "NAS", code: "A", name: "A", market_cap: null, listed_shares: null,
      fundamental_observed_at: null, fundamental_updated_at: null,
      candles: [["20261215", "2026-12-15T15:30:00.123456+09:00", "1969-12-31T23:59:59.999900Z", 1, 2, 1, 2, 100],
        ["20261216", null, null, "1.25", 2, 1, 2, 0]] };
    const packed = (await pool.query("SELECT pack_accumulation_candles($1::json) AS candles", [JSON.stringify(row.candles)])).rows[0].candles;
    expect(packed.v).toBe(1);
    expect(groupAccumulationRows([{ ...row, candles: packed }])).toEqual(groupAccumulationRows([row]));
    expect(packed.c[0][2]).toBe(-1);
  });

  it("reduces PostgreSQL JSON payload for distinct timestamps without changing mapped values", async () => {
    const raw = (await pool.query(`
      SELECT i AS code, json_agg(json_build_array(
        to_char(date '2026-12-15' - d,'YYYYMMDD'), NULL,
        timestamptz '2026-12-15 12:00:00Z' - (i*120+d)*interval '1 second',
        123.4567,125.5,120.5,124.125,1234567) ORDER BY d DESC) AS candles
      FROM generate_series(1,286) i CROSS JOIN generate_series(0,119) d GROUP BY i ORDER BY i
    `)).rows;
    const packed = (await pool.query(`
      SELECT i AS code, pack_accumulation_candles(json_agg(json_build_array(
        to_char(date '2026-12-15' - d,'YYYYMMDD'), NULL,
        timestamptz '2026-12-15 12:00:00Z' - (i*120+d)*interval '1 second',
        123.4567,125.5,120.5,124.125,1234567) ORDER BY d DESC)) AS candles
      FROM generate_series(1,286) i CROSS JOIN generate_series(0,119) d GROUP BY i ORDER BY i
    `)).rows;
    const bytes = (rows: unknown) => Buffer.byteLength(JSON.stringify(rows));
    expect(bytes(packed)).toBeLessThan(bytes(raw));
    const map = (rows: any[]) => groupAccumulationRows(rows.map(row => ({ ...row, market: "NAS", name: String(row.code),
      code: String(row.code), market_cap: null, listed_shares: null, fundamental_observed_at: null, fundamental_updated_at: null })));
    expect(map(packed)).toEqual(map(raw));
    console.info(JSON.stringify({ rawBytes: bytes(raw), packedBytes: bytes(packed) }));
  }, 60000);

  it("shares the loader snapshot even when another connection commits", async () => {
    let changed = false;
    state.pool = {
      async connect() {
        const client = await pool.connect();
        return {
          async query(statement: any, ...args: any[]) {
            const result = await client.query(statement, ...args);
            if (statement === "SELECT pg_export_snapshot() AS snapshot" && !changed) {
              changed = true;
              await pool.query("UPDATE us_common_stock_universe SET name='changed' WHERE code='0001'");
            }
            return result;
          },
          release: (destroy?: boolean) => client.release(destroy),
        };
      },
    } as unknown as Pool;
    try {
      const rows = await loadAccumulationInstruments("US", new Date("2026-12-15T12:00:00Z"));
      expect(changed).toBe(true);
      expect(rows.find(row => row.code === "0001")?.name).toBe("1");
      expect((await pool.query("SELECT name FROM us_common_stock_universe WHERE code='0001'")).rows[0].name).toBe("changed");
    } finally { state.pool = pool; }
  });
});
