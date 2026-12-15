import { beforeEach, describe, expect, it, vi } from "vitest";
import { acquireAccumulationClient, groupAccumulationRows, loadAccumulationInstruments, type AccumulationDbRow } from "./accumulation-repository";
import type { Pool } from "pg";
const { query, release } = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn() }));
vi.mock("./db", () => ({ getPool: () => ({ connect: async () => ({ query, release }) }) }));
const row: AccumulationDbRow = { market: "NAS", code: "A", name: "A", market_cap: null, listed_shares: null, fundamental_updated_at: null,
  candles: [["20260903", null, "2026-09-04T00:00:00Z", 1, 2, 1, 2, 100]] };
beforeEach(() => {
  query.mockReset().mockImplementation(async (statement: string | object) =>
    statement === "SELECT pg_export_snapshot() AS snapshot" ? { rows: [{ snapshot: "00000003-0000001B-1" }] } : { rows: [] });
  release.mockReset();
});
describe("accumulation repository", () => {
  it("normalizes UTC timestamps exactly like Date across calendar boundaries", () => {
    const values: string[] = [];
    for (const year of ["0000", "1900", "2000", "2024", "2026", "9999"]) {
      for (let month = 0; month <= 13; month++) for (let day = 0; day <= 32; day++) {
        const date = year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
        for (const time of ["00:00:00", "23:59:59.123456", "24:00:00", "23:59:60"]) values.push(date + "T" + time + "+00:00");
      }
    }
    values.push("2026-09-03T15:30:00+09:00", "invalid");
    const candles = values.map(value => ["20260903", null, value, 1, 2, 1, 2, 100] as NonNullable<AccumulationDbRow["candles"]>[number]);
    const actual = groupAccumulationRows([{ ...row, candles }])[0].candles.map(c => c.updatedAt);
    const expected = values.map(value => {
      const date = new Date(value);
      return Number.isFinite(date.getTime()) ? date.toISOString() : "";
    });
    expect(actual).toEqual(expected);
  });
  it("keeps cached timestamp conversions after reaching the cache bound", () => {
    const times = Array.from({ length: 8193 }, (_, i) => new Date(1700000000000 + i).toISOString().replace("Z", "+01:00"));
    const expected = [...times, times[0], times[8192]].map(time => new Date(time).toISOString());
    const candles = [...times, times[0], times[8192]].map(time =>
      ["20260903", null, time, 1, 2, 1, 2, 100] as NonNullable<AccumulationDbRow["candles"]>[number]);
    const iso = vi.spyOn(Date.prototype, "toISOString");
    try {
      const mapped = groupAccumulationRows([{ ...row, candles }])[0].candles;
      expect(mapped.map(c => c.updatedAt)).toEqual(expected);
      expect(iso).toHaveBeenCalledTimes(8194);
    } finally { iso.mockRestore(); }
  });
  it("normalizes packed milliseconds exactly like ISO timestamps", () => {
    const times = [-2208988800000, -86400001, -1, 0, 1, 951782400123, 1767225600999, 4102444799999, 4102444800000];
    const candles = times.map(time => ["20261215", time, time, 1, 2, 1, 2, 100] as [string, number, number, number, number, number, number, number]);
    const packed = groupAccumulationRows([{ ...row, candles: { v: 1, c: candles } }]);
    const raw = groupAccumulationRows([{ ...row, candles: candles.map(([date, trading, fetched, ...values]) =>
      [date, new Date(trading).toISOString(), new Date(fetched).toISOString(), ...values] as NonNullable<AccumulationDbRow["candles"]>[number]) }]);
    expect(packed).toEqual(raw);
  });
  it("defers only safe packed timestamps without changing their ISO representation", () => {
    const times = [-2208988800000, -1, 0, 1767225600999, 4102444799999, 4102444800000, 1.5];
    const candles = times.map(time => ["20261215", time, time, 1, 2, 1, 2, 100] as [string, number, number, number, number, number, number, number]);
    const input = [{ ...row, candles: { v: 1 as const, c: candles } }];
    const deferred = groupAccumulationRows(input, { deferPackedTimestamps: true })[0].candles;
    expect(deferred.slice(0, 5).map(c => c.updatedAt)).toEqual(times.slice(0, 5));
    expect(deferred.slice(5).map(c => c.updatedAt)).toEqual(times.slice(5).map(t => new Date(t).toISOString()));
    const eager = groupAccumulationRows(input)[0].candles;
    expect(deferred.map(c => typeof c.updatedAt === "number" ? new Date(c.updatedAt).toISOString() : c.updatedAt))
      .toEqual(eager.map(c => c.updatedAt));
  });
  it("maps aggregated candles and preserves nulls as invalid, not zero", () => {
    const groups = groupAccumulationRows([row, { ...row, market: "NYS", candles: [["20260903", null, null, null, 2, 1, 2, 100]] }, { ...row, code: "EMPTY", candles: null }]);
    expect(groups).toHaveLength(3);
    expect(groups[1].candles[0].open).toBeNaN();
    expect(groups[0].marketCap).toBeNull(); expect(groups[2].candles).toEqual([]);
  });
  it("normalizes repeated and invalid timestamps without changing their values", () => {
    const candle = ["20260903", "2026-09-03T15:30:00+09:00", "invalid", 1, 2, 1, 2, 100] as NonNullable<AccumulationDbRow["candles"]>[number];
    const result = groupAccumulationRows([{ ...row, candles: [candle, candle] }]);
    expect(result[0].candles.map(c => [c.tradingAt, c.updatedAt])).toEqual([
      ["2026-09-03T06:30:00.000Z", ""], ["2026-09-03T06:30:00.000Z", ""],
    ]);
  });
  it.each(["KR", "US"] as const)("uses one shared read-only snapshot and active common-stock restrictions for %s", async region => {
    await loadAccumulationInstruments(region, new Date("2026-09-06T00:00:00Z"));
    const calls = query.mock.calls.map(([arg]) => arg);
    expect(calls.filter(arg => arg === "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY")).toHaveLength(17);
    expect(calls.filter(arg => arg === "SET TRANSACTION SNAPSHOT '00000003-0000001B-1'")).toHaveLength(16);
    expect(calls.filter(arg => arg === "SET LOCAL statement_timeout = '30000ms'")).toHaveLength(16);
    const statements = calls.filter(arg => typeof arg === "object");
    expect(statements).toHaveLength(16);
    expect(statements.map(s => s.values.slice(3))).toEqual(Array.from({ length: 16 }, (_, i) => [16, i, "{}"]));
    const statement = statements[0];
    const sql = statement.text;
    const params = statement.values;
    expect(sql).toContain("u.daily_active = true"); expect(sql).toContain("u.instrument_type = 'COMMON_STOCK'");
    expect(sql).toContain("json_agg(json_build_array(x.candle_date");
    expect(sql).toContain("FROM (SELECT c.candle_date");
    expect(sql).toContain("c.market=e.market AND c.code=e.code AND c.timeframe='D' AND c.close IS NOT NULL AND c.candle_date <= $2");
    expect(sql).toContain("ORDER BY c.candle_date DESC LIMIT $3) x) END END AS candles");
    expect(sql).toContain("AS history_reused");
    expect(sql).toContain("CASE WHEN h.market IS NOT NULL THEN COALESCE(h.packed_candles,h.candles) ELSE (SELECT");
    expect(sql).not.toContain("ROW_NUMBER()");
    expect(sql).toContain("c.high >= GREATEST(c.open, c.low, c.close)");
    expect(sql).not.toContain("c.volume>0"); expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
    expect(params[2]).toBe(120);
    if (region === "KR") {
      expect(sql).toContain("u.is_etp"); expect(sql).toContain("u.is_warrant"); expect(sql).toContain("u.is_preferred");
      expect(sql).toContain("u.trading_halt_code"); expect(sql).toContain("u.managed_issue_code");
      expect(sql).toContain("f.market_cap > 30000000000");
      expect(sql).toContain("f.currency = 'KRW'");
      expect(sql).toContain("f.fetched_at >= (to_date($2, 'YYYYMMDD') + INTERVAL '1 day' - INTERVAL '24 hours')");
      expect(sql).toContain("f.fetched_at < (to_date($2, 'YYYYMMDD') + INTERVAL '1 day')");
    }
    else { expect(sql).not.toContain("f.market_cap >"); for (const flag of ["is_etf", "is_warrant", "is_derivative", "is_dr", "is_leveraged", "is_inverse"]) expect(sql).toContain(`u.${flag}`); }
  });
  it("stops scheduling partitions when the scan budget expires and releases the snapshot", async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      query.mockImplementation(async (statement: string | object) => {
        if (statement === "SELECT pg_export_snapshot() AS snapshot") {
          clock.mockReturnValue(now + 45_001);
          return { rows: [{ snapshot: "00000003-0000001B-1" }] };
        }
        return { rows: [] };
      });
      await expect(loadAccumulationInstruments("US", new Date("2026-09-06T00:00:00Z"))).rejects.toThrow("ACCUMULATION_SCAN_TIMEOUT");
      expect(query.mock.calls.some(([statement]) => typeof statement === "object")).toBe(false);
      expect(query).toHaveBeenCalledWith("ROLLBACK");
      expect(release).toHaveBeenCalled();
    } finally { clock.mockRestore(); }
  });

  it("bounds active partition queries while completing all partitions", async () => {
    let active = 0, peak = 0, completed = 0;
    query.mockImplementation(async (statement: string | object) => {
      if (statement === "SELECT pg_export_snapshot() AS snapshot") return { rows: [{ snapshot: "00000003-0000001B-1" }] };
      if (typeof statement === "object") {
        active++;
        peak = Math.max(peak, active);
        await new Promise(resolve => setTimeout(resolve, 2));
        active--;
        completed++;
      }
      return { rows: [] };
    });
    await loadAccumulationInstruments("US", new Date());
    expect(completed).toBe(16);
    expect(peak).toBe(4);
  });

  it("maps completed partitions before the final partition finishes", async () => {
    let finishLast!: () => void;
    let lastStarted!: () => void;
    const mapped = new Set<number>();
    const started = new Promise<void>(resolve => { lastStarted = resolve; });
    const last = new Promise<void>(resolve => { finishLast = resolve; });
    query.mockImplementation(async (statement: any) => {
      if (statement === "SELECT pg_export_snapshot() AS snapshot") return { rows: [{ snapshot: "00000003-0000001B-1" }] };
      if (typeof statement === "object") {
        const index = statement.values[4];
        if (index === 15) { lastStarted(); await last; }
        return { rows: [{ ...row, code: String(index), get candles() { mapped.add(index); return row.candles; } }] };
      }
      return { rows: [] };
    });
    const result = loadAccumulationInstruments("US", new Date());
    await started;
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(mapped.size).toBe(15);
    finishLast();
    expect(await result).toHaveLength(16);
    expect(mapped.size).toBe(16);
  });
  it("rolls back and releases the connection on query failure", async () => {
    query.mockImplementation(async (statement: string | object) => {
      if (statement === "SELECT pg_export_snapshot() AS snapshot") return { rows: [{ snapshot: "00000003-0000001B-1" }] };
      if (typeof statement === "object") throw new Error("timeout");
      return { rows: [] };
    });
    await expect(loadAccumulationInstruments("US", new Date())).rejects.toThrow("timeout");
    expect(query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(release).toHaveBeenCalledTimes(5);
    expect(release).toHaveBeenCalledWith(false);
  });
  it("releases a connection acquired after the deadline", async () => {
    let complete!: (client: { release: typeof release }) => void;
    const pool = { connect: () => new Promise(resolve => { complete = resolve; }) } as unknown as Pool;
    await expect(acquireAccumulationClient(pool, 1)).rejects.toThrow("ACCUMULATION_POOL_TIMEOUT");
    complete({ release });
    await Promise.resolve();
    expect(release).toHaveBeenCalledOnce();
  });
});
