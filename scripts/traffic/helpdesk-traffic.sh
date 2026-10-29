#!/usr/bin/env sh
set -eu

base_url="${BASE_URL:-http://127.0.0.1:3000}"
cookie_file="${COOKIE_FILE:-/tmp/sentinelx-helpdesk.cookies}"

curl -fsS -c "$cookie_file" -X POST "$base_url/login" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data 'email=jdupont%40supportdesk.local&password=User_123' \
  -o /dev/null
curl -fsS -b "$cookie_file" "$base_url/dashboard" -o /dev/null
curl -fsS -b "$cookie_file" "$base_url/tickets" -o /dev/null
curl -fsS -b "$cookie_file" "$base_url/tickets/1" -o /dev/null
curl -fsS -b "$cookie_file" "$base_url/kb" -o /dev/null
curl -fsS -b "$cookie_file" -X POST "$base_url/tickets/search" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'search=printer' -o /dev/null
curl -fsS -b "$cookie_file" -X POST "$base_url/profile" \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data 'display_name=Helpdesk+User&theme=light' -o /dev/null
curl -fsS -b "$cookie_file" "$base_url/logout" -o /dev/null
