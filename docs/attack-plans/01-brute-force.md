# Attack Plan -- Login brute force

> Educational use only. Target: the local dockerized SupportDesk instance, to test our own detection.

### Rules of engagement
- Attacks are limited to the local dockerized instance (`http://localhost:3000`).
- No third-party targets, no network scanning outside scope.
- Scenario-specific: only the seeded accounts are targeted; no account lockout is configured, so no real user is affected.

### Scope
- `POST /login` (the only authentication endpoint).

### Attack vectors
- **Password guessing**: many failed logins against one known account (`admin@supportdesk.local`) from a single source IP.
- **Burst vs. paced**: a back-to-back burst and a paced run (~2/s), to reproduce the dry-run finding where a burst is missed about 1 time in 5 (`docs/tests/dry-run.md`).
- **Evasion (bonus "under the radar")**: rotate `X-Forwarded-For` across the attempts so each failure carries a different `srcip`, defeating the per-IP threshold of rule 100101 (CONTRACT §6).

### Tools used
- `curl` in a shell loop (primary, reproducible in the runbook).
- Optionally `hydra` / `patator` for a realistic rate, local target only.

### Success criteria
The detection system must generate an alert with severity **>= 10** and rule ID **100101** within **2 minutes** of launch. Each failed attempt must also raise rule **100100** (level 5). The evasion run is expected **not** to raise 100101 under the current rule: that gap is the input for a hardening rule (per-account correlation on `login`, independent of IP).

### Stop criteria
- Rule 100101 has fired (nominal case), or
- 500 attempts reached, or
- any out-of-scope impact is observed.

### MITRE ATT&CK mapping
Targeted technique: **T1110.001 -- Brute Force: Password Guessing** (confirmed in the rule's `wazuh-logtest` output).
