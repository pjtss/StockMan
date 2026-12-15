import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("./db", () => ({ getPool: () => ({ connect: async () => ({ query, release: () => {} }) }) }));
import { groupAccumulationRows, loadAccumulationInstruments, type AccumulationDbRow } from "./accumulation-repository";
import { buildBulkProbeSql } from "../scripts/accumulation-bulk-probe-sql";

const db = new PGlite();
const flags = ["is_etp", "is_warrant", "is_preferred", "is_suspended", "is_etf", "is_derivative", "is_dr", "is_leveraged", "is_inverse"];

beforeAll(async () => {
  await db.exec("CREATE TABLE instrument_fundamental_snapshots (market text,code text,market_cap numeric,listed_shares numeric,observed_at timestamptz,fetched_at timestamptz,currency text)");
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
  query.mockImplementation(statement => typeof statement === "string" ? db.query(statement) : db.query(statement.text, statement.values));
}, 30000);
afterAll(async () => { await db.close(); });

describe("accumulation PostgreSQL queries", () => {
  it.each(["KR", "US"] as const)("pages the complete eligible universe without loss in %s", async region => {
    const asOf = new Date("2026-12-15T12:00:00Z");
    const expected = await loadAccumulationInstruments(region, asOf);
    const actual = [];
    let market = "", code = "";
    for (let n = 0; n < 10; n++) {
      const page = await loadAccumulationInstruments(region, asOf, { market, code, size: 1 });
      if (!page.length) break;
      actual.push(...page); ({ market, code } = page[0]);
    }
    expect(actual).toEqual(expected);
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
    const instruments = await loadAccumulationInstruments(region, new Date("2026-12-15T12:00:00Z"));
    expect(instruments.map(i => i.code)).toEqual(["A", "EMPTY"]);
    expect(instruments[0].candles).toHaveLength(120);
    expect(instruments[0].candles.every(c => c.open > 0)).toBe(true);
    expect(instruments[0].candles[0].date < instruments[0].candles[119].date).toBe(true);
    expect(instruments[1].candles).toEqual([]);
  });
  it.each(["KR", "US"] as const)("bulk plan preserves exact history including older fallback in %s", async region => {
    const expected = await loadAccumulationInstruments(region, new Date("2026-12-15T12:00:00Z"));
    const statement = query.mock.calls.filter(([arg]) => typeof arg === "object").at(-1)![0];
    const result = await db.query<AccumulationDbRow>(buildBulkProbeSql(region), [...statement.values, "20260901"]);
    expect(groupAccumulationRows(result.rows)).toEqual(expected);
  });
});
