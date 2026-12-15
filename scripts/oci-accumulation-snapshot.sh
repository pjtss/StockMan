#!/usr/bin/env bash
set -euo pipefail
secret="${CRON_SECRET:?CRON_SECRET is required}"
base="${STOCKMAN_BASE_URL:-http://127.0.0.1:3000}"
refresh_region() {
  local region="$1"
  if ! printf 'header = "x-cron-secret: %s"\n' "$secret" | curl --config - --fail --silent --show-error \
    --max-time 900 --output /dev/null -X POST "$base/api/cron/accumulation-snapshot?region=$region"; then
    echo "Accumulation snapshot refresh failed: $region" >&2
    return 1
  fi
  echo "Accumulation snapshot refresh completed: $region"
}
status=0
refresh_region KR || status=1
refresh_region US || status=1
exit "$status"
