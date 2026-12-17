import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import {
  BOLLINGER_HISTORY_QUERY,
  summarizeBollingerHistoryRows,
} from "./bollinger-history-report.mjs";

async function createHistoryDb() {
  const db = new PGlite();
  await db.exec(`CREATE TABLE automation_runs (
    id bigint PRIMARY KEY, module_key text NOT NULL, market text, timeframe text,
    status text NOT NULL, started_at timestamptz NOT NULL, duration_ms integer, summary jsonb NOT NULL
  )`);
  return db;
}

async function insertRun(db: PGlite, {
  id, moduleKey = "kr-bollinger-band", market = "KOSPI", timeframe = "D", status = "SUCCESS",
  daysAgo = 1, durationMs = 30, totalDurationMs = 100, calculationDurationMs = 70,
  candleRowCount = 100, policy = { period: 20, zone: "LOWER_OR_BELOW" }, cacheHit = false,
}: {
  id: number; moduleKey?: string; market?: string; timeframe?: string; status?: string;
  daysAgo?: number; durationMs?: number | null; totalDurationMs?: number | null;
  calculationDurationMs?: number; candleRowCount?: number; policy?: Record<string, unknown>;
  cacheHit?: boolean;
}) {
  const summary = {
    policy,
    cacheHit,
    scanMetrics: { candleRowCount, calculationDurationMs, totalDurationMs },
  };
  await db.query(`INSERT INTO automation_runs
    (id, module_key, market, timeframe, status, started_at, duration_ms, summary)
    VALUES ($1, $2, $3, $4, $5, NOW() - ($6::int * INTERVAL '1 day'), $7, $8::jsonb)`,
  [id, moduleKey, market, timeframe, status, daysAgo, durationMs, JSON.stringify(summary)]);
}

it("filters ineligible history and keeps policy groups with their own percentiles", async () => {
  const db = await createHistoryDb();
  try {
    await insertRun(db, { id: 1, daysAgo: 10, durationMs: 10, totalDurationMs: 100, calculationDurationMs: 70, candleRowCount: 100 });
    await insertRun(db, { id: 2, daysAgo: 5, durationMs: 20, totalDurationMs: 200, calculationDurationMs: 150, candleRowCount: 200 });
    await insertRun(db, { id: 3, daysAgo: 4, policy: { period: 20, zone: "MIDDLE_TO_LOWER" }, totalDurationMs: 300 });
    await insertRun(db, { id: 4, daysAgo: 3, cacheHit: true, totalDurationMs: 999 });
    await insertRun(db, { id: 5, daysAgo: 2, status: "PARTIAL", totalDurationMs: 888 });
    await insertRun(db, { id: 6, daysAgo: 91, totalDurationMs: 777 });
    await insertRun(db, { id: 7, moduleKey: "kr-bollinger-middle-lower", totalDurationMs: 400 });
    await insertRun(db, { id: 8, moduleKey: "us-bollinger-band", market: "NAS", totalDurationMs: 500 });
    await insertRun(db, { id: 9, moduleKey: "unrelated-module", totalDurationMs: 600 });

    const rows = (await db.query(BOLLINGER_HISTORY_QUERY, [90, 100])).rows;
    const report = summarizeBollingerHistoryRows(rows);
    expect(rows).toHaveLength(5);
    expect(report).toHaveLength(4);

    const standard = report.find((group) => group.moduleKey === "kr-bollinger-band" && group.policy?.zone === "LOWER_OR_BELOW");
    expect(standard?.sampleCount).toBe(2);
    expect(standard?.metrics.totalDurationMs).toEqual({ sampleCount: 2, p50: 100, p95: 200 });
    expect(standard?.metrics.calculationDurationMs).toEqual({ sampleCount: 2, p50: 70, p95: 150 });
    expect(standard?.metrics.candleRowCount).toEqual({ sampleCount: 2, p50: 100, p95: 200 });
    expect(standard?.metrics.runDurationMs).toEqual({ sampleCount: 2, p50: 10, p95: 20 });
  } finally {
    await db.close();
  }
}, 30000);


it("applies the sample cap independently to each module", async () => {
  const db = await createHistoryDb();
  try {
    await insertRun(db, { id: 1, daysAgo: 3, totalDurationMs: 100 });
    await insertRun(db, { id: 2, daysAgo: 2, totalDurationMs: 200 });
    await insertRun(db, { id: 3, daysAgo: 1, totalDurationMs: 300 });
    await insertRun(db, { id: 4, moduleKey: "us-bollinger-band", market: "NAS", totalDurationMs: 400 });
    const rows = (await db.query(BOLLINGER_HISTORY_QUERY, [90, 1])).rows;
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.module_key === "kr-bollinger-band")?.summary.scanMetrics.totalDurationMs).toBe(300);
    expect(rows.find((row) => row.module_key === "us-bollinger-band")?.summary.scanMetrics.totalDurationMs).toBe(400);
  } finally {
    await db.close();
  }
}, 30000);
