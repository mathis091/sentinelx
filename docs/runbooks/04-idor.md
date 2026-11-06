# Runbook 04 -- IDOR

Plan: [docs/attack-plans/04-idor.md](../attack-plans/04-idor.md). Source IP: `198.51.100.24`. Attacker: `mmartin` (user, id 3).

## Commands

```bash
scripts/attacks/04-idor.sh
sleep 15
sudo docker compose exec -T wazuh.manager grep '"198.51.100.24"' /var/ossec/logs/alerts/alerts.json \
  | jq -r '.rule.id' | sort | uniq -c
```

## Expected alerts

| Rule | Level | Why |
|---|---|---|
| 100400 | 7 | Each export of a ticket not owned by `mmartin` (`ownership_mismatch:true`) |
| 100401 | 10 | 5 mismatches / 60 s from the same `user_id` (enumeration) |

Every export returns 200 OK; detection is on `ownership_mismatch`, not the status (see plan). A ticket owned by `mmartin`, if any in 1..8, raises nothing.

## Observations (2026-11-01)

All 8 exports returned 200 (no access control). 5 of tickets 1..8 are not owned by `mmartin` and produced a mismatch; the 5th triggered the enumeration rule. As with brute force, the triggering event is logged as the composite 100401, not as 100400, hence 4 + 1 for 5 mismatches. The 3 tickets `mmartin` owns raised nothing, as expected.

## Alerts raised

```
      4 100400
      1 100401
```
