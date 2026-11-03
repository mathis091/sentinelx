# Alert triage playbook

One triage sheet per custom Wazuh rule: what fires it, how to confirm a true
positive, how to rule out a false positive, and the response. For analysts working
an alert in the Wazuh dashboard.

- **Rules**: `wazuh/rules/supportdesk_rules.xml` (CONTRACT §8).
- **Severity scale**: CONTRACT §8.2 -- level 5 notable, 7 suspected attack, 10 attack in progress.

## How to use a sheet

1. **Open the alert** in Wazuh (*Threat Hunting*, filter `rule.groups: supportdesk`).
   The alert already carries `data.srcip`, `data.event_type`, `data.dstuser`, the
   matched field, and `data.request_id`.
2. **Pivot to the raw request** for full context (untruncated `body`/`query`,
   user-agent, neighbouring requests):
   ```bash
   docker compose exec supportdesk grep '"request_id":"<id>"' /var/log/supportdesk/app.log
   ```
3. **Scope the source**: list everything from that IP in the window:
   ```bash
   sudo docker compose exec -T wazuh.manager \
     grep '"srcip":"<ip>"' /var/ossec/logs/alerts/alerts.json | jq -r '.rule.id' | sort | uniq -c
   ```

> **Correlation-rule caveat**: the two escalation rules (100101, 100401) use Wazuh
> `frequency` and miss about one burst in five under back-to-back traffic
> (`docs/tests/dry-run.md`). **The absence of an escalation alert does NOT mean no
> attack** -- always check the count of the underlying primary rule.

---

## 100100 -- Failed login (level 5, T1110)

- **Triggers when**: an `auth_failure` event (a `POST /login` with bad credentials).
- **Confirm (TP)**: expected on *any* failed login -- this is a notable event, not
  by itself an attack. Look at `login`/`dstuser` and `srcip`, and the **volume**:
  one or two failures = almost certainly a user typo; a cluster from one IP or
  against one account = suspicious, check 100101.
- **False-positive check**: a legitimate user mistyping their password produces a
  genuine `auth_failure`. Not a rule error -- qualify by volume and source, not by
  the single event.
- **Response**: if isolated, no action. If clustered, treat as the input to the
  brute-force assessment below.

## 100101 -- Login brute force (level 10, T1110.001)

- **Triggers when**: >= 10 `auth_failure` in 60 s from the **same `srcip`**.
- **Confirm (TP)**: inspect the targeted account(s) and whether a successful login
  (`auth_success`) followed from the same IP -- a success after the burst suggests
  a **compromised account**, escalate immediately.
- **False-positive check**: a broken client or health check hammering `/login`
  could in theory trip it; rare at this rate. Check the user-agent and whether the
  credentials vary (brute force) or repeat (misconfigured client).
- **Response**: treat the source IP as hostile; confirm no successful login
  followed; if the attacker **rotated IPs** (many 100100 across different IPs, no
  100101), the per-IP threshold was evaded -- pivot to per-account analysis on the
  `login` field. See the "fly under the radar" bonus.

## 100200 / 100201 -- SQL injection (level 7, T1190)

- **Triggers when**: a SQLi pattern in the **query string** (100200) or **request
  body** (100201) -- `' OR '1'='1`, `UNION SELECT`, `; DROP`, trailing `--`.
- **Confirm (TP)**: read the matched `query`/`body` in the log. Corroborate with
  `result_count` (a boolean injection inflates it) and `status_code` (a `UNION`
  with the wrong column count returns 500 / `server_error`). The rule fires on the
  **attempt**, independent of success.
- **False-positive check**: could a legitimate search contain the pattern? The
  regex is specific (quote + `or`/`and` + `=`, `UNION SELECT`, etc.), so benign
  text rarely matches. Check whether the string is a real injection or a
  coincidental search term, and whether the source is an authenticated normal user.
- **Response**: determine whether data was returned (inflated `result_count`,
  dumped columns), check the same IP/user for other vectors, review the endpoint.

## 100300 -- Path traversal (level 7, T1190 + T1005)

- **Triggers when**: `kb_view` with `../`, `/etc/`, or an encoded traversal
  (`%2e%2e`, `%252e`) in the `doc` parameter.
- **Confirm (TP)**: read the `doc` value; a `status_code` 200 means the file was
  **actually read** (confirmed exploit, e.g. `/etc/passwd`, `app.js`). A 404 (e.g.
  re-encoded payload) still indicates an attempt.
- **False-positive check**: legitimate KB docs are plain `*.html` names with no
  `../`; a benign request will not match. Inspect the `doc` value to be sure.
- **Response**: identify which file was read on a 200, check the same source for
  other vectors, review KB access.

## 100400 -- IDOR (level 7, T1190 / CWE-639)

- **Triggers when**: `ticket_view` or `ticket_export` with `ownership_mismatch:true`
  -- a **non-admin** accessing a ticket owned by someone else.
- **Confirm (TP)**: the alert names `dstuser`, the `resource_id`, and the
  `resource_owner_id`. Admins are exempt (the app only sets `ownership_mismatch`
  for non-admins), so a mismatch is a genuine broken-access-control event.
- **False-positive check**: this app has no legitimate "shared ticket" feature, so
  a mismatch is not expected for benign use. The traffic generator restricts
  individual ticket views to admins precisely to avoid a self-inflicted match.
- **Response**: scope how many tickets the user touched (enumeration -> 100401),
  which ones, and whether data was exported; investigate / disable the account.

## 100401 -- IDOR enumeration (level 10, T1190)

- **Triggers when**: >= 5 `ownership_mismatch` in 60 s from the **same `user_id`**.
- **Confirm (TP)**: a single account walking through ticket IDs -> systematic data
  access, not an accidental click.
- **False-positive check**: see the correlation-rule caveat -- absence does not
  rule out enumeration; check the 100400 count for the account.
- **Response**: treat as active data collection; scope the full set of tickets
  accessed, disable the account, preserve the logs.

## 100500 -- SSRF (level 10, T1190 + T1046)

- **Triggers when**: `admin_fetch` whose resolved `target_host` is internal /
  loopback / private, or a stack service (`prometheus`, `wazuh.indexer`, `127.0.0.1`...).
- **Confirm (TP)**: read `target_host` / `target_url`. A 200 means the server
  **reached** the internal service (confirmed SSRF). Multiple distinct internal
  hosts from one source = internal **port/service scanning** (T1046).
- **False-positive check**: an admin fetching an **external** URL raises nothing
  (the rule only matches internal targets), so an internal target is not a benign
  action in this app.
- **Response**: identify which internal services were reached and whether responses
  were returned, map the hosts probed, review the admin session that issued them.

---

## Quick reference

| Rule | Level | Vector | Key field to read | Escalation |
|---|---|---|---|---|
| 100100 | 5 | Failed login | `login`, `srcip`, volume | -> 100101 |
| 100101 | 10 | Brute force | `srcip`, target account | (intermittent) |
| 100200 | 7 | SQLi (query) | `query`, `result_count`, `status_code` | -- |
| 100201 | 7 | SQLi (body) | `body` | -- |
| 100300 | 7 | Path traversal | `doc`, `status_code` | -- |
| 100400 | 7 | IDOR | `dstuser`, `resource_id`, `resource_owner_id` | -> 100401 |
| 100401 | 10 | IDOR enumeration | `user_id`, 100400 count | (intermittent) |
| 100500 | 10 | SSRF | `target_host`, `status_code` | -- |
