#!/usr/bin/env bash
set -uo pipefail

# Report timings and counts only. Journal messages never reach the workflow log.
probe_journal() {
  local identity="$1" mode="$2" unit="$3"
  local started output status count
  local -a command=(timeout 8s journalctl --system --no-pager --quiet --boot --reverse --lines=5 --output=cat --output-fields=PRIORITY)
  if [[ "$mode" == "unit" ]]; then
    command+=("--unit=$unit")
  else
    command+=("_SYSTEMD_UNIT=$unit")
  fi
  started="$(date +%s%3N)"
  if [[ "$identity" == "stockman" ]]; then
    output="$(sudo -n -u stockman -g systemd-journal "${command[@]}" 2>/dev/null)"
    status=$?
  else
    output="$(sudo -n "${command[@]}" 2>/dev/null)"
    status=$?
  fi
  if [[ -n "$output" ]]; then
    count="$(printf '%s\n' "$output" | awk 'END {print NR+0}')"
  else
    count=0
  fi
  printf '[JournalProbe] unit=%s identity=%s mode=%s exit=%s durationMs=%s count=%s\n' \
    "$unit" "$identity" "$mode" "$status" "$(( $(date +%s%3N) - started ))" "$count"
}

for unit in stockman.service stockman-cron.service; do
  for identity in stockman root; do
    for mode in unit field; do
      probe_journal "$identity" "$mode" "$unit"
    done
  done
done
