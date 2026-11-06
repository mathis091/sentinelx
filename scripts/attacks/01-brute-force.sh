#!/usr/bin/env bash
# Attack 01: login brute force (plan docs/attack-plans/01-brute-force.md).
# Target: the local dockerized instance only. Educational use.
#
# Usage: scripts/attacks/01-brute-force.sh [base_url]

set -euo pipefail

BASE_URL="${1:-http://localhost:3000}"
IP="198.51.100.21"                      # RFC 5737, identifies this attack
TARGET="admin@supportdesk.local"

fail () {
  curl -s -o /dev/null -w '%{http_code}\n' -H "X-Forwarded-For: $1" \
    -d "email=$TARGET&password=wrong-$RANDOM" "$BASE_URL/login" >/dev/null
}

echo "Attack 01 - brute force on $TARGET (srcip $IP)"

echo "1. 15 failed logins from a single IP -> rules 100100 (x15) + 100101"
for i in $(seq 15); do fail "$IP"; done

echo "2. Evasion: 15 failures, one X-Forwarded-For per attempt -> 100100 only, no 100101"
for i in $(seq 15); do fail "198.51.100.$((100 + i))"; done

echo "Done. Expected: 100101 (level 10) for $IP; the evasion run stays at 100100."
