# SentinelX

SentinelX instruments **SupportDesk**, an internal ticketing application that is **intentionally vulnerable** (SQL injection, IDOR, path traversal, SSRF), and monitors it:

- **Detection**: structured JSON logs analysed by **Wazuh** with custom rules.
- **Observability**: a Prometheus `/metrics` endpoint scraped by **Prometheus** and displayed in **Grafana**.

The technical reference (log schema, metrics, ports, rule IDs, conventions) is [`CONTRACT.md`](CONTRACT.md). This README only covers installation and usage.

> ⚠️ For lab use only. Never expose SupportDesk or this stack on a public network.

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

| Service | URL | Role |
|---|---|---|
| `supportdesk` | http://localhost:3000 | Application (logs + `/metrics`) |
| `prometheus` | http://localhost:9090 | Metrics collection |
| `grafana` | http://localhost:3001 | Dashboards |
| `wazuh.dashboard` | https://localhost | Wazuh alerts |
| `wazuh.manager` / `wazuh.indexer` | ports 1514, 1515, 55000 / 9200 | Log analysis / alert storage |

All services share the `sentinelx-net` network and reach each other by service name (CONTRACT §5).

## Requirements

- Docker Engine and Docker Compose v2, latest stable versions.
- **At least 8 GB of RAM** for Docker. The Wazuh indexer alone uses about 4 GB.
- On Linux, raise `vm.max_map_count` or the Wazuh indexer may fail to start:
  ```bash
  sudo sysctl -w vm.max_map_count=262144
  # persistent across reboots:
  echo "vm.max_map_count=262144" | sudo tee /etc/sysctl.d/99-wazuh-max-map-count.conf
  sudo sysctl --system
  ```
  On Windows, run these commands inside WSL 2 and check the memory allowed in `.wslconfig`.
- Node.js 22, only to run the tests outside Docker.

## Installation

```bash
# 1. Environment variables (.env is not versioned)
cp .env.example .env
#    then set SESSION_SECRET and GF_SECURITY_ADMIN_PASSWORD

# 2. Wazuh TLS certificates (once, written to wazuh/config/wazuh_indexer_ssl_certs/)
docker compose -f wazuh/generate-indexer-certs.yml run --rm generator

# 3. Start the full stack
docker compose up -d --build
```

The Wazuh defaults in `.env.example` match `wazuh/config/wazuh_indexer/internal_users.yml` and `wazuh/config/wazuh_dashboard/wazuh.yml`. Changing them means updating those files too.

The first start takes **5 to 15 minutes** for Wazuh. Follow it with `docker compose logs -f wazuh.dashboard`.

## Usage

### SupportDesk (http://localhost:3000)

Seeded accounts (`supportdesk/database/seed.js`):

| Email | Password | Role |
|---|---|---|
| `admin@supportdesk.local` | `Admin_123` | admin |
| `helpdesk@supportdesk.local` | `Help_123` | admin |
| `jdupont@supportdesk.local` | `User_123` | user |
| `mmartin@supportdesk.local` | `User_123` | user |

Every request writes one JSON line (CONTRACT §3) to stdout and to `/var/log/supportdesk/app.log`:

```bash
docker compose logs -f supportdesk
```

### Prometheus (http://localhost:9090)

- **Status → Targets**: the `supportdesk` target must be **UP**.
- Raw metrics: http://localhost:3000/metrics (CONTRACT §4).

### Grafana (http://localhost:3001)

Log in with `GF_SECURITY_ADMIN_USER` / `GF_SECURITY_ADMIN_PASSWORD` from `.env`. Both the Prometheus datasource and the **Dashboards → SentinelX → SupportDesk** dashboard are provisioned from `grafana/`; there is nothing to configure by hand. The dashboard shows request rate, latency distribution, 5xx ratio, login attempts and security events.

### Wazuh (https://localhost)

The certificate is self-signed, so accept the browser warning. Log in with `INDEXER_USERNAME` / `INDEXER_PASSWORD` from `.env`.

Our alerts come from `wazuh/rules/supportdesk_rules.xml` (IDs 100000-100999, CONTRACT §8). To list them, open **Threat Hunting** and filter on `rule.groups: supportdesk`.

| Rule | Level | Detects |
|---|---|---|
| 100100 | 5 | Failed login |
| 100101 | 10 | Brute force: 10 failures in 60 s from the same IP |
| 100200 / 100201 | 7 | SQL injection pattern in the query string / request body |
| 100300 | 7 | Path traversal in the `doc` parameter |
| 100400 | 7 | IDOR: access to a ticket owned by another user |
| 100401 | 10 | IDOR enumeration: 5 ownership mismatches in 60 s from the same user |
| 100500 | 10 | SSRF: admin fetch to an internal/loopback host |

## Smoke test

These commands trigger alerts and fill the dashboards. `X-Forwarded-For` simulates a client IP (CONTRACT §6); the `192.0.2.x` range used here is a dedicated smoke-test range, kept distinct from the legitimate traffic (`203.0.113.x`) and the catalogued attacks (`198.51.100.x`).

```bash
# Brute force → rules 100100 + 100101, "Auth failures" panel in Grafana
for i in $(seq 12); do
  curl -s -o /dev/null -H 'X-Forwarded-For: 192.0.2.10' \
    -d 'email=admin@supportdesk.local&password=wrong' http://localhost:3000/login
done

# SQL injection in the query string → rule 100200
curl -s -o /dev/null -H 'X-Forwarded-For: 192.0.2.20' \
  "http://localhost:3000/tickets?status=x'%20OR%20'1'='1"
```

After about 30 seconds, the alerts appear in Wazuh and the counters move in Grafana.

## Tests

Functional and contract tests use Jest and supertest (CONTRACT §10). They run on an in-memory database and never touch the stack:

```bash
cd supportdesk
npm install
npm test -- --coverage
```

The coverage report is in [`docs/tests/coverage.md`](docs/tests/coverage.md).

## Repository layout

```
.
├── CONTRACT.md                    # Technical contract (logs, metrics, infra, rules)
├── docker-compose.yml             # Full stack
├── .env.example
├── supportdesk/                   # Instrumented application
│   ├── middleware/                # logger.js (JSON logs), metrics.js (/metrics)
│   ├── routes/
│   ├── tests/                     # Jest + supertest
│   └── docker-compose.yml         # Runs the app alone, without monitoring
├── prometheus/prometheus.yml
├── grafana/
│   ├── provisioning/              # Datasource and dashboard provider
│   └── dashboards/supportdesk.json
├── wazuh/
│   ├── rules/supportdesk_rules.xml
│   ├── config/                    # Single-node configs (from wazuh/wazuh-docker v4.14.9)
│   └── generate-indexer-certs.yml
└── docs/tests/                    # Test and coverage reports
```

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Prometheus target `supportdesk` is **DOWN** | The app is not running in this stack, for example because it was started from `supportdesk/docker-compose.yml`. Stop that one and run `docker compose up -d --build` at the root. |
| `/metrics` answers 404 | The container runs an old image. Rebuild with `docker compose up -d --build`. |
| Wazuh dashboard not answering | Normal for several minutes on first start. If it persists, check RAM and `vm.max_map_count`. |
| `permission denied` on `docker.sock` | Run the commands with `sudo`, or add your user to the `docker` group. |
| Grafana dashboard empty | Generate traffic on the app and check that the time range is relative (e.g. *Last 1 hour*). |

## Stop and clean up

```bash
docker compose down        # stop, keep data (logs, alerts, Grafana state)
docker compose down -v     # stop and DELETE all volumes
```
