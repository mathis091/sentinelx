# Runbooks (step 2)

One runbook per attack scenario: the exact commands, the observations, and the alerts raised. Each run is reproducible from a clean stack (see the [README](../../README.md)).

| # | Runbook | Script | Rules |
|---|---|---|---|
| 01 | [Brute force](01-brute-force.md) | `scripts/attacks/01-brute-force.sh` | 100100, 100101 |
| 02 | [SQL injection](02-sql-injection.md) | `scripts/attacks/02-sql-injection.sh` | 100200, 100201 |
| 03 | [Path traversal](03-path-traversal.md) | `scripts/attacks/03-path-traversal.sh` | 100300 |
| 04 | [IDOR](04-idor.md) | `scripts/attacks/04-idor.sh` | 100400, 100401 |
| 05 | [SSRF](05-ssrf.md) | `scripts/attacks/05-ssrf.sh` | 100500 |

## Checking alerts

Each attack uses a dedicated source IP (`198.51.100.2x`). To read the alerts it raised:

```bash
sudo docker compose exec -T wazuh.manager grep '"198.51.100.2X"' /var/ossec/logs/alerts/alerts.json \
  | jq -c '{rule: .rule.id, level: .rule.level, event: .data.event_type, srcip: .data.srcip}' \
  | sort | uniq -c
```

In the dashboard: **Threat Hunting**, filter `rule.groups: supportdesk` and `data.srcip: 198.51.100.2X`.
