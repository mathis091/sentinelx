# Incident analysis report -- SupportDesk

Blue-team reconstruction of a multi-vector attack campaign against SupportDesk,
rebuilt **from the Wazuh alerts** (`/var/ossec/logs/alerts/alerts.json`) produced
by our custom rules (`wazuh/rules/supportdesk_rules.xml`).

> Controlled red-team exercise, educational, local dockerized instance only. The
> "attacker" is our own attack scripts (`scripts/attacks/`); this report is the
> detection-side analysis of that activity, not a real breach.

- **Date of analysis**: 2026-11-03.
- **Incident window**: 2026-11-03 **16:03:13 UTC** -- a single automated campaign;
  the five vectors were launched back-to-back and Wazuh batch-processed the alerts
  within one second (16:03:13.877--878, see the note under the timeline).
- **Data source**: Wazuh alerts, rule group `supportdesk`.
- **Correlation keys**: `data.srcip` + `timestamp` (alert level); `request_id`
  links an alert back to the exact application log line (CONTRACT §3.3).

## 1. Executive summary

Over the incident window, SupportDesk was targeted by **five distinct attack
vectors** from the `198.51.100.0/24` range: a login brute force (with an IP-rotation
evasion variant), SQL injection, path traversal, IDOR, and SSRF. **All five vectors
were detected** by the custom Wazuh rules. Two correlation alerts (brute-force
escalation 100101, IDOR enumeration 100401) are known to fire intermittently under
burst traffic; the per-event primary rules fired in every case, so no vector went
undetected. No legitimate traffic raised an alert during the window (0 false
positives, see `alert-qualification.md`).

## 2. Scope and method

- **In scope**: alerts on the attack IP range `198.51.100.*`.
- **Method**: extract every `supportdesk` alert for the window, sort by timestamp,
  group by source IP and vector, map each to its rule and MITRE technique, then
  assess coverage and gaps.
- **Out of scope**: application-level remediation (the subject asks for detection,
  not hardening). Recommendations below are detection/response oriented.

### Extraction command

```bash
# Timestamped, sorted alert events for the 5 attack IPs
sudo docker compose exec -T wazuh.manager sh -c \
  'grep -E "\"srcip\":\"198\.51\.100\.(21|22|23|24|25)\"" /var/ossec/logs/alerts/alerts.json' \
  | jq -r '[.timestamp, .data.srcip, .rule.id, (.rule.level|tostring), .data.event_type, (.data.dstuser // "-"), (.data.doc // .data.target_host // .data.query // "-")] | @tsv' \
  | sort

# Brute-force evasion variant (one IP per attempt)
sudo docker compose exec -T wazuh.manager sh -c \
  'grep -E "\"srcip\":\"198\.51\.100\.1(0[1-9]|1[0-5])\"" /var/ossec/logs/alerts/alerts.json' \
  | jq -r '[.timestamp, .data.srcip, .rule.id] | @tsv' | sort | head
```

## 3. Timeline

Chronological by execution order (the scripts ran back-to-back; 30 alerts total).
Repetitive bursts are summarised (count) rather than listed line by line.

| Order | Source IP | Session | Vector | Rule(s) | Level | Observation |
|---|---|---|---|---|---|---|
| 1 | `198.51.100.21` | -- | Brute force | 100100 ×14, **100101** | 5 / 10 | 15 failed logins against `admin@supportdesk.local`; per-IP threshold reached -> escalation fired |
| 2 | `198.51.100.22` | `jdupont` | SQL injection | 100200 ×2, 100201 | 7 | `' OR '1'='1` -> 200 (`ticket_list`); `UNION SELECT 1..10--` -> 500 (`server_error`); body injection -> `ticket_search` |
| 3 | `198.51.100.23` | `jdupont` | Path traversal | 100300 ×4 | 7 | `../../package.json`, `../../app.js`, `../../../../etc/passwd`, encoded `%2e%2e/%2e%2e/package.json` in `doc` |
| 4 | `198.51.100.24` | `mmartin` | IDOR | 100400 ×4, **100401** | 7 / 10 | 4 exports of tickets owned by others; enumeration threshold reached -> escalation fired |
| 5 | `198.51.100.25` | `admin` | SSRF | 100500 ×3 | 10 | `admin_fetch` to `127.0.0.1`, `prometheus`, `wazuh.indexer` |

> **Why all timestamps collapse to 16:03:13.877--878**: this is the manager's
> *analysis* time, not the request time. The five scripts fired as a rapid
> automated sequence, so Wazuh read the whole batch in a single pass. That batch
> read is exactly the condition behind the intermittent 100101/100401 misses
> documented in `dry-run.md` -- here both correlation rules fired, so this capture
> is one of the ~4-in-5 runs where they succeed. The real per-request time is in
> the application log field `data.timestamp`; the IP-rotation brute-force evasion
> variant (`198.51.100.101..115`) is a separate documented run (runbook 01), not
> part of this capture.

## 4. Attack phases (MITRE ATT&CK)

The vectors map onto the following tactics/techniques (validated in the runbooks):

| Phase (tactic) | Vector | Technique | Evidence |
|---|---|---|---|
| Credential Access | Brute force | **T1110.001** Password Guessing | repeated `auth_failure` on one account |
| Initial Access | SQLi / path traversal / IDOR / SSRF | **T1190** Exploit Public-Facing App | payloads in `query`/`body`/`doc`, `ownership_mismatch`, internal `target_host` |
| Collection | Path traversal, IDOR | **T1005** Data from Local System (traversal) | `/etc/passwd` read; other users' tickets exported |
| Discovery | SSRF | **T1046** Network Service Discovery | server-side fetch to internal stack services |

IDOR has no dedicated MITRE technique (CWE-639 / OWASP Broken Access Control);
SSRF maps to T1190 + T1046 (T1552.005 would apply only to a cloud metadata
endpoint, out of scope here).

## 5. Indicators of Compromise (IOCs)

| Type | Indicator |
|---|---|
| Source IPs | `198.51.100.21`, `.22`, `.23`, `.24`, `.25` (one per vector) |
| Source IPs (evasion) | `198.51.100.101` -- `198.51.100.115` (IP rotation, brute force) |
| Targeted account | `admin@supportdesk.local` (brute force) |
| Abused sessions | `jdupont` (SQLi, path traversal), `mmartin` (IDOR), `admin` (SSRF) -- authenticated |
| Payload signatures | `' OR '1'='1`, `UNION SELECT`, `../../../../etc/passwd`, `%2e%2e`, `file://` |
| Internal fetch targets | `prometheus:9090`, `wazuh.indexer:9200`, `127.0.0.1:3000/metrics` |
| Targeted endpoints | `/login`, `/tickets`, `/tickets/search`, `/kb/view`, `/tickets/:id/export`, `/admin/fetch` |

> These IPs are RFC 5737 documentation addresses chosen by our scripts; in a real
> incident they would be the attacker's observed origins. GeoIP/reputation
> enrichment is not applicable to documentation ranges.

## 6. Impact

- **Confidentiality**: path traversal read a local file (`/etc/passwd`); IDOR
  exported tickets belonging to other users. Both confirmed (HTTP 200, see runbooks
  03 and 04).
- **Integrity**: no write/modification vector was exercised in this campaign.
- **Availability**: unaffected -- the app served traffic throughout the attacks
  (21 consecutive 200 on `/metrics` during the brute force, see
  `non-functional.md`); detection runs off the request path.

## 7. Detection assessment

| Vector | Primary rule | Fired | Correlation/escalation | Note |
|---|---|---|---|---|
| Brute force | 100100 ×14 | ✅ | 100101 ✅ (this run) | escalation intermittent (~1 burst in 5 missed over repeated runs) |
| Brute force (evasion) | 100100 | ✅ | -- | 100101 bypassed by design (per-IP threshold); separate run, runbook 01 |
| SQL injection | 100200 ×2 / 100201 | ✅ | -- | fires on the payload, independent of 200/500 |
| Path traversal | 100300 ×4 | ✅ | -- | matches `doc`, independent of 200/404 |
| IDOR | 100400 ×4 | ✅ | 100401 ✅ (this run) | enumeration escalation intermittent (same cause as 100101) |
| SSRF | 100500 ×3 | ✅ | -- | matches internal `target_host` |

- **Coverage**: 5/5 vectors detected; in this capture **both** correlation
  escalations (100101, 100401) also fired.
- **Known gap**: the two `frequency`/`same_field` correlation rules (100101, 100401)
  miss about one burst in five when requests are sent back-to-back -- Wazuh reads
  the batch in a single out-of-order pass (documented in `docs/tests/dry-run.md`,
  and visible here in the collapsed 16:03:13 batch timestamp). The per-event
  primaries always fire, so the attack is never fully missed; only the "escalation"
  alert is occasionally absent.
- **False positives**: 0 on the legitimate baseline (`alert-qualification.md`).

## 8. Conclusion and recommendations

The campaign was fully detected across all five vectors, with a measured 0%
false-positive rate. The investigation surfaces two detection-side improvements
(no application hardening, which is out of scope):

1. **Complement the per-IP brute-force rule with per-account correlation** on the
   `login` field, independent of `srcip` -- the evasion run (IP rotation) bypassed
   100101 entirely while hammering a single account. This is the input for the
   "fly under the radar + harden" bonus.
2. **Investigate the out-of-order batch processing** that makes 100101/100401 miss
   intermittently (analysisd queue / rule tuning), then re-measure the miss rate.

For a SOC, the pivot is: Grafana flags the aggregate anomaly (which `event_type`
spiked, and when), then Wazuh gives the per-event detail (source IP, account, rule)
for the same window -- and `request_id` links each alert to its exact application
log line for end-to-end tracing.
