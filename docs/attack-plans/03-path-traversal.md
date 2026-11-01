# Attack Plan -- Path traversal

> Educational use only. Target: the local dockerized SupportDesk instance, to test our own detection.

### Rules of engagement
- Attacks are limited to the local dockerized instance (`http://localhost:3000`).
- No third-party targets, no network scanning outside scope.
- Scenario-specific: read-only; only files already inside the container are read, nothing is written or deleted.

### Scope
- `GET /kb/view?doc=` (the `doc` parameter is joined to a path without sanitisation, CONTRACT §2).

### Attack vectors
- **Relative traversal**: `doc=../../package.json`, `doc=../../app.js` to read application files outside `public/kb`.
- **Deeper traversal**: `doc=../../../../etc/passwd` to leave the app directory.
- **Encoded variants**: `%2e%2e%2f`, to test whether the rule matches the decoded value (the logger stores `doc` as received, CONTRACT §3.3).

### Tools used
- `curl` (primary, reproducible in the runbook).
- Optionally `ffuf` with a traversal wordlist, local target only.

### Success criteria
The detection system must generate an alert with severity **>= 7** and rule ID **100300** (to be created, range 100300--100399) within **2 minutes** of launch, matching a `../` or encoded-traversal pattern in the `doc` field. A successful read returns **200 OK**, so a status-based rule would miss it: detection must rely on the `doc` field value, not the status code.

### Stop criteria
- Rule 100300 has fired, or
- a file outside `public/kb` has been read (exploit confirmed), or
- maximum duration (10 minutes) reached.

### MITRE ATT&CK mapping
Targeted technique: **T1190 -- Exploit Public-Facing Application** (primary), with **T1005 -- Data from Local System** as the follow-on once arbitrary files are read. MITRE has no dedicated path-traversal technique.
