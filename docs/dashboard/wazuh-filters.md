# Wazuh dashboard filters (step 3)

Reproducible filters for the demo: how to slice the SupportDesk alerts in the
Wazuh dashboard by **severity**, **timeline**, **event type**, and **source IP**.

- **Target**: local dockerized stack.
- **Dashboard**: <https://localhost:443> (login `INDEXER_USERNAME` / `INDEXER_PASSWORD` from `.env` -- the indexer admin, *not* the `kibanaserver` service account).
- **Where**: left menu -> *Threat Hunting* (or *Discover*), index pattern `wazuh-alerts-*`.

All filters below go in the DQL search bar (or *Add filter*). They are plain
queries, so nothing to import and nothing to break between runs.

## Base filter (always on)

Everything SupportDesk raises descends from rule 100000, in group `supportdesk`:

```
rule.groups: supportdesk
```

No need to exclude the level-0 base rule (100000): Wazuh does not alert on level-0
rules, so 100000 never reaches `alerts.json` nor the index. Only the
security-relevant rules (level 5/7/10) are ever there.

## Field reference

The native JSON decoder stores our custom log fields under `data.`; the `rule.*`
fields are top-level. Confirm the exact names in *Discover* (expand one alert,
or the left-hand field list) — if a field shows without the `data.` prefix on
your build, drop it from the query.

| Filter dimension | Field | Example values |
|---|---|---|
| Severity | `rule.level` | 5 (medium), 7 (high), 10 (critical) |
| Rule | `rule.id` | 100100, 100200, 100300, 100400, 100500 |
| Event type | `data.event_type` | `auth_failure`, `kb_view`, `ticket_view`, `ticket_export`, `admin_fetch` |
| Source IP | `data.srcip` | `198.51.100.24` |
| MITRE | `rule.mitre.id` | `T1110`, `T1190`, `T1046` |
| Attack class | `rule.groups` | `sql_injection`, `path_traversal`, `access_control`, `ssrf` |

Confirm field names from the manager:

```bash
sudo docker compose exec -T wazuh.manager sh -c \
  "tail -n1 /var/ossec/logs/alerts/alerts.json" | jq '.rule, .data'
```

## 1. By severity

```
rule.groups: supportdesk and rule.level >= 10     # critical: brute force / IDOR enum / SSRF
rule.groups: supportdesk and rule.level: 7        # high: SQLi, path traversal, single IDOR
rule.groups: supportdesk and rule.level: 5        # medium: single failed login
```

Severity map for our rules: **5** = 100100 · **7** = 100200/100201/100300/100400 · **10** = 100101/100401/100500.

## 2. By timeline

Use the time picker (top right). For the demo, replay then set the range to the
last few minutes:

```
Last 15 minutes          # or "Last 1 hour" to span the whole scenario
```

To watch alerts land live during an attack, set **Refresh every: 10s**. The
*Threat Hunting* histogram at the top already gives the per-time-bucket count;
click-drag on it to zoom a spike.

## 3. By event type

```
data.event_type: auth_failure      # login attempts
data.event_type: kb_view           # KB document reads (path traversal lives here)
data.event_type: ticket_export     # ticket exports (IDOR)
data.event_type: admin_fetch       # admin URL fetch (SSRF)
```

Or by attack class, independent of the underlying event:

```
rule.groups: sql_injection
rule.groups: access_control
rule.groups: ssrf
```

## 4. By source IP

Each attack script uses a dedicated RFC 5737 IP, so one IP = one scenario:

```
data.srcip: 198.51.100.21          # brute force
data.srcip: 198.51.100.22          # SQL injection
data.srcip: 198.51.100.23          # path traversal
data.srcip: 198.51.100.24          # IDOR
data.srcip: 198.51.100.25          # SSRF
data.srcip: 203.0.113.*            # legitimate traffic (should return 0 alert)
```

## Demo saved searches (combine the above)

Paste these one at a time to drive the walkthrough:

```
# All attacks, newest first (set sort on timestamp desc)
rule.groups: supportdesk

# One attack end to end (example: IDOR), base alerts + escalation
data.srcip: 198.51.100.24

# Only the escalation / correlation alerts (brute force + IDOR enumeration)
rule.id: 100101 or rule.id: 100401

# Prove no false positive on legitimate traffic
data.srcip: 203.0.113.* and rule.groups: supportdesk
```

The last query returning **no hit** is the on-screen proof of the 0% false-positive
rate from `docs/reports/alert-qualification.md`.
