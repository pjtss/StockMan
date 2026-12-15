import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildAccumulationSql, buildPartitionedAccumulationSql, groupAccumulationRows, type AccumulationDbRow } from "./accumulation-repository";
import { buildBulkProbeSql } from "../scripts/accumulation-bulk-probe-sql";
import { buildAccumulationSampleSql } from "../scripts/accumulation-sample-sql";
import { validDailyCandleSql } from "./candle-sql-quality";

const db = new PGlite();
const flags = ["is_etp", "is_warrant", "is_preferred", "is_suspended", "is_etf", "is_derivative", "is_dr", "is_leveraged", "is_inverse"];

beforeAll(async () => {
  await db.exec("CREATE TABLE accumulation_daily_history_cache(region text,market text,code text,valid boolean,latest_date text,candles json,packed_candles json,PRIMARY KEY(region,market,code))");
  await db.exec("CREATE TABLE instrument_fundamental_snapshots (market text,code text,market_cap numeric,listed_shares numeric,observed_at timestamptz,fetched_at timestamptz,currency text,UNIQUE(market,code))");
  for (const [prefix, market] of [["kr", "KOSPI"], ["us", "NAS"]]) {
    await db.exec(`
      CREATE TABLE ${prefix}_common_stock_universe (market text,code text,name text,enabled boolean,daily_active boolean,instrument_type text,${flags.map(f => f + " boolean").join(",")},trading_halt_code text,liquidation_code text,managed_issue_code text);
      CREATE TABLE ${prefix}_instrument_universe_candles (market text,code text,timeframe text,candle_date text,candle_time timestamptz,fetched_at timestamptz,open numeric,high numeric,low numeric,close numeric,volume numeric,UNIQUE(market,code,timeframe,candle_date));
      INSERT INTO ${prefix}_common_stock_universe(market,code,name,enabled,daily_active,instrument_type) VALUES
        ('${market}','A','A',true,true,'COMMON_STOCK'),('${market}','EMPTY','EMPTY',true,true,'COMMON_STOCK'),('${market}','ETF','ETF',true,true,'ETF');
      INSERT INTO instrument_fundamental_snapshots VALUES
        ('${market}','A',40000000000,100,'2026-12-01','2026-12-15T00:00:00Z','KRW'),
        ('${market}','EMPTY',40000000000,100,'2026-12-01','2026-12-15T00:00:00Z','KRW');
      INSERT INTO ${prefix}_instrument_universe_candles
        SELECT '${market}','A','D',to_char(date '2026-12-14' - i,'YYYYMMDD'),now(),now(),CASE WHEN i%7=0 THEN -1 ELSE 2 END,3,1,2,100 FROM generate_series(0,180) i;
    `);
  }
  await db.exec(`
    INSERT INTO kr_common_stock_universe(market,code,name,enabled,daily_active,instrument_type)
      VALUES ('KOSPI','USD','USD',true,true,'COMMON_STOCK');
    INSERT INTO instrument_fundamental_snapshots VALUES
      ('KOSPI','USD',40000000000,100,'2026-12-01','2026-12-15T00:00:00Z','USD');
  `);
}, 30000);
afterAll(async () => { await db.close(); });

describe("accumulation PostgreSQL queries", () => {
  it("does not execute the fallback aggregate when all histories are cached", async () => {
    await db.exec("BEGIN");
    try {
      await db.exec(`INSERT INTO accumulation_daily_history_cache(region,market,code,valid,latest_date,candles)
        SELECT 'US',market,code,true,NULL,'[]'::json FROM us_common_stock_universe
        WHERE instrument_type='COMMON_STOCK'`);
      const plan = (await db.query<any>("EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) " + buildAccumulationSql("US"),
        [["NAS"], "20261215", 120])).rows[0]["QUERY PLAN"][0].Plan;
      const aggregateLoops = (node: any): number =>
        (node["Node Type"] === "Aggregate" ? node["Actual Loops"] : 0)
        + (node.Plans ?? []).reduce((sum: number, child: any) => sum + aggregateLoops(child), 0);
      expect(aggregateLoops(plan)).toBe(0);
    } finally { await db.exec("ROLLBACK"); }
  });
  it.each(["KR", "US"] as const)("samples only eligible instruments with valid history in %s", async region => {
    const sql = buildAccumulationSql(region);
    const values = [region === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"], "20261215", 120];
    const full = (await db.query<AccumulationDbRow>(sql, values)).rows;
    const expected = full.filter(row => row.candles?.length);
    for (const size of [1, 10, 50]) {
      const sample = (await db.query<AccumulationDbRow>(buildAccumulationSampleSql(sql, region, size), values)).rows;
      expect(sample).toEqual(expected.slice(0, size));
    }
    expect(() => buildAccumulationSampleSql(sql, region, 100)).toThrow();
  });
  it.each([["kr", "V197__kr_accumulation_valid_daily.sql"], ["us", "V198__us_accumulation_valid_daily.sql"]])("creates the matching valid-candle index for %s", async (region, migration) => {
    const path = `db/migration/${migration}`;
    const sql = readFileSync(path, "utf8");
    expect(sql.replaceAll("\r\n", "\n")).toContain(validDailyCandleSql("c").replaceAll("c.", "").replaceAll("\r\n", "\n"));
    expect(readFileSync(path + ".conf", "utf8").trim()).toBe("executeInTransaction=false");
    await db.exec(sql.replace("CONCURRENTLY ", ""));
    const result = await db.query<{ valid: boolean }>("SELECT indisvalid AND indisready AS valid FROM pg_index WHERE indexrelid=to_regclass($1)", [`${region}_accumulation_valid_daily_idx`]);
    expect(result.rows).toEqual([{ valid: true }]);
  });
  it.each([["kr", "V191__kr_accumulation_daily_cover.sql"], ["us", "V192__us_accumulation_daily_cover.sql"]])("creates a valid covering index for %s", async (region, migration) => {
    const path = `db/migration/${migration}`;
    const sql = readFileSync(path, "utf8");
    expect(sql).toContain("CREATE INDEX CONCURRENTLY");
    expect(readFileSync(path + ".conf", "utf8").trim()).toBe("executeInTransaction=false");
    // PGlite verifies the index definition and validity check in its in-memory database.
    await db.exec(sql.replace("CONCURRENTLY ", ""));
    const result = await db.query<{ valid: boolean }>("SELECT indisvalid AND indisready AS valid FROM pg_index WHERE indexrelid=to_regclass($1)", [`${region}_accumulation_daily_cover_idx`]);
    expect(result.rows).toEqual([{ valid: true }]);
  });
  it.each(["KR", "US"] as const)("reads up to 120 valid daily bars per eligible stock in %s", async region => {
    const result = await db.query<AccumulationDbRow>(buildAccumulationSql(region), [region === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"], "20261215", 120]);
    const instruments = groupAccumulationRows(result.rows);
    expect(instruments.map(i => i.code)).toEqual(["A", "EMPTY"]);
    expect(instruments[0].candles).toHaveLength(120);
    expect(instruments[0].candles.every(c => c.open > 0)).toBe(true);
    expect(instruments[0].candles[0].date < instruments[0].candles[119].date).toBe(true);
    expect(instruments[1].candles).toEqual([]);
  });
  it.each(["KR", "US"] as const)("bulk plan preserves exact history including older fallback in %s", async region => {
    const values = [region === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"], "20261215", 120];
    const expected = groupAccumulationRows((await db.query<AccumulationDbRow>(buildAccumulationSql(region), values)).rows);
    const result = await db.query<AccumulationDbRow>(buildBulkProbeSql(region), [...values, "20260901"]);
    expect(groupAccumulationRows(result.rows)).toEqual(expected);
  });
  it.each(["KR", "US"] as const)("direct fundamental join matches the previous lookup in %s", async region => {
    const sql = buildAccumulationSql(region);
    const direct = "LEFT JOIN instrument_fundamental_snapshots f ON f.market=u.market AND f.code=u.code "
      + "AND f.observed_at < (to_date($2, 'YYYYMMDD') + INTERVAL '1 day') ";
    const previous = "LEFT JOIN LATERAL (SELECT market_cap,listed_shares,observed_at,fetched_at,currency FROM instrument_fundamental_snapshots f "
      + "WHERE f.market=u.market AND f.code=u.code AND f.observed_at < (to_date($2, 'YYYYMMDD') + INTERVAL '1 day') "
      + "ORDER BY f.observed_at DESC NULLS LAST,f.fetched_at DESC NULLS LAST LIMIT 1) f ON true ";
    expect(sql).toContain(direct);
    const values = [region === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"], "20261215", 120];
    for (const cutoff of ["20261130", "20261215"]) {
      const params = [...values]; params[1] = cutoff;
      const actual = await db.query<AccumulationDbRow>(sql, params);
      const expected = await db.query<AccumulationDbRow>(sql.replace(direct, previous), params);
      expect(actual.rows).toEqual(expected.rows);
    }
  });
  it.each(["KR", "US"] as const)("partitions preserve every row and candle exactly once in %s", async region => {
    const values = [region === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"], "20261215", 120];
    await db.exec("BEGIN");
    try {
      const table = region === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
      const market = region === "KR" ? "KOSPI" : "NAS";
      await db.exec(`INSERT INTO ${table}(market,code,name,enabled,daily_active,instrument_type)
        SELECT '${market}','T' || i,'T' || i,true,true,'COMMON_STOCK' FROM generate_series(1,64) i`);
      if (region === "KR") await db.exec(`INSERT INTO instrument_fundamental_snapshots
        SELECT 'KOSPI','T' || i,40000000000,100,'2026-12-01','2026-12-15T00:00:00Z','KRW' FROM generate_series(1,64) i`);
      const expected = (await db.query<AccumulationDbRow>(buildAccumulationSql(region), values)).rows;
      const partitions: AccumulationDbRow[] = [];
      for (let index = 0; index < 16; index++) {
        const rows = (await db.query<AccumulationDbRow>(buildPartitionedAccumulationSql(region), [...values, 16, index])).rows;
        partitions.push(...rows);
      }
      const order = (rows: AccumulationDbRow[]) => rows.sort((a, b) => a.market.localeCompare(b.market) || a.code.localeCompare(b.code));
      expect(order(partitions)).toEqual(order(expected));
    } finally {
      await db.exec("ROLLBACK");
    }
  });
});
