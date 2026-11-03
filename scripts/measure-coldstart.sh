#!/usr/bin/env bash
# Cold-start time of the full stack: from `docker compose up` until every
# health-checked service reports "healthy" (step 3 bonus).
# Target: the local dockerized instance only.
#
# Usage:
#   scripts/measure-coldstart.sh            # time a start from the current state
#   scripts/measure-coldstart.sh --fresh    # down -v first = true cold start (wipes volumes)
#
# Needs the healthchecks defined in docker-compose.yml. Services without a
# healthcheck report an empty Health field and are ignored here.

set -euo pipefail

TIMEOUT=1200   # 20 min cap -- Wazuh can take several minutes

if [ "${1:-}" = "--fresh" ]; then
  echo "== down -v (wiping volumes for a true cold start) =="
  sudo docker compose down -v
fi

echo "== up -d --build =="
start=$(date +%s)
sudo docker compose up -d --build >/dev/null

echo "== waiting for every health-checked service to become healthy =="
while true; do
  now=$(date +%s); elapsed=$((now - start))

  # service:health for each container; keep only the ones not yet healthy
  pending=$(sudo docker compose ps --format '{{.Service}}:{{.Health}}' \
            | awk -F: '$2 != "" && $2 != "healthy" { printf "%s(%s) ", $1, $2 }')

  if [ -z "$pending" ]; then
    echo ""
    echo "All health-checked services are healthy after ${elapsed}s."
    break
  fi
  if [ "$elapsed" -ge "$TIMEOUT" ]; then
    echo ""
    echo "Timeout after ${elapsed}s. Still not healthy: ${pending}"
    exit 1
  fi
  printf '\r[%4ds] waiting: %s' "$elapsed" "$pending"
  sleep 5
done

echo "== final state =="
sudo docker compose ps --format 'table {{.Service}}\t{{.Status}}'
