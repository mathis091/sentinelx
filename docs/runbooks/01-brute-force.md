# Runbook 01 -- Login brute force

Plan: [docs/attack-plans/01-brute-force.md](../attack-plans/01-brute-force.md). Source IP: `198.51.100.21` (nominal), `198.51.100.101..115` (evasion).

## Commands

```bash
scripts/attacks/01-brute-force.sh
sleep 15
sudo docker compose exec -T wazuh.manager grep '"198.51.100.21"' /var/ossec/logs/alerts/alerts.json \
  | jq -r '.rule.id' | sort | uniq -c
```

## Expected alerts

| Rule | Level | Why |
|---|---|---|
| 100100 | 5 | Each of the 15 failed logins |
| 100101 | 10 | Threshold of 10 failures / 60 s from `198.51.100.21` reached |

Evasion run (`198.51.100.101..115`): 100100 only, **no 100101**, because each failure carries a different `srcip` (expected gap, see plan).

## Observations (2026-11-01)

15 failed logins from `198.51.100.21`. The burst was detected on the first try here. Note on counting: the 10th failure, which reaches the threshold, is logged as the composite 100101, not as 100100, hence 14 + 1 for 15 events. The evasion run (one IP per attempt) raised 100100 only, confirming the per-IP threshold is bypassable by `X-Forwarded-For` rotation.

## Alerts raised

```
     14 100100
      1 100101
```
