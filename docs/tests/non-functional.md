# Non-functional tests (step 2)

Performance, availability and security of the instrumented stack. Functional behaviour is covered by the Jest suite (`docs/tests/coverage.md`); this report measures *how well* the app behaves, not *what* it does.

- **Target**: local dockerized stack (`http://localhost:3000`).
- **Load source IP**: `203.0.113.50` (RFC 5737, legitimate) -- must raise no alert.
- **Date**: 2026-11-01.
- **Tool**: `autocannon` (via `npx`, no install).

## 1. Performance

Load test with `autocannon` (via `npx`, no install):

```bash
scripts/perf/load-test.sh
```

50 connections for 30 s on `/metrics` and on `/login`.

| Endpoint | Req/s (avg) | Latency p50 | Latency p95 | Latency p99 | Non-2xx/3xx |
|---|---|---|---|---|---|
| `/metrics` | 1 118 | 42 ms | 66 ms | 71 ms | 0 / 34k |
| `/login` | 3 760 | 13 ms | 17 ms | 18 ms | 0 / 113k |

Observations: 147k requests over the two runs, **no error** (autocannon reports no non-2xx). `/metrics` is ~3x slower than `/login`: it serialises the full registry (app counters + `collectDefaultMetrics`) on each scrape, while `/login` renders a near-static page. Both p95 stay well under 100 ms. One 998 ms outlier on `/metrics` (first request, cold path); the tail (p99 71 ms) is otherwise tight.

## 2. Availability

The service must stay responsive under load, including during an attack.

```bash
scripts/perf/probe.sh                 # terminal 1: status of /metrics, 1/s
scripts/perf/load-test.sh             # terminal 2: load
scripts/attacks/01-brute-force.sh     # terminal 2: attack in parallel
```

| Check | Expected | Observed |
|---|---|---|
| 5xx during legitimate load | none | ✅ 0 non-2xx on 147k requests (autocannon) |
| `/metrics` responsive under load | yes, < 1 s | ✅ p95 66 ms under 50 connections |
| App up during the brute force attack | yes | ✅ 21 consecutive 200 during `01-brute-force.sh`, 2-12 ms |
| Prometheus target `supportdesk` stays UP | yes | ✅ `/metrics` (what Prometheus scrapes) answered 200 throughout |

Observations: under a 50-connection legitimate load the app served 147k requests with no error and `/metrics` stayed responsive. During a brute force attack, the probe got 21 consecutive 200 on `/metrics` with latency 2-12 ms: detection runs in Wazuh, off the request path, so attack traffic does not degrade availability.

## 3. Security

### Detection coverage (from the runbooks)

| Attack | Rule(s) | Detected |
|---|---|---|
| Brute force | 100100, 100101 | ✅ |
| SQL injection | 100200, 100201 | ✅ |
| Path traversal | 100300 | ✅ |
| IDOR | 100400, 100401 | ✅ |
| SSRF | 100500 | ✅ |

False-positive baseline: `scripts/traffic/traffic.js` (292 legitimate requests) raised **0 alert** (CONTRACT §10).

### Security headers

```bash
curl -sI http://localhost:3000/login | grep -iE 'content-security-policy|x-frame-options|x-content-type|strict-transport|set-cookie'
```

| Header | Present | Note |
|---|---|---|
| Content-Security-Policy | ❌ absent | not hardened |
| X-Frame-Options | ❌ absent | not hardened |
| X-Content-Type-Options | ❌ absent | not hardened |
| Set-Cookie on `GET /login` | ❌ absent | expected: `saveUninitialized:false`, the cookie is set only at successful login |

The session cookie (set on `POST /login`) is `HttpOnly` by the express-session default, but not `Secure` (the stack runs on HTTP). Verify with:

```bash
curl -si -d 'email=admin@supportdesk.local&password=Admin_123' http://localhost:3000/login | grep -i set-cookie
```

SupportDesk is intentionally not hardened (it is the attack target). Missing headers are expected and documented, not a regression. Hardening is out of scope for this project (the subject asks for detection, not remediation).

## Verdict

- **Performance**: ample for the lab -- ~1 100 req/s on `/metrics` and ~3 800 req/s on `/login`, p95 under 70 ms, no error.
- **Availability**: held under a 50-connection load (0 non-2xx, `/metrics` responsive) and during a brute force attack (21 consecutive 200, 2-12 ms). Detection runs off the request path, so it does not degrade availability.
- **Security**: all 5 attack classes detected, 0 false positive on 292 legitimate requests. Missing hardening headers are intentional and documented; hardening is out of scope.
