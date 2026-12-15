#!/usr/bin/env bash
set -euo pipefail

# Reuse shared request tracing and response classification.
CRON_SCRIPT_SOURCE_ONLY=1 source "$(dirname "${BASH_SOURCE[0]}")/oci-cron.sh"

run_cron_endpoint "sync-filings" 50 "/api/cron/sync-filings"
run_cron_endpoint "sec-edgar" 180 "/api/cron/sec-edgar"
ELAPSED_MS=$(( $(date +%s%3N) - START_MS ))
print_cron_summary "$ELAPSED_MS"
(( FAILED_COUNT == 0 ))
