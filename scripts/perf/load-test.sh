#!/usr/bin/env bash
# Non-functional: performance + availability (CONTRACT §10).
# Load test with autocannon (via npx, no install) against the running stack.
# Target: the local dockerized instance only.
#
# Usage: scripts/perf/load-test.sh [base_url]

set -euo pipefail

BASE_URL="${1:-http://localhost:3000}"
IP="203.0.113.50"           # RFC 5737, legitimate load (must raise no alert)
DURATION=30
CONNECTIONS=50

run () {
  local label="$1" path="$2"
  echo "=== $label : $CONNECTIONS connections, ${DURATION}s on $path ==="
  npx -y autocannon -c "$CONNECTIONS" -d "$DURATION" \
    -H "X-Forwarded-For: $IP" "$BASE_URL$path"
  echo
}

echo "Load test against $BASE_URL"
# /metrics: must stay responsive under load (availability signal for Prometheus)
run "metrics endpoint" "/metrics"
# /login GET: public page, no auth, exercises the logger on every request
run "login page" "/login"

echo "Done. Check availability: no 5xx (non-2xx/3xx column), /metrics still scraped."
echo "Check false positives: no alert for $IP in alerts.json."
