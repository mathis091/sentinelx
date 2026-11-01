# Runbook 05 -- SSRF

Plan: [docs/attack-plans/05-ssrf.md](../attack-plans/05-ssrf.md). Source IP: `198.51.100.25`. Attacker: `admin`.

## Commands

```bash
scripts/attacks/05-ssrf.sh
sleep 15
sudo docker compose exec -T wazuh.manager grep '"198.51.100.25"' /var/ossec/logs/alerts/alerts.json \
  | jq -r '.rule.id' | sort | uniq -c
```

## Expected alerts

| Rule | Level | Why |
|---|---|---|
| 100500 | 10 | `admin_fetch` to an internal/loopback `target_host` (`prometheus`, `wazuh.indexer`, `127.0.0.1`) |

Targets are internal stack services only, never an external host (see plan). The response status does not distinguish an SSRF from a legitimate fetch; detection is on `target_host`.

## Observations (2026-11-01)

The 3 fetches returned 200: the server reached the internal services (`prometheus:9090`, `wazuh.indexer:9200`, `127.0.0.1:3000/metrics`), none of which is reachable from outside the Docker network. All 3 raised 100500, matched on `target_host`.

## Alerts raised

```
      3 100500
```
