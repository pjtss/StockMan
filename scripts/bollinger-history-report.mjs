export const BOLLINGER_HISTORY_LOOKBACK_DAYS = 90;
export const BOLLINGER_HISTORY_MAX_ROWS_PER_MODULE = 10000;

export const BOLLINGER_HISTORY_QUERY = `WITH eligible_runs AS (
  SELECT module_key, market, timeframe, duration_ms, summary, started_at, id,
         ROW_NUMBER() OVER (PARTITION BY module_key ORDER BY started_at DESC, id DESC) AS module_rank
    FROM automation_runs
   WHERE module_key IN ('kr-bollinger-band', 'kr-bollinger-middle-lower', 'us-bollinger-band')
     AND status = 'SUCCESS'
     AND started_at >= NOW() - ($1::int * INTERVAL '1 day')
     AND COALESCE(summary->'scanMetrics'->>'totalDurationMs', '') ~ '^[0-9]+(\\.[0-9]+)?$'
     AND COALESCE(summary->'cacheHit', 'false'::jsonb) <> 'true'::jsonb
)
SELECT module_key, market, timeframe, duration_ms, summary, summary->'policy' AS policy
  FROM eligible_runs
 WHERE module_rank <= $2
 ORDER BY module_key, market, timeframe, started_at DESC, id DESC`;

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.ceil(sorted.length * p) - 1] : null;
}

function readMetric(summary, key) {
  const rawValue = summary?.scanMetrics?.[key];
  if (rawValue == null || rawValue === "") return null;
  const value = Number(rawValue);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function summarizeBollingerHistoryRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    const policy = row.policy ?? null;
    const policyKey = JSON.stringify(policy);
    const key = [row.module_key, row.market ?? "unknown", row.timeframe ?? "unknown", policyKey].join("/");
    const group = groups.get(key) ?? { moduleKey: row.module_key, market: row.market, timeframe: row.timeframe, policy, samples: [] };
    const summary = typeof row.summary === "string" ? JSON.parse(row.summary) : row.summary;
    const duration = row.duration_ms == null ? null : Number(row.duration_ms);
    const sample = {
      candleRowCount: readMetric(summary, "candleRowCount"),
      calculationDurationMs: readMetric(summary, "calculationDurationMs"),
      totalDurationMs: readMetric(summary, "totalDurationMs"),
      runDurationMs: duration != null && Number.isFinite(duration) && duration >= 0 ? duration : null,
    };
    if (sample.totalDurationMs == null) continue;
    group.samples.push(sample);
    groups.set(key, group);
  }

  return [...groups.values()].map(({ moduleKey, market, timeframe, policy, samples }) => {
    const metricNames = ["candleRowCount", "calculationDurationMs", "totalDurationMs", "runDurationMs"];
    const metrics = Object.fromEntries(metricNames.map((name) => {
      const values = samples.map((sample) => sample[name]).filter((value) => value != null);
      return [name, { sampleCount: values.length, p50: percentile(values, 0.5), p95: percentile(values, 0.95) }];
    }));
    return { moduleKey, market, timeframe, policy, sampleCount: samples.length, metrics };
  });
}
