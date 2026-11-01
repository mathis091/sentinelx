# Realistic traffic generator

Reference traffic for measuring the false-positive rate (CONTRACT §10, closes the open point in §12). Every request is legitimate: **a healthy run raises no Wazuh alert** on the traffic IP range. Any alert is a false positive to investigate in step 3.

## Tool and parameters (frozen)

| Parameter | Value | Flag |
|---|---|---|
| Tool | Node 22, native `fetch`, no dependency | — |
| Users | 5 concurrent sessions (seeded accounts) | `--users` |
| Rate | 5 requests/second total | `--rate` |
| Duration | 60 seconds | `--duration` |
| Target | `http://localhost:3000` | `--base` |
| Client IPs | `203.0.113.10..14` (RFC 5737, distinct from the attack range `198.51.100.x`) | — |

Default run ≈ 300 requests. These values are the shared reference for step 3; change them only by updating this table.

## Run

```bash
node scripts/traffic/traffic.js
# or a longer baseline:
node scripts/traffic/traffic.js --duration=300 --users=8 --rate=10
```

## Check for false positives

After a run, no supportdesk alert should exist for the traffic range:

```bash
sudo docker compose exec -T wazuh.manager \
  grep -E '"203\.0\.113\.1[0-4]"' /var/ossec/logs/alerts/alerts.json \
  | jq -r '.rule.id' | sort | uniq -c
```

Expected output: empty. If a rule appears, record it and tune the rule (step 3).

> With more than 5 users, client IPs go past `.14`; widen the grep to `"203\.0\.113\.` so the extra clients are checked too.

## Action mix

Weighted random browsing: ticket list and filtered list, search, dashboard, KB read, KB index, add a comment, update the profile. Opening an individual ticket (`GET /tickets/:id`) is **admin-only** in the mix: a non-owner would set `ownership_mismatch` and trip rule 100400, which would be a self-inflicted false positive.
