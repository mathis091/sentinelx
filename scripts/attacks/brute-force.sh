#!/usr/bin/env sh
set -eu

for attempt in 1 2 3 4 5; do
  curl -sS -o /dev/null -w "%{http_code}\n" -X POST "${BASE_URL:-http://127.0.0.1:3000}/login" \
    -H 'X-Forwarded-For: 203.0.113.42' \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    --data "email=admin%40supportdesk.local&password=wrong-${attempt}"
done
