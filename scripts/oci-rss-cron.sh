#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${STOCKMAN_BASE_URL:-http://127.0.0.1:3000}"
CRON_SECRET="${CRON_SECRET:?CRON_SECRET is required}"
REQUEST_ID="rss-$(date -u +%Y%m%dT%H%M%SZ)-$$"

PRICE_DETECTION_EXIT=0
curl --fail-with-body --silent --show-error --max-time 90 \
  -H "x-cron-secret: ${CRON_SECRET}" \
  -H "x-request-id: price-detection-${REQUEST_ID}" \
  -H "x-cron-run-id: price-detection-${REQUEST_ID}" \
  -X POST "${BASE_URL}/api/cron/price-detection" || PRICE_DETECTION_EXIT=$?

RSS_EXIT=0
curl --fail-with-body --silent --show-error --max-time 180 \
  -H "x-rss-scheduler: 1" \
  -H "x-request-id: ${REQUEST_ID}" \
  -H "x-cron-run-id: ${REQUEST_ID}" \
  -X POST "${BASE_URL}/api/cron/market-rss" || RSS_EXIT=$?

if (( PRICE_DETECTION_EXIT != 0 || RSS_EXIT != 0 )); then
  exit 1
fi
