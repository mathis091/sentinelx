#!/usr/bin/env bash
# Availability probe: hit /metrics once per second, print status and time.
# Run it in one terminal while a load test or an attack runs in another.
# Ctrl-C to stop. Target: the local dockerized instance only.
#
# Usage: scripts/perf/probe.sh [base_url]

set -euo pipefail

BASE_URL="${1:-http://localhost:3000}"

echo "Probing $BASE_URL/metrics (Ctrl-C to stop)"
while true; do
  curl -s -o /dev/null -w '%{http_code} %{time_total}s\n' "$BASE_URL/metrics"
  sleep 1
done
