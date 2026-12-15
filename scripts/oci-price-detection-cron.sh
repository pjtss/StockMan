#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${STOCKMAN_BASE_URL:-http://127.0.0.1:3000}"
CRON_SECRET="${CRON_SECRET:?CRON_SECRET is required}"
RUN_ID="price-detection-$(date -u +%Y%m%dT%H%M%SZ)-$$"
START_MS="$(date +%s%3N)"

if output=$(printf 'header = "x-cron-secret: %s"\n' "$CRON_SECRET" | curl --config - --fail-with-body --silent --show-error --max-time 190 \
  -H "x-request-id: ${RUN_ID}" \
  -H "x-cron-run-id: ${RUN_ID}" \
  -X POST "${BASE_URL}/api/cron/price-detection" 2>&1); then
  duration_ms=$(( $(date +%s%3N) - START_MS ))
  if ! summary=$(printf '%s' "$output" | node -e '
    let s="";
    process.stdin.on("data",c=>s+=c);
    process.stdin.on("end",()=>{
      try {
        const data=JSON.parse(s);
        if(data.ok!==true) { process.exitCode=1; return; }
        const summary={};
        for(const key of ["rules","eligibleRules","checked","quoteFailures","matched"]) {
          if(Number.isSafeInteger(data[key]) && data[key]>=0) summary[key]=data[key];
        }
        if(data.skipped===true) summary.skipped=true;
        process.stdout.write(JSON.stringify(summary));
      } catch { process.exitCode=1; }
    });'); then
    printf '[Cron] price-detection failed requestId=%s durationMs=%s\n' "$RUN_ID" "$duration_ms" >&2
    exit 1
  fi
  printf '[Cron] price-detection completed requestId=%s durationMs=%s summary=%s\n' "$RUN_ID" "$duration_ms" "$summary"
else
  exit_code=$?
  duration_ms=$(( $(date +%s%3N) - START_MS ))
  printf '[Cron] price-detection request-failed requestId=%s durationMs=%s exit=%s\n' "$RUN_ID" "$duration_ms" "$exit_code" >&2
  exit "$exit_code"
fi
