#!/usr/bin/env bash
# Recovery test (step 2, non-functional): stop / restart / recreate the app
# container and check what survives: availability, Prometheus target,
# session, SQLite data.
# Target: the local dockerized instance only.
#
# Usage: scripts/perf/recovery-test.sh

set -euo pipefail

APP=http://localhost:3000
PROM=http://localhost:9090
TMP=$(mktemp -d)
JAR=$TMP/cookies
MARKER="recovery-marker-$(date +%s)"

login() { curl -s -o /dev/null -c "$JAR" -d 'email=jdupont@supportdesk.local&password=User_123' "$APP/login"; }
# HTTP code of /tickets with the saved cookie (200 = session valid, 302 = redirected to /login)
session_status() { curl -s -o /dev/null -b "$JAR" -w '%{http_code}' "$APP/tickets"; }
marker_present() { curl -s -b "$JAR" "$APP/tickets/1" | grep -q "$MARKER" && echo yes || echo no; }
app_status() { curl -s -o /dev/null -m 2 -w '%{http_code}' "$APP/metrics" || true; }
target_health() {
  curl -s "$PROM/api/v1/targets" \
    | jq -r '.data.activeTargets[] | select(.labels.job=="supportdesk") | .health'
}
# wait until the Prometheus target reports $1 (up/down); scrape interval is 15 s
wait_target() {
  local t=0
  until [ "$(target_health)" = "$1" ]; do
    sleep 1; t=$((t + 1))
    [ "$t" -ge 60 ] && { echo "  target still not $1 after 60s"; return; }
  done
  echo "  Prometheus target: $1 after ${t}s"
}
wait_healthy() {
  local t=0
  until [ "$(sudo docker compose ps --format '{{.Health}}' supportdesk)" = "healthy" ]; do
    sleep 1; t=$((t + 1))
  done
  echo "  supportdesk healthy after ${t}s"
}

echo "== 0. Baseline =="
login
curl -s -o /dev/null -b "$JAR" --data-urlencode "content=$MARKER" "$APP/tickets/1/comment"
echo "  app /metrics: $(app_status)   session: $(session_status)   marker in DB: $(marker_present)   target: $(target_health)"

echo "== 1. Stop the app (simulated crash) =="
sudo docker compose stop supportdesk >/dev/null
echo "  app /metrics: $(app_status) (000 = unreachable)"
wait_target down

echo "== 2. Restart the same container (docker compose start) =="
sudo docker compose start supportdesk >/dev/null
wait_healthy
wait_target up
echo "  old session cookie -> /tickets: $(session_status) (302 = session lost, in-memory store)"
login
echo "  after re-login: session $(session_status), marker in DB: $(marker_present) (container filesystem kept)"

echo "== 3. Recreate the container (docker compose up --force-recreate) =="
sudo docker compose up -d --force-recreate supportdesk >/dev/null
wait_healthy
wait_target up
echo "  old session cookie -> /tickets: $(session_status) (302 = session lost)"
login
echo "  after re-login: session $(session_status), marker in DB: $(marker_present) (no = SQLite recreated from seed)"
