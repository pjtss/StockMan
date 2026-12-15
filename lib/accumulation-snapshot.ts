import { promisify } from "node:util";
import { gzip, gunzip } from "node:zlib";
import { getPool } from "./db";
import { loadAccumulationInstruments } from "./accumulation-repository";
import { cacheDateCutoff, type AccumulationRegion } from "./accumulation-session";
import type { AccumulationInstrument } from "./accumulation-scan";
import { commonStockEligibilitySql } from "./instrument-eligibility";

const compress = promisify(gzip), decompress = promisify(gunzip);
const VERSION = 1, PAGE_SIZE = 50, MAX_AGE_MS = 60 * 60_000;
type Snapshot = { generatedAt: string; cutoff: string; instruments: AccumulationInstrument[] };
const memory = new Map<AccumulationRegion, { checkedAt: number; snapshot: Snapshot }>();
const loading = new Map<AccumulationRegion, Promise<Snapshot>>();

/** Publish only a complete generation. The session lock prevents overlapping refreshes. */
export async function refreshAccumulationSnapshot(region: AccumulationRegion, asOf = new Date()) {
  const pool = getPool(), lock = await pool.connect();
  const started = Date.now();
  let locked = false, destroy = false;
  try {
    const result = await lock.query("SELECT pg_try_advisory_lock(194195, $1) AS locked", [region === "KR" ? 1 : 2]);
    locked = result.rows[0]?.locked === true;
    if (!locked) return { skipped: true, count: 0 };
    const instruments: AccumulationInstrument[] = [];
    let market = "", code = "";
    while (true) {
      if (Date.now() - started > 14 * 60_000) throw new Error("SNAPSHOT_REFRESH_TIMEOUT");
      const page = await loadAccumulationInstruments(region, asOf, { market, code, size: PAGE_SIZE });
      if (!page.length) break;
      const last = page[page.length - 1];
      if (last.market === market && last.code === code) throw new Error("SNAPSHOT_CURSOR_STALLED");
      instruments.push(...page); market = last.market; code = last.code;
      if (page.length < PAGE_SIZE) break;
    }
    if (!instruments.length) throw new Error("SNAPSHOT_EMPTY_UNIVERSE");
    const payload = await compress(Buffer.from(JSON.stringify(instruments)), { level: 3 });
    await lock.query(`INSERT INTO accumulation_snapshots(region,version,as_of,cutoff,payload,instrument_count)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(region) DO UPDATE SET version=EXCLUDED.version,
      as_of=EXCLUDED.as_of,cutoff=EXCLUDED.cutoff,payload=EXCLUDED.payload,instrument_count=EXCLUDED.instrument_count`,
    [region, VERSION, asOf, cacheDateCutoff(region, asOf), payload, instruments.length]);
    memory.delete(region);
    return { skipped: false, count: instruments.length };
  } finally {
    if (locked) {
      try { await lock.query("SELECT pg_advisory_unlock(194195, $1)", [region === "KR" ? 1 : 2]); }
      catch { destroy = true; }
    }
    lock.release(destroy);
  }
}

/** Check generation metadata before fetching or decompressing the payload. */
export async function readAccumulationSnapshot(region: AccumulationRegion, asOf = new Date()): Promise<Snapshot> {
  const cached = memory.get(region);
  const cutoff = cacheDateCutoff(region, asOf);
  const usable = (snapshot: Snapshot) => snapshot.cutoff === cutoff && Date.parse(snapshot.generatedAt) <= asOf.getTime()
    && asOf.getTime() - Date.parse(snapshot.generatedAt) <= MAX_AGE_MS;
  if (cached && Date.now() - cached.checkedAt < 15_000 && usable(cached.snapshot)) return cached.snapshot;
  const existing = loading.get(region);
  if (existing) {
    const snapshot = await existing;
    if (!usable(snapshot)) throw new Error("SNAPSHOT_STALE");
    return snapshot;
  }
  const work = (async () => {
    const pool = getPool();
    const meta = (await pool.query("SELECT version,as_of,cutoff FROM accumulation_snapshots WHERE region=$1", [region])).rows[0];
    if (!meta || meta.version !== VERSION) throw new Error("SNAPSHOT_UNAVAILABLE");
    const generatedAt = new Date(meta.as_of).toISOString();
    if (!usable({ generatedAt, cutoff: meta.cutoff, instruments: [] })) throw new Error("SNAPSHOT_STALE");
    if (cached && cached.snapshot.generatedAt === generatedAt && usable(cached.snapshot)) {
      cached.checkedAt = Date.now(); return cached.snapshot;
    }
    const row = (await pool.query("SELECT payload FROM accumulation_snapshots WHERE region=$1 AND version=$2 AND as_of=$3", [region, VERSION, generatedAt])).rows[0];
    if (!row) throw new Error("SNAPSHOT_CHANGED");
    const snapshot: Snapshot = { generatedAt, cutoff: meta.cutoff, instruments: JSON.parse((await decompress(row.payload)).toString("utf8")) };
    if (!Array.isArray(snapshot.instruments) || !usable(snapshot)) throw new Error("SNAPSHOT_STALE");
    memory.set(region, { checkedAt: Date.now(), snapshot });
    return snapshot;
  })().finally(() => { loading.delete(region); });
  loading.set(region, work);
  return work;
}

/** Recheck the official active common-stock master before using a saved generation. */
export async function filterActiveSnapshotInstruments(region: AccumulationRegion, instruments: AccumulationInstrument[]) {
  const table = region === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
  const rows = (await getPool().query(`SELECT market,code FROM ${table} WHERE ${commonStockEligibilitySql(region)}`)).rows;
  const active = new Set(rows.map(row => `${row.market}\0${row.code}`));
  return instruments.filter(row => active.has(`${row.market}\0${row.code}`));
}
