#!/usr/bin/env bash
# Step 3: false-positive measurement (CONTRACT §10, subject step 3).
# Replays the frozen legitimate traffic and the 5 attacks, then counts the
# alerts each raised, grouped by source IP:
#   - 203.0.113.x (traffic)  -> any alert is a FALSE POSITIVE
#   - 198.51.100.x (attacks) -> expected TRUE POSITIVES
# Target: the local dockerized instance only.
#
# Usage: scripts/measure-fp.sh [base_url]

set -euo pipefail

BASE_URL="${1:-http://localhost:3000}"
HERE="$(cd "$(dirname "$0")" && pwd)"

echo "== 1. Legitimate traffic (frozen baseline) =="
node "$HERE/traffic/traffic.js" --base="$BASE_URL"

echo "== 2. Attacks (5 scenarios) =="
for s in "$HERE"/attacks/0*.sh; do
  echo "-- $(basename "$s")"
  bash "$s" "$BASE_URL" >/dev/null
done

echo "== 3. Letting Wazuh process the batch =="
sleep 20

echo "== 4. Alerts by source IP (rule.id counts) =="
dump () {
  sudo docker compose exec -T wazuh.manager sh -c \
    "grep '\"srcip\":\"$1' /var/ossec/logs/alerts/alerts.json" 2>/dev/null \
    | jq -r '.rule.id' | sort | uniq -c || true
}
echo "-- Legitimate traffic (203.0.113.*) -> expected: NONE"
dump "203.0.113."
echo "-- Attacks (198.51.100.*) -> expected: true positives"
dump "198.51.100."
