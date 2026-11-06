# Detection latency (dwell time) per scenario

Measures, for each attack, the delay between the **application event** and the
**Wazuh alert** -- i.e. how long the detection pipeline takes to turn a logged
request into an alert.

- **Target**: local dockerized stack.
- **Date**: 2026-11-03.
- **Script**: [`scripts/measure-dwell.sh`](../../scripts/measure-dwell.sh).

## Definition and method

Each alert carries both timestamps, so no cross-file correlation is needed:

- `data.timestamp` -- when the request happened (written by the app, CONTRACT §3.3);
- `.timestamp` (top-level) -- when Wazuh generated the alert.

**Dwell time = `.timestamp` - `data.timestamp`.** It is the latency of the pipeline:

```
app writes the log line  ->  logcollector reads app.log  ->  analysisd evaluates the rules  ->  alert written
|______________________________________ dwell time ______________________________________|
```

The app and Wazuh share the same host clock, so the delta is meaningful.

```bash
bash scripts/measure-dwell.sh
```

## Results

| Rule | Scenario | n | min (s) | avg (s) | max (s) |
|---|---|---|---|---|---|
| 100100 | Brute force (per failed login) | 14 | 0.609 | 0.655 | 0.701 |
| 100101 | Brute force escalation | 1 | -- | 0.644 | -- |
| 100200 | SQL injection (query) | 2 | 0.457 | 0.460 | 0.462 |
| 100201 | SQL injection (body) | 1 | -- | 0.449 | -- |
| 100300 | Path traversal | 4 | 0.395 | 0.412 | 0.431 |
| 100400 | IDOR | 4 | 0.318 | 0.343 | 0.367 |
| 100401 | IDOR enumeration | 1 | -- | 0.299 | -- |
| 100500 | SSRF | 3 | 0.203 | 0.217 | 0.230 |

**Every scenario is detected in under one second** (0.20 s to 0.70 s end to end).

## Interpretation

- **Near-real-time detection**: sub-second across all five vectors. For a
  file-based pipeline (app log -> shared volume -> logcollector -> analysisd) this
  is essentially as fast as it gets; the latency is dominated by the logcollector
  file-read interval, not by rule evaluation.
- **Why the values decrease from 100100 (0.66 s) to 100500 (0.22 s)**: this is
  **not** a difference in rule cost. Wazuh generated every alert of this campaign in
  a single batch read at the same instant (~16:03:13.877, see
  `incident-report.md`). The scripts ran back-to-back in execution order (brute
  force first, SSRF last), so events logged **earlier** waited longer for that one
  batch read. Dwell here is therefore `(fixed batch instant) - (event time)`, which
  mechanically shrinks for later events. It confirms the batch-read behaviour, and
  bounds the pipeline latency at **< 0.7 s**.
- **Frequency rules (100101, 100401)**: a single data point each (one escalation
  per burst), measured from the threshold-triggering event to the alert -- same
  sub-second range, no extra penalty for the correlation.

## Conclusion

Detection latency is **sub-second (< 0.7 s)** for every scenario on the local
stack. The spread between rules reflects the single batch read of the campaign, not
the rules themselves; the operational takeaway is that an alert lands well within a
second of the offending request, so the Grafana anomaly and the Wazuh detail are
available almost immediately for triage.
