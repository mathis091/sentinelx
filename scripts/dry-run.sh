#!/usr/bin/env bash
# Dry-run of the detection chain (subject, step 2): one event of each kind
# covered by the current rules, sent from a recognisable client IP.
# Target: the local dockerized instance only.
#
# Usage: scripts/dry-run.sh [base_url]   (default http://localhost:3000)

set -euo pipefail

BASE_URL="${1:-http://localhost:3000}"
# RFC 5737 documentation range: easy to spot in the alerts, never a real host
DRY_IP="198.51.100.1"
COOKIES="$(mktemp)"
trap 'rm -f "$COOKIES"' EXIT

send () {
  local label="$1"; shift
  local status
  status=$(curl -s -o /dev/null -w '%{http_code}' -H "X-Forwarded-For: $DRY_IP" "$@")
  printf '  %-40s HTTP %s\n' "$label" "$status"
}

echo "Dry-run against $BASE_URL (srcip $DRY_IP)"

echo "1. Single failed login -> rule 100100"
send "POST /login (bad password)" -d 'email=admin@supportdesk.local&password=dry-run' "$BASE_URL/login"

echo "2. Brute force, 10 more failures in a few seconds -> rule 100101"
for i in $(seq 10); do
  send "POST /login (bad password #$i)" -d 'email=admin@supportdesk.local&password=dry-run' "$BASE_URL/login"
done

echo "3. SQL injection in the query string -> rule 100200"
send "POST /login (valid, for the session)" -c "$COOKIES" \
  -d 'email=jdupont@supportdesk.local&password=User_123' "$BASE_URL/login"
send "GET /tickets?status=x' OR '1'='1" -b "$COOKIES" \
  "$BASE_URL/tickets?status=x'%20OR%20'1'='1"

echo "4. SQL injection in the request body -> rule 100201"
send "POST /tickets/search (' OR '1'='1)" -b "$COOKIES" \
  --data-urlencode "search=x' OR '1'='1" "$BASE_URL/tickets/search"

echo "Done. Expected alerts: 100100 (x11), 100101, 100200, 100201 for srcip $DRY_IP"
