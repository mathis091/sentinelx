# Attack Plan -- IDOR (broken access control)

> Educational use only. Target: the local dockerized SupportDesk instance, to test our own detection.

### Rules of engagement
- Attacks are limited to the local dockerized instance (`http://localhost:3000`).
- No third-party targets, no network scanning outside scope.
- Scenario-specific: an authenticated non-admin session is used (`jdupont` / `mmartin` from the seed); only seeded tickets are accessed.

### Scope
- `GET /tickets/:id` (view another user's ticket).
- `GET /tickets/:id/export` (export another user's ticket, CONTRACT §3.3 `ownership_mismatch`).

### Attack vectors
- **Horizontal access**: logged in as `mmartin`, request and export tickets owned by other users (e.g. ticket 1, owned by `jdupont`).
- **Enumeration**: iterate over ticket IDs 1..N and export each, collecting tickets that do not belong to the attacker.

### Tools used
- `curl` with a saved session cookie, in a shell loop over the IDs (primary, reproducible in the runbook).

### Success criteria
The detection system must generate an alert within **2 minutes** of launch, from a rule to be created (range 100400--100499):
- **100400**, severity **>= 7**, on a single `ownership_mismatch: true` event;
- **100401**, severity **>= 10**, on repeated enumeration (threshold, e.g. 5 mismatches / 60 s from the same `user_id`).

Every access returns **200 OK**, so detection must rely on the `ownership_mismatch` / `resource_owner_id` fields, not the status code.

### Stop criteria
- The IDOR rule has fired (single and enumeration), or
- all seeded tickets have been enumerated, or
- maximum duration (10 minutes) reached.

### MITRE ATT&CK mapping
Targeted technique: **T1190 -- Exploit Public-Facing Application**. IDOR has no dedicated MITRE technique; it is **CWE-639** and **OWASP Broken Access Control (IDOR/BOLA)**. Follow-on data access could additionally map to collection techniques.
