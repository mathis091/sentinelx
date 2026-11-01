# Runbook 02 -- SQL injection

Plan: [docs/attack-plans/02-sql-injection.md](../attack-plans/02-sql-injection.md). Source IP: `198.51.100.22`.

## Commands

```bash
scripts/attacks/02-sql-injection.sh
sleep 15
sudo docker compose exec -T wazuh.manager grep '"198.51.100.22"' /var/ossec/logs/alerts/alerts.json \
  | jq -r '.rule.id' | sort | uniq -c
```

## Expected alerts

| Rule | Level | Why |
|---|---|---|
| 100200 | 7 | SQLi pattern in the query string (`status=... OR ...`, UNION) |
| 100201 | 7 | SQLi pattern in the request body (`search=... OR ...`) |

Corroborating: the boolean injection inflates `result_count` in the logs.

## Observations (2026-11-01)

Boolean query injection returned 200, the UNION returned 500 (column count mismatch), the body injection returned 200. All three were detected: the UNION's 500 does not prevent 100200 from firing, because the rule matches the payload in `query`, not the status.

## Alerts raised

```
      2 100200
      1 100201
```
