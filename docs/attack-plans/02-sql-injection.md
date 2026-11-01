# Attack Plan -- SQL injection

> Educational use only. Target: the local dockerized SupportDesk instance, to test our own detection.

### Rules of engagement
- Attacks are limited to the local dockerized instance (`http://localhost:3000`).
- No third-party targets, no network scanning outside scope.
- Scenario-specific: the seeded SQLite database may be read or corrupted; it is rebuilt by the seed on restart, so no lasting impact.

### Scope
- `GET /tickets` query parameters `status`, `priority`, `sort`, `dir`, `view` (concatenated into SQL, CONTRACT §2).
- `POST /tickets/search` body parameter `search`.

### Attack vectors
- **Boolean-based**: `status=x' OR '1'='1` inflates `result_count`.
- **UNION-based**: `search=x' UNION SELECT ... --` to extract other columns.
- **Comment / stacked**: trailing `--` and `; DROP ...` patterns.
- **Order-by injection**: `sort=` is not quotable; an invalid column ends as `server_error` (500), a secondary signal.

### Tools used
- `curl` (primary, reproducible in the runbook).
- `sqlmap` against the local target to confirm exploitability and column count.

### Success criteria
The detection system must generate an alert with severity **>= 7** and rule ID **100200** (query string) or **100201** (request body) within **2 minutes** of launch. Corroborating signals: an inflated `result_count` in the logs, and `sqlmap`'s user-agent (candidate for a future reconnaissance rule, range 100700).

### Stop criteria
- Rules 100200 and 100201 have both fired, or
- `sqlmap` has confirmed the injection point, or
- maximum duration (10 minutes) reached.

### MITRE ATT&CK mapping
Targeted technique: **T1190 -- Exploit Public-Facing Application** (confirmed in the rules' `wazuh-logtest` output).
