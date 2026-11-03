#!/usr/bin/env bash
# Dwell time / detection latency per scenario (step 3 bonus).
# For each alert raised by an attack IP, the delay between the application event
# (data.timestamp, written by the app) and the Wazuh alert (top-level timestamp,
# when the rule fired). That delay is the detection latency of the pipeline:
#   app writes log line -> logcollector reads the file -> analysisd evaluates -> alert.
# Target: the local dockerized instance only.
#
# Usage: scripts/measure-dwell.sh

set -euo pipefail

ALERTS=/var/ossec/logs/alerts/alerts.json

# (rule_id, app event time, wazuh alert time) for the 5 attack IPs
rows=$(sudo docker compose exec -T wazuh.manager sh -c \
  "grep -E '\"srcip\":\"198\.51\.100\.(21|22|23|24|25)\"' $ALERTS" \
  | jq -r 'select(.data.timestamp != null) | [.rule.id, .data.timestamp, .timestamp] | @tsv')

if [ -z "$rows" ]; then
  echo "No alerts carry data.timestamp. Check the decoded field name with:"
  echo "  sudo docker compose exec -T wazuh.manager sh -c \"tail -n1 $ALERTS\" | jq '{wazuh: .timestamp, app: .data.timestamp}'"
  exit 1
fi

# delta = wazuh_ts - app_ts (seconds, ms precision), then aggregate per rule
printf '%s\n' "$rows" | while IFS=$'\t' read -r rule appts wts; do
  a=$(date -d "$appts" +%s.%N)
  w=$(date -d "$wts" +%s.%N)
  printf '%s\t%s\n' "$rule" "$(awk "BEGIN{printf \"%.3f\", $w-$a}")"
done | awk -F'\t' '
  { c[$1]++; s[$1]+=$2; if (mn[$1]=="" || $2<mn[$1]) mn[$1]=$2; if ($2>mx[$1]) mx[$1]=$2 }
  END {
    printf "%-8s %4s %10s %10s %10s\n", "rule", "n", "min(s)", "avg(s)", "max(s)"
    for (r in c) printf "%-8s %4d %10.3f %10.3f %10.3f\n", r, c[r], mn[r], s[r]/c[r], mx[r]
  }' | sort
