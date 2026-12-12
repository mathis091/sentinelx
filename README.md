# SentinelX

**A Docker lab that adds detection and monitoring to a deliberately vulnerable helpdesk app, with Wazuh for alerts and Prometheus + Grafana for metrics.**

![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?logo=sqlite&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Wazuh](https://img.shields.io/badge/Wazuh-4.14.9-3595F9)
![Prometheus](https://img.shields.io/badge/Prometheus-3.15.1-E6522C?logo=prometheus&logoColor=white)
![Grafana](https://img.shields.io/badge/Grafana-13.3.0-F46800?logo=grafana&logoColor=white)
![Jest](https://img.shields.io/badge/tests-Jest%20%2B%20supertest-C21325?logo=jest&logoColor=white)

> [!WARNING]
> SupportDesk is **vulnerable on purpose**. Use it only in a local lab and never expose this stack on a public network.

---

## Table of contents

- [Overview](#overview)
- [Features](#features)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Usage](#usage)
- [Tests and measurements](#tests-and-measurements)
- [Screenshots](#screenshots)
- [Troubleshooting](#troubleshooting)
- [Team](#team)
- [Context](#context)

---

## Overview

SentinelX wraps **SupportDesk**, an internal ticketing application written in Node.js/Express that contains known vulnerabilities (SQL injection, IDOR, path traversal, SSRF, stored XSS). The project does two things:

- **Detection**: every HTTP request produces one flat JSON log line. Wazuh reads these lines from a shared volume and applies custom rules (`wazuh/rules/supportdesk_rules.xml`) to raise alerts.
- **Observability**: the app exposes a Prometheus `/metrics` endpoint. Prometheus scrapes it and a provisioned Grafana dashboard displays the data.

Everything the two parts share (log schema, metric names, ports, environment variables, rule ID ranges) is defined in [`CONTRACT.md`](CONTRACT.md), the project's technical contract (in French, validated v1.1).

## Features

- **Instrumented application**: structured JSON logs (one line per request, with `request_id`, `srcip`, `route`, `status_code`, `duration_ms`, decoded `query`/`body`, masked passwords) written to stdout and to `/var/log/supportdesk/app.log`.
- **Prometheus metrics** via `@prometheus-io/client`. `/metrics` itself is neither logged nor counted.
- **Custom Wazuh rules** (IDs 100000-100999) covering five attack scenarios:

  | Rule | Level | Detects |
  |---|---|---|
  | 100100 | 5 | Failed login |
  | 100101 | 10 | Brute force: 10 failures in 60 s from the same IP |
  | 100200 / 100201 | 7 | SQL injection pattern in the query string / request body |
  | 100300 | 7 | Path traversal in the `doc` parameter |
  | 100400 | 7 | IDOR: access to a ticket owned by another user |
  | 100401 | 10 | IDOR enumeration: 5 ownership mismatches in 60 s from the same user |
  | 100500 | 10 | SSRF: admin fetch to an internal or loopback host |

- **Provisioned Grafana dashboard** (*SentinelX → SupportDesk*): app version, uptime, request totals, auth failures, security events, 5xx ratio, request rate by route and status class, latency p50/p95/p99, memory and CPU.
- **Healthchecks on every service**, with `depends_on: service_healthy` gating Grafana (waits for Prometheus) and the Wazuh dashboard (waits for indexer and manager).
- **Attack tooling and documentation**: attack plans, scripted attacks and runbooks for the five scenarios, a realistic legitimate-traffic generator, a triage playbook and an incident report.
- **Tests**: a Jest + supertest suite (auth, forged/tampered session cookies, IDOR, SQLi, log and metrics contract), plus non-functional scripts for load, availability and recovery.

## Architecture

```
                  ┌─────────────── logs ───────────────┐
                  │                                     ▼
  browser /   ┌──────────────┐  app.log (volume)  ┌───────────────┐    ┌───────────────┐    ┌─────────────────┐
  attacker ──▶│ supportdesk  │───────────────────▶│ wazuh.manager │───▶│ wazuh.indexer │───▶│ wazuh.dashboard │
              │  :3000       │                    │ custom rules  │    │ (OpenSearch)  │    │ https://        │
              └──────────────┘                    └───────────────┘    └───────────────┘    └─────────────────┘
                     │ GET /metrics (every 15 s)
                     ▼
              ┌──────────────┐                    ┌───────────────┐
              │ prometheus   │◀───── PromQL ──────│ grafana       │
              │  :9090       │                    │  :3001        │
              └──────────────┘                    └───────────────┘
```

All services run from a single root `docker-compose.yml`, share the `sentinelx-net` network and reach each other by service name.

| Service | Image | Host port(s) | Role | Healthcheck |
|---|---|---|---|---|
| `supportdesk` | built from `./supportdesk` (`node:22-alpine`) | 3000 | Vulnerable app, JSON logs, `/metrics` | `GET /metrics` |
| `prometheus` | `prom/prometheus:v3.15.1` | 9090 | Metrics collection | `GET /-/healthy` |
| `grafana` | `grafana/grafana:13.3.0` | 3001 | Dashboards | `GET /api/health` |
| `wazuh.manager` | `wazuh/wazuh-manager:4.14.9` | 1514, 1515, 514/udp, 55000 | Log analysis, custom rules | `wazuh-analysisd` running |
| `wazuh.indexer` | `wazuh/wazuh-indexer:4.14.9` | 9200 | Alert storage (OpenSearch) | cluster health green/yellow |
| `wazuh.dashboard` | `wazuh/wazuh-dashboard:4.14.9` | 443 | Alert UI | `GET /` → 200/302 |

The `supportdesk-logs` volume is written by the app and mounted **read-only** in `wazuh.manager`.

## Tech stack

| Area | Technologies |
|---|---|
| Application | Node.js 22, Express 4, express-session, EJS, SQLite (better-sqlite3), Bootstrap 5 |
| Detection | Wazuh 4.14.9 (manager, indexer, dashboard), native JSON decoder, custom XML rules |
| Observability | `@prometheus-io/client`, Prometheus 3.15.1, Grafana 13.3.0 |
| Infrastructure | Docker, Docker Compose v2 |
| Testing | Jest 30, supertest 7, Bash scripts (curl), autocannon (via `npx`) |

## Project structure

```
.
├── CONTRACT.md                    # Technical contract (logs, metrics, infra, rules)
├── docker-compose.yml             # Full stack (app + monitoring + Wazuh)
├── .env.example                   # Environment template (copy to .env)
├── supportdesk/                   # Instrumented application
│   ├── app.js
│   ├── database/                  # SQLite schema and seed data
│   ├── middleware/                # auth.js, logger.js (JSON logs), metrics.js (/metrics)
│   ├── routes/                    # auth, tickets, kb, profile, admin
│   ├── views/                     # EJS templates
│   └── tests/                     # Jest + supertest
├── prometheus/prometheus.yml
├── grafana/
│   ├── provisioning/              # Datasource and dashboard provider
│   └── dashboards/supportdesk.json
├── wazuh/
│   ├── rules/supportdesk_rules.xml
│   ├── config/                    # Single-node configs (from wazuh/wazuh-docker v4.14.9)
│   └── generate-indexer-certs.yml
├── scripts/
│   ├── attacks/                   # 01-brute-force … 05-ssrf
│   ├── traffic/traffic.js         # Legitimate traffic generator
│   ├── perf/                      # load-test, probe, recovery-test
│   └── dry-run.sh, measure-*.sh   # Detection chain checks and measurements
└── docs/
    ├── attack-plans/  runbooks/  playbooks/  dashboard/
    ├── reports/                   # Alert qualification, dwell time, cold start, incident
    └── tests/                     # Coverage, dry run, non-functional reports
```

## Getting started

### Prerequisites

- Docker Engine and Docker Compose v2.
- **At least 8 GB of RAM** available to Docker (the Wazuh indexer alone uses about 4 GB).
- On Linux, raise `vm.max_map_count` or the Wazuh indexer may fail to start:
  ```bash
  sudo sysctl -w vm.max_map_count=262144
  # persistent across reboots:
  echo "vm.max_map_count=262144" | sudo tee /etc/sysctl.d/99-wazuh-max-map-count.conf
  sudo sysctl --system
  ```
  On Windows, run these commands inside WSL 2 and check the memory allowed in `.wslconfig`.
- Node.js 22, only to run the tests or the traffic generator outside Docker.

### Installation

```bash
git clone https://github.com/mathis091/sentinelx.git
cd sentinelx

# 1. Environment variables (.env is not versioned)
cp .env.example .env
#    then set at least SESSION_SECRET and GF_SECURITY_ADMIN_PASSWORD

# 2. Wazuh TLS certificates (once, written to wazuh/config/wazuh_indexer_ssl_certs/)
docker compose -f wazuh/generate-indexer-certs.yml run --rm generator

# 3. Start the full stack
docker compose up -d --build
```

The Wazuh credentials in `.env.example` match `wazuh/config/wazuh_indexer/internal_users.yml` and `wazuh/config/wazuh_dashboard/wazuh.yml`. If you change them, update those files too.

The compose file warns that Wazuh can take a few minutes on first start (image pulls are several GB). Once images are cached, the measured cold start to an all-healthy stack is about 17 s ([`docs/reports/cold-start.md`](docs/reports/cold-start.md)). Check progress with:

```bash
docker compose ps
docker compose logs -f wazuh.dashboard
```

### Stop and clean up

```bash
docker compose down        # stop, keep data (logs, alerts, Grafana state)
docker compose down -v     # stop and DELETE all volumes
```

## Usage

| Interface | URL | Login |
|---|---|---|
| SupportDesk | http://localhost:3000 | seeded accounts in `supportdesk/database/seed.js` |
| Prometheus | http://localhost:9090 | none |
| Grafana | http://localhost:3001 | `GF_SECURITY_ADMIN_USER` / `GF_SECURITY_ADMIN_PASSWORD` from `.env` |
| Wazuh dashboard | https://localhost | `INDEXER_USERNAME` / `INDEXER_PASSWORD` from `.env` (self-signed certificate) |

- **App logs**: `docker compose logs -f supportdesk`
- **Prometheus**: *Status → Targets*, the `supportdesk` target must be **UP**. Raw metrics: http://localhost:3000/metrics
- **Grafana**: datasource and dashboard are provisioned. Open *Dashboards → SentinelX → SupportDesk*.
- **Wazuh**: open *Threat Hunting* and filter on `rule.groups: supportdesk`. Suggested demo filters are in [`docs/dashboard/wazuh-filters.md`](docs/dashboard/wazuh-filters.md).

### Smoke test

`X-Forwarded-For` simulates a client IP. The `192.0.2.x` range is reserved for smoke tests, separate from legitimate traffic (`203.0.113.x`) and catalogued attacks (`198.51.100.x`).

```bash
# Brute force → rules 100100 + 100101
for i in $(seq 12); do
  curl -s -o /dev/null -H 'X-Forwarded-For: 192.0.2.10' \
    -d 'email=admin@supportdesk.local&password=wrong' http://localhost:3000/login
done

# SQL injection in the query string → rule 100200
curl -s -o /dev/null -H 'X-Forwarded-For: 192.0.2.20' \
  "http://localhost:3000/tickets?status=x'%20OR%20'1'='1"
```

After about 30 seconds the alerts appear in Wazuh and the counters move in Grafana.

### Attack scenarios and traffic

```bash
# The five catalogued attacks (local stack only)
scripts/attacks/01-brute-force.sh
scripts/attacks/02-sql-injection.sh
scripts/attacks/03-path-traversal.sh
scripts/attacks/04-idor.sh
scripts/attacks/05-ssrf.sh

# Legitimate traffic (default: 5 users, 5 req/s, 60 s)
node scripts/traffic/traffic.js

# Full false-positive measurement (traffic + attacks, alerts grouped by source IP)
scripts/measure-fp.sh
```

Each attack has a plan in [`docs/attack-plans/`](docs/attack-plans/) and a reproducible runbook in [`docs/runbooks/`](docs/runbooks/).

## Tests and measurements

### Functional tests

The Jest + supertest suite runs on an in-memory SQLite database and never touches the running stack:

```bash
cd supportdesk
npm install
npm test -- --coverage
```

It covers login success/failure, password masking, forged or tampered `connect.sid` cookies, access control, the SQLi/IDOR/path traversal/SSRF code paths, and the log and metrics contract. Each run is appended to a local, git-ignored `docs/tests/test-runs.md`.

### Results documented in the repository

| Report | Result |
|---|---|
| [Coverage](docs/tests/coverage.md) | 42 tests in 4 suites passing (2026-11-04), 98.8 % line coverage on `routes/` + `middleware/` |
| [Alert qualification](docs/reports/alert-qualification.md) | All 5 attack classes detected (45 alerts), **0 false positives** on 289 legitimate events |
| [Dwell time](docs/reports/dwell-time.md) | Every scenario detected in under one second (0.20 s to 0.70 s) |
| [Cold start](docs/reports/cold-start.md) | About 17 s to an all-healthy stack with cached images |
| [Non-functional](docs/tests/non-functional.md) | Load tests with autocannon on `/metrics` and `/login`, availability and recovery |

Other non-functional scripts: `scripts/perf/load-test.sh`, `scripts/perf/probe.sh`, `scripts/perf/recovery-test.sh`, `scripts/measure-dwell.sh`, `scripts/measure-coldstart.sh`, `scripts/dry-run.sh`.

A known limitation is documented in the alert qualification report: the frequency-based escalation rules (100101, 100401) can occasionally miss when events arrive in a tight burst. The individual alerts (100100, 100400) still fire.

## Screenshots

Wazuh dashboard during the detection-chain dry run: brute force, SQL injection (query and body) and failed-login alerts from the attack IP.

![Wazuh dashboard showing SupportDesk alerts during the dry run](docs/tests/img/dry-run-dashboard.png)

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Prometheus target `supportdesk` is **DOWN** | The app container is not running. Check `docker compose ps supportdesk`, then `docker compose up -d --build`. |
| `/metrics` returns 404 | The container runs an old image. Rebuild with `docker compose up -d --build`. |
| Wazuh dashboard not answering | It can take several minutes on first start. If it persists, check RAM and `vm.max_map_count`. |
| `permission denied` on `docker.sock` | Run the commands with `sudo`, or add your user to the `docker` group. |
| Grafana dashboard empty | Generate traffic on the app and use a relative time range (for example *Last 1 hour*). |

## Team

- **Mathis Monnin** ([@mathis091](https://github.com/mathis091))
- **sasha.villemiane**

## Context

SentinelX is a school project from **Epitech Montpellier** (Bachelor, promo 2028), built as a third-year security module. SupportDesk is intentionally insecure and is used only as a target for detection and monitoring exercises in a local lab.
