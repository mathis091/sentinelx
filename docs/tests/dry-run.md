# Dry-run of the detection chain (step 2)

- **Date**: 2026-10-31
- **Target**: local dockerized stack only (`http://localhost:3000`), root `docker-compose.yml`
- **Versions**: Wazuh 4.14.9 single-node, SupportDesk V1 (`APP_VERSION=v1`)
- **Script**: [`scripts/dry-run.sh`](../../scripts/dry-run.sh). All requests carry `X-Forwarded-For: 198.51.100.1` (RFC 5737 documentation range), so the dry-run alerts are easy to isolate (CONTRACT §6).

## What the script sends

| # | Requests | Expected `event_type` | Expected rule |
|---|---|---|---|
| 1 | 1 × `POST /login`, bad password | `auth_failure` | 100100 (level 5) |
| 2 | 10 × `POST /login`, bad password, back to back | `auth_failure` | 100101 (level 10, 10 failures / 60 s / same `srcip`) |
| 3 | Valid login, then `GET /tickets?status=x' OR '1'='1` | `ticket_list` | 100200 (level 7) |
| 4 | `POST /tickets/search` with `search=x' OR '1'='1` | `ticket_search` | 100201 (level 7) |

## Results

### 1. Is a log emitted by the application received by Wazuh?

**Yes.** The application writes the lines to `/var/log/supportdesk/app.log`:

```bash
docker compose exec supportdesk tail -n 4 /var/log/supportdesk/app.log
```

```json
{"timestamp":"2026-10-31T20:34:25.272Z","level":"INFO","service":"supportdesk","event_type":"ticket_search","message":"Ticket search","request_id":"c840303b-9550-4f34-b4f5-17c2502c79eb","srcip":"198.51.100.1","socket_ip":"172.23.0.1","forwarded_for":"198.51.100.1","method":"POST","endpoint":"/tickets/search","route":"/tickets/search","status_code":200,"duration_ms":2.5,"user_agent":"curl/8.21.0","body":"search=x' OR '1'='1","user":"jdupont","user_id":2,"role":"user","result_count":0}
```

The Wazuh logcollector reads this file through the shared `supportdesk-logs` volume:

```bash
docker compose exec wazuh.manager grep "supportdesk/app.log" /var/ossec/logs/ossec.log | tail -n 2
```

```
2026/10/31 20:28:31 wazuh-logcollector: INFO: (1950): Analyzing file: '/var/log/supportdesk/app.log'.
```

### 2. Is the expected `event_type` visible in the received log fields?

**Yes.** The native `json` decoder exposes every field. In the alerts, `data.event_type` is `auth_failure`, `ticket_list` or `ticket_search` as expected, and `data.srcip` is `198.51.100.1`.

### 3. Does at least one custom rule trigger?

**Yes.** First run (2026-10-31 21:34), alerts for the dry-run IP:

```bash
docker compose exec -T wazuh.manager grep '198.51.100.1' /var/ossec/logs/alerts/alerts.json \
  | jq -c '{rule: .rule.id, level: .rule.level, event: .data.event_type, srcip: .data.srcip}'
```

| Rule | Level | Count | Status |
|---|---|---|---|
| 100100 failed login | 5 | 11 | ✅ |
| 100101 brute force | 10 | **0** | ❌ missed, see [Finding](#finding-brute-force-burst-intermittently-missed) |
| 100200 SQLi in query string | 7 | 1 | ✅ |
| 100201 SQLi in body | 7 | 1 | ✅ |

`wazuh-logtest` on the real `ticket_search` line confirms the match, with the MITRE mapping:

```
**Phase 3: Completed filtering (rules).
        id: '100201'
        level: '7'
        description: 'SupportDesk: SQL injection pattern in request body from 198.51.100.1'
        groups: '['supportdesk', 'attack', 'sql_injection']'
        mitre.id: '['T1190']'
        mitre.tactic: '['Initial Access']'
        mitre.technique: '['Exploit Public-Facing Application']'
```

Note: 100201 fires although `result_count` is 0. The rule detects the **attempt** (payload pattern), not its success.

### 4. Does an alert appear in the dashboard, with the right severity and source?

**Yes.** In **Threat Hunting**, with the filters `rule.groups: supportdesk` and `data.srcip: 198.51.100.1`, the alerts are listed with their level and the source IP in the description (`... from 198.51.100.1`).

Screenshot of the second run (2026-10-31 22:09), where all four rules fired: 10 × 100100 (level 5), 100101 (level 10), 100200 and 100201 (level 7).

![Wazuh dashboard: dry-run alerts](img/dry-run-dashboard.png)

### 5. Could another team member reproduce this result? How?

**Yes**, from a clean clone:

1. Follow the [README](../../README.md) *Installation* section and wait until the Wazuh dashboard answers.
2. Run `scripts/dry-run.sh`.
3. Run the `alerts.json` command of section 3 and the dashboard filter of section 4.
4. To replay a single line without the stack, paste it into `docker compose exec wazuh.manager /var/ossec/bin/wazuh-logtest`.

## Finding: brute force burst intermittently missed

**Observed**: in the first run, the 11 failed logins, sent back to back within a fraction of a second, produced 11 × 100100 and **no 100101**. The same script run again at 22:09 produced 10 × 100100 then 100101, as expected.

**Spaced test**: the same 11 failures spaced 0.5 s apart, from `198.51.100.2`, produced 10 × 100100 then **100101 on the 11th event**. The rule itself is correct; it also fired in `wazuh-logtest` on 2026-10-29.

**Measurement**: 11 back-to-back failures per IP, from 5 distinct IPs (`198.51.100.11` to `.15`) so that the counters do not mix, run twice:

```bash
for n in 1 2 3 4 5; do
  for i in $(seq 11); do
    curl -s -o /dev/null -H "X-Forwarded-For: 198.51.100.1$n" \
      -d 'email=admin@supportdesk.local&password=dry-run' http://localhost:3000/login
  done
done
sleep 15
for n in 1 2 3 4 5; do
  printf '198.51.100.1%s: ' "$n"
  docker compose exec -T wazuh.manager grep "\"198.51.100.1$n\"" /var/ossec/logs/alerts/alerts.json \
    | jq -r '.rule.id' | sort | uniq -c | tr '\n' ' '; echo
done
```

```
198.51.100.11:      20 100100       2 100101
198.51.100.12:      20 100100       2 100101
198.51.100.13:      21 100100       1 100101
198.51.100.14:      20 100100       2 100101
198.51.100.15:      21 100100       1 100101
```

**8 bursts detected out of 10**: about 1 burst in 5 escapes 100101. With the first dry-run, 2 misses out of 12 bursts in total; none out of 1 spaced test.

**Analysis (hypothesis, not verified)**: in a missed burst, all alerts carry the same manager timestamp, and in `alerts.json` events sent later (SQLi) appear between the failed logins. Wazuh reads the burst in one pass and does not always process it in order, which seems to break the `frequency` / `timeframe` correlation now and then. The misses are not due to the manager start: the measurement ran more than 30 minutes after it.

**Impact**: a fast brute force tool, which is the realistic case, can stay under the radar of 100101 in about 20 % of the attempts in this test. This detection gap is handed over to the brute force attack plan, which must find the cause and propose a fix (rule tuning or `analysisd` settings), then measure the miss rate again.

## Verdict

The dry-run is **successful**: logs reach Wazuh, fields are decoded, custom rules trigger, and alerts show the right severity and source. Rule 100101 **misses about 1 burst in 5**; this gap is measured above and carried into step 2.
