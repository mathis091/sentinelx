# Stack cold-start time

Time from `docker compose up` until every health-checked service reports
**healthy** -- i.e. how long before the full SentinelX stack is ready to use.

- **Target**: local dockerized stack.
- **Date**: 2026-11-03.
- **Script**: [`scripts/measure-coldstart.sh`](../../scripts/measure-coldstart.sh).

## Healthchecks

Each service declares a `healthcheck` in `docker-compose.yml`, so "ready" is an
observable state, not a guess:

| Service | Probe | start_period |
|---|---|---|
| `supportdesk` | `wget http://localhost:3000/metrics` | 20 s |
| `prometheus` | `wget http://localhost:9090/-/healthy` | 15 s |
| `grafana` | `wget http://localhost:3000/api/health` | 20 s |
| `wazuh.manager` | `wazuh-control status` → `analysisd is running` | 180 s |
| `wazuh.indexer` | `GET /_cluster/health` → green/yellow | 120 s |
| `wazuh.dashboard` | `GET /` → HTTP 200/302 | 180 s |

Two `depends_on: condition: service_healthy` edges gate startup ordering:
`grafana` waits for `prometheus`; `wazuh.dashboard` waits for both
`wazuh.indexer` and `wazuh.manager`. The manager itself starts independently
(its filebeat retries on its own), to keep the dependency graph shallow.

> `start_period` is a grace window: failing probes during it do **not** count as
> unhealthy or toward the retry budget. The Wazuh values are deliberately
> generous -- the indexer (OpenSearch/JVM) and the dashboard take minutes on a
> cold volume.

## Method

```bash
# time a start from the current state
bash scripts/measure-coldstart.sh

# or a true cold start (wipes volumes first)
bash scripts/measure-coldstart.sh --fresh
```

The script records `up -d --build`, then polls `docker compose ps` every 5 s and
stops when no health-checked service is left in a non-`healthy` state, printing
the elapsed seconds.

## Results

Measured with `scripts/measure-coldstart.sh --fresh` (empty volumes, images
already built/pulled):

| Scenario | Time to all-healthy |
|---|---|
| Fresh (`--fresh`, empty volumes, cached images) | **17 s** |

Per-service, at the moment the stack reported all-healthy:

| Service | Healthy after |
|---|---|
| `prometheus` | ~6 s |
| `wazuh.indexer` | ~11 s |
| `supportdesk` | ~16 s |
| `wazuh.manager` | ~16 s |
| `grafana` | ~16 s (waits for prometheus) |
| `wazuh.dashboard` | ~17 s (waits for indexer + manager) |

Last to go healthy: `grafana` and `wazuh.dashboard` -- the two services gated by
a `depends_on: service_healthy`, as expected.

## Interpretation

- **~17 s to a fully-healthy stack** on this host. This measures **container
  init**, not image download: the images were already built/pulled, so a
  first-ever run adds the pull time of the Wazuh images (several GB).
- **"Ready" = the service answers**, per its healthcheck. The dashboard reaches
  HTTP-ready (302 on `/`) in a few seconds; its Wazuh plugin may keep warming up
  internally afterwards, but the HTTP server -- the thing other components and the
  analyst hit -- is up.
- **Why it's much faster than the "few minutes" warning** in the compose header:
  that warning is conservative and assumes image pulls + a slower host. With
  cached images and a warm OS page cache, the single-node indexer bootstraps in
  ~10 s and everything else follows. The dependency graph (`grafana` after
  `prometheus`, `dashboard` after `indexer`+`manager`) is what orders the tail.
- **The healthchecks turned a guess into a signal**: before this, "is it up yet?"
  was eyeballing logs; now `docker compose ps` gives a definitive healthy/not
  state, and `depends_on: service_healthy` guarantees a dependent never starts
  against a half-ready dependency.
