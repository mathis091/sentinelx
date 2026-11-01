# Attack Plans (step 2)

Each plan is written and validated **before** the attack is launched, following the subject template. Scope is the local dockerized SupportDesk instance only; the goal is to verify and improve our Wazuh detection.

| # | Scenario | Endpoint(s) | Target rule(s) | Status | MITRE |
|---|---|---|---|---|---|
| 01 | [Login brute force](01-brute-force.md) | `POST /login` | 100100, 100101 | rules exist | T1110.001 |
| 02 | [SQL injection](02-sql-injection.md) | `GET /tickets`, `POST /tickets/search` | 100200, 100201 | rules exist | T1190 |
| 03 | [Path traversal](03-path-traversal.md) | `GET /kb/view` | 100300 | rule to create | T1190 + T1005 |
| 04 | [IDOR](04-idor.md) | `GET /tickets/:id`, `/export` | 100400, 100401 | rule to create | T1190 (CWE-639) |
| 05 | [SSRF](05-ssrf.md) | `POST /admin/fetch` | 100500 | rule to create | T1190 + T1046 |

Rule ID ranges follow CONTRACT §8.1; severity levels follow §8.2. Each executed attack is recorded in a reproducible runbook under `docs/runbooks/`.
