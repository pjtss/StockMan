#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${STOCKMAN_BASE_URL:-http://127.0.0.1:3000}"
CRON_SECRET="${CRON_SECRET:?CRON_SECRET is required}"
RUN_ID="${CRON_RUN_ID:-us-minute-obv-adl-$(date -u +%Y%m%dT%H%M%SZ)-$$}"
REQUEST_ID="${RUN_ID}:us-minute-obv-adl"
START_MS="$(date +%s%3N)"

summarize_response() {
  node -e '
let text = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { text += chunk; });
process.stdin.on("end", () => {
  try {
    const source = JSON.parse(text);
    const result = {};
    for (const key of ["ok", "status", "skipped", "reason", "error", "instrumentCount", "successCount", "failureCount", "qualifiedCount", "durationMs", "fetchDurationMs", "fetchDurationP50Ms", "fetchDurationP95Ms"]) {
      if (source[key] !== undefined) result[key] = source[key];
    }
    for (const key of ["failureCodeCounts", "providerMessageCodeCounts"]) {
      const counts = source[key];
      if (!counts || typeof counts !== "object" || Array.isArray(counts)) continue;
      result[key] = Object.fromEntries(Object.entries(counts)
        .filter(([code, count]) => /^[A-Z][A-Z0-9_]{0,63}$/.test(code) && Number.isSafeInteger(count) && count > 0)
        .slice(0, 8));
    }
    process.stdout.write(JSON.stringify(result));
  } catch {
    process.stdout.write("{}");
  }
});
'
}

if output=$(curl --fail-with-body --silent --show-error --max-time 270 \
  -H "x-cron-secret: ${CRON_SECRET}" \
  -H "x-request-id: ${REQUEST_ID}" \
  -H "x-cron-run-id: ${RUN_ID}" \
  -X POST "${BASE_URL}/api/cron/us-minute-obv-adl" 2>&1); then
  duration_ms=$(( $(date +%s%3N) - START_MS ))
  summary="$(printf '%s' "$output" | summarize_response)"
  if [[ "$output" =~ \"ok\"[[:space:]]*:[[:space:]]*false ]]; then
    printf '[Cron] us-minute-obv-adl failed requestId=%s durationMs=%s summary=%s\n' "$REQUEST_ID" "$duration_ms" "$summary" >&2
    exit 1
  elif [[ "$output" =~ \"skipped\"[[:space:]]*:[[:space:]]*true ]]; then
    printf '[Cron] us-minute-obv-adl skipped requestId=%s durationMs=%s summary=%s\n' "$REQUEST_ID" "$duration_ms" "$summary"
  else
    printf '[Cron] us-minute-obv-adl completed requestId=%s durationMs=%s summary=%s\n' "$REQUEST_ID" "$duration_ms" "$summary"
  fi
else
  exit_code=$?
  duration_ms=$(( $(date +%s%3N) - START_MS ))
  printf '[Cron] us-minute-obv-adl request-failed requestId=%s durationMs=%s exit=%s\n' "$REQUEST_ID" "$duration_ms" "$exit_code" >&2
  exit "$exit_code"
fi
