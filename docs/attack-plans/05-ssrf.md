# Attack Plan -- SSRF

> Educational use only. Target: the local dockerized SupportDesk instance, to test our own detection.

### Rules of engagement
- Attacks are limited to the local dockerized instance (`http://localhost:3000`).
- No third-party targets, no network scanning outside scope.
- Scenario-specific: the `fetch` target is **always** an internal stack service or a loopback address, **never** an external host. An admin session is required (`admin` from the seed).

### Scope
- `POST /admin/fetch` (the server fetches the submitted URL server-side, CONTRACT §2; `target_url` / `target_host` are logged).

### Attack vectors
- **Reach internal services**: `url=http://prometheus:9090`, `http://wazuh.indexer:9200` — services unreachable from outside the Docker network.
- **Loopback / self**: `http://127.0.0.1:3000/metrics`, `http://localhost:3000`.
- **Scheme abuse**: `file:///etc/passwd` to test whether non-HTTP schemes are attempted.

### Tools used
- `curl` with a saved admin session cookie (primary, reproducible in the runbook).

### Success criteria
The detection system must generate an alert with severity **>= 10** and rule ID **100500** (to be created, range 100500--100599) within **2 minutes** of launch, matching a `target_host` in an internal/loopback set (`prometheus`, `wazuh.indexer`, `127.0.0.1`, `localhost`, private ranges). `target_host` is the detection signal; the response status does not distinguish an SSRF from a legitimate fetch.

### Stop criteria
- Rule 100500 has fired, or
- an internal service has been reached through the fetch (exploit confirmed), or
- maximum duration (10 minutes) reached.

### MITRE ATT&CK mapping
Targeted technique: **T1190 -- Exploit Public-Facing Application** (primary), with **T1046 -- Network Service Scanning** as the follow-on when internal hosts are probed. MITRE has no dedicated SSRF technique; **T1552.005** would apply only against a cloud metadata endpoint, which is out of scope here.
