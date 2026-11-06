# Functional tests and coverage (CONTRACT §10)

- **Run**: `cd supportdesk && npm install && npm test` (coverage: `npm test -- --coverage`)
- **Stack**: Jest 30 + supertest 7, Node 22
- **Run history**: each `npm test` appends its date, result and failed tests to `docs/tests/test-runs.md` (generated locally, git-ignored)
- **Isolation**: in-memory SQLite (`DB_PATH=:memory:`, seeded at load) and a temporary `LOG_FILE` (`tests/setup.js`): the real database and `/var/log/supportdesk` are never touched. No outbound network (`/admin/fetch` targets a closed local port).

## Result (2026-11-04)

42 tests, 4 suites, all passing.

| Scope | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| `middleware/` | 96.6 % | 92.6 % | 95.8 % | **99.0 %** |
| `routes/` | 98.7 % | 81.0 % | 100 % | **98.6 %** |
| **Total** | 97.8 % | 88.2 % | 97.6 % | **98.8 %** |

Target ≥ 80 % lines on `routes/` and `middleware/`: **met**.

Uncovered lines: `admin.js` 27-28 (fetch success path, would need an outbound request), `logger.js` 61 (`route.path === '/'` inside a sub-router, no such route today).

## What is tested

| File | Covers |
|---|---|
| `tests/auth.test.js` | `POST /login` success / bad password / unknown user (302 in all cases, told apart by `event_type` and `failure_reason`), password masked in `body`, `/logout` identity kept, `auth_required`, `access_denied`, forged or tampered `connect.sid` rejected |
| `tests/tickets.test.js` | `GET /tickets` (filters, SQLi inflating `result_count`, invalid sort → `server_error`), `POST /tickets/search`, IDOR on `/tickets/:id` and `/export` (`ownership_mismatch`, WARN level, admin exempt), 404 keeps the business event, comments |
| `tests/kb-admin-profile.test.js` | `/kb`, `/kb/view` (404 → WARN, path traversal, missing `doc` → `server_error`), `/admin`, `POST /admin/fetch` (`target_url` / `target_host`), `/profile` |
| `tests/contract.test.js` | Every log line is JSON with the §3.3 mandatory and HTTP fields, `X-Request-Id`, `srcip` vs `socket_ip`, `unmatched` route, UA truncation, static files not logged; `/metrics` parsable (Prometheus text format), §4.2 metrics present, `/metrics` neither logged nor counted, counters incremented with bounded labels |

Vulnerabilities (SQLi, IDOR, path traversal, SSRF) are **asserted as present**: they are the step 2 targets. The tests check that they are visible in the logs, not that they are fixed.
