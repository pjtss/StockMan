#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${STOCKMAN_BASE_URL:-http://127.0.0.1:3000}"
REQUEST_ID="rss-$(date -u +%Y%m%dT%H%M%SZ)-$$"

RSS_EXIT=0
curl --fail-with-body --silent --show-error --max-time 180 \
  -H "x-rss-scheduler: 1" \
  -H "x-request-id: ${REQUEST_ID}" \
  -H "x-cron-run-id: ${REQUEST_ID}" \
  -X POST "${BASE_URL}/api/cron/market-rss" || RSS_EXIT=$?

if (( RSS_EXIT != 0 )); then
  exit 1
fi
