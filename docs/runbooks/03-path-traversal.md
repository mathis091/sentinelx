# Runbook 03 -- Path traversal

Plan: [docs/attack-plans/03-path-traversal.md](../attack-plans/03-path-traversal.md). Source IP: `198.51.100.23`.

## Commands

```bash
scripts/attacks/03-path-traversal.sh
sleep 15
sudo docker compose exec -T wazuh.manager grep '"198.51.100.23"' /var/ossec/logs/alerts/alerts.json \
  | jq -r '.rule.id' | sort | uniq -c
```

## Expected alerts

| Rule | Level | Why |
|---|---|---|
| 100300 | 7 | `../`, `/etc/` or encoded traversal in the `doc` field |

The successful reads return 200 OK; detection is on the `doc` value, not the status (see plan).

## Observations (2026-11-01)

`../../package.json`, `../../app.js` and `../../../../etc/passwd` returned 200: the files were actually read (confirmed exploit). The encoded payload `%2e%2e/...` returned 404 (re-encoded by curl, the server did not resolve it to a real path) but still raised 100300, since the rule matches the `doc` field. 4 payloads, 4 alerts.

## Alerts raised

```
      4 100300
```
