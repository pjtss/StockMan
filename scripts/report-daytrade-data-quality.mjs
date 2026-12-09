import "./load-local-env.mjs";
import { Client } from "pg";
import { assessDailyResearchReadiness, assessIntradayResearchReadiness, calendarAgeDays, marketDateKey } from "./daytrade-data-quality-utils.mjs";

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query("BEGIN READ ONLY");
  const tables = [
    ["KR", "D", "Asia/Seoul", "kr_instrument_universe_candles"],
    ["US", "D", "America/New_York", "us_instrument_universe_candles"],
    ["KR", "1m", "Asia/Seoul", "kr_minute_candles"],
    ["US", "1m", "America/New_York", "us_minute_candles"],
  ];
  const asOf = new Date();
  const results = [];
  for (const [market, timeframe, timeZone, table] of tables) {
    const query = timeframe === "D"
      ? `SELECT COUNT(*)::int AS rows, COUNT(DISTINCT code)::int AS instruments, MIN(candle_date) AS min_date, MAX(candle_date) AS max_date, COUNT(DISTINCT candle_date)::int AS dates FROM ${table} WHERE timeframe='D' AND close > 0 AND volume > 0`
      : `SELECT COUNT(*)::int AS rows, COUNT(DISTINCT code)::int AS instruments, MIN(candle_date) AS min_date, MAX(candle_date) AS max_date, COUNT(DISTINCT candle_date)::int AS dates, COUNT(DISTINCT candle_time)::int AS times FROM ${table} WHERE close > 0`;
    const row = (await client.query(query)).rows[0];
    const asOfMarketDate = marketDateKey(asOf, timeZone);
    const ageCalendarDays = row.max_date == null ? null : calendarAgeDays(row.max_date, asOfMarketDate);
    const daily = timeframe === "D";
    const readiness = daily
      ? assessDailyResearchReadiness({ dates: row.dates, ageCalendarDays })
      : assessIntradayResearchReadiness({ dates: row.dates });
    results.push({
      market, timeframe, timeZone, table, ...row, asOfMarketDate, ageCalendarDays,
      readiness,
      usableForDailyResearch: daily && readiness === "READY",
      usableForIntradayValidation: !daily && readiness === "READY",
    });
  }

  const relationCheck = await client.query(`SELECT to_regclass('intraday_turnover_observations') IS NOT NULL AS turnover_observations,
    to_regclass('automation_runs') IS NOT NULL AS automation_runs,
    to_regclass('feature_module_settings') IS NOT NULL AS feature_module_settings,
    to_regclass('intraday_detection_runs') IS NOT NULL AS intraday_detection_runs,
    to_regclass('intraday_detection_ticks') IS NOT NULL AS intraday_detection_ticks`);
  const relations = relationCheck.rows[0];

  let turnoverObservations = { status: "UNAVAILABLE_TABLE", markets: [] };
  if (relations.turnover_observations) {
    const result = await client.query(`SELECT market,COUNT(*)::int AS observations,COUNT(DISTINCT code)::int AS instruments,
      COUNT(DISTINCT session_date)::int AS sessions,MIN(bucket_at) AS first_source_at,MAX(bucket_at) AS last_source_at,
      MAX(observed_at) AS last_persisted_at FROM intraday_turnover_observations GROUP BY market ORDER BY market`);
    turnoverObservations = { status: result.rows.length ? "AVAILABLE" : "EMPTY", markets: result.rows };
  }

  let automation = { status: "UNAVAILABLE_TABLE", modules: [] };
  if (relations.automation_runs) {
    const [runs, settings] = await Promise.all([
      client.query(`SELECT module_key,COUNT(*) FILTER (WHERE started_at >= NOW()-INTERVAL '7 days')::int AS runs_7d,
        COUNT(*) FILTER (WHERE started_at >= NOW()-INTERVAL '30 days')::int AS runs_30d,
        MAX(started_at) AS latest_started_at,
        MAX(started_at) FILTER (WHERE status='SUCCESS') AS latest_success_at,
        (ARRAY_AGG(status ORDER BY started_at DESC))[1] AS latest_status
        FROM automation_runs WHERE module_key IN ('kr-daily-cache','us-daily-cache') GROUP BY module_key ORDER BY module_key`),
      relations.feature_module_settings
        ? client.query(`SELECT module_key,settings->>'enabled' AS enabled_override,settings->>'intervalSeconds' AS interval_seconds_override,updated_at
          FROM feature_module_settings WHERE module_key IN ('kr-daily-cache','us-daily-cache') ORDER BY module_key`)
        : Promise.resolve({ rows: [] }),
    ]);
    const bySetting = new Map(settings.rows.map((row) => [row.module_key, row]));
    automation = {
      status: "AVAILABLE",
      modules: ["kr-daily-cache", "us-daily-cache"].map((moduleKey) => ({
        moduleKey,
        runtimeDefaults: { enabled: true, intervalSeconds: 3600 },
        settingOverride: bySetting.get(moduleKey) ?? null,
        runHistory: runs.rows.find((row) => row.module_key === moduleKey) ?? { runs_7d: 0, runs_30d: 0, latest_started_at: null, latest_success_at: null, latest_status: "NEVER_RECORDED" },
      })),
    };
  }

  let workerHistory = { status: "UNAVAILABLE_SCHEMA", latestRun: null, days: [] };
  if (relations.intraday_detection_runs && relations.intraday_detection_ticks) {
    const [latestRun, days] = await Promise.all([
      client.query(`SELECT run_id,worker_status,started_at,finished_at,(error IS NOT NULL) AS has_error FROM intraday_detection_runs ORDER BY started_at DESC LIMIT 1`),
      client.query(`SELECT date_trunc('day',observed_at) AS day,COUNT(*)::int AS ticks,SUM(planned_count)::int AS planned,
        SUM(executed_count)::int AS executed,SUM(failed_count)::int AS failed,MAX(observed_at) AS latest
        FROM intraday_detection_ticks WHERE observed_at >= NOW()-INTERVAL '90 days' GROUP BY 1 ORDER BY 1 DESC LIMIT 10`),
    ]);
    workerHistory = { status: "AVAILABLE", latestRun: latestRun.rows[0] ?? null, days: days.rows };
  }

  await client.query("ROLLBACK");
  const intradayResults = results.filter((item) => item.timeframe === "1m");
  const dailyResults = results.filter((item) => item.timeframe === "D");
  console.log(JSON.stringify({
    generatedAt: asOf.toISOString(),
    policy: { minimumIntradaySessions: 20, minimumDailySessions: 60, maximumDailyAgeCalendarDays: 7, completedBarsOnly: true, noPromotionWhenInsufficient: true },
    results,
    readiness: {
      dailyResearch: Object.fromEntries(dailyResults.map((item) => [item.market, item.readiness])),
      intradayPromotion: Object.fromEntries(intradayResults.map((item) => [item.market, item.readiness])),
      readyForIntradayPromotion: intradayResults.every((item) => item.usableForIntradayValidation),
    },
    sourceObservations: turnoverObservations,
    dailyCacheAutomation: automation,
    intradayWorkerHistory: workerHistory,
    schemaAvailability: relations,
  }, null, 2));
} catch (error) {
  try { await client.query("ROLLBACK"); } catch {}
  throw error;
} finally { await client.end(); }
