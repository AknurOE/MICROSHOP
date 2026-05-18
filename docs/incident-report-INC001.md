# Incident Report & Postmortem
## INC-001 — Order Service Database Misconfiguration

| Field | Value |
|---|---|
| **Incident ID** | INC-001 |
| **Date** | 2025-04-14 |
| **Severity** | P1 — Critical |
| **Status** | Resolved |
| **Duration** | 23 minutes (14:07 → 14:30 UTC) |
| **Affected Service** | order-service |
| **Author** | On-call SRE |

---

## 1. Executive Summary

The `order-service` became completely unavailable for 23 minutes due to an incorrect database host configuration (`DB_HOST=wrong-postgres-host`). All requests to create or retrieve orders returned HTTP 500 errors. The issue was detected automatically by Prometheus alerting (alert: `OrderServiceDown`) within 90 seconds of deployment. The root cause was a misconfigured environment variable introduced during a manual container restart. The service was restored by correcting the environment variable and redeploying the container.

---

## 2. Timeline

| Time (UTC) | Event |
|---|---|
| **14:05** | Engineer manually restarts `order-service` container to apply unrelated config change |
| **14:07** | `order-service` starts but fails all DB queries — `DB_HOST` set to `wrong-postgres-host` |
| **14:08** | Prometheus alert `OrderServiceDown` fires (severity: critical) |
| **14:08** | Alert `OrderServiceDBErrors` fires — `order_db_errors_total` rate > 0 |
| **14:09** | On-call engineer receives alert notification |
| **14:12** | Engineer begins investigation — checks container logs |
| **14:14** | Root cause identified: wrong `DB_HOST` value in container environment |
| **14:17** | Fix applied: container restarted with correct `DB_HOST=postgres` |
| **14:18** | `order-service` health check returns `{"status":"ok","db":"connected"}` |
| **14:20** | Prometheus confirms service is back up (`up{job="order-service"} == 1`) |
| **14:30** | Incident declared resolved, monitoring continues |

---

## 3. Root Cause Analysis

### What happened

During a routine container restart, the engineer passed environment variables via CLI (`docker run -e`) instead of using `docker-compose.yml`. A typo in the `DB_HOST` value (`wrong-postgres-host` instead of `postgres`) caused the service to fail all PostgreSQL connection attempts.

### Why it wasn't caught before deployment

- No automated pre-deployment validation of environment variable values
- The `docker run` command bypassed the canonical `docker-compose.yml` source of truth
- No change review process for manual container operations

### Why it took 14 minutes to resolve

- Logs showed a generic connection error (`ENOTFOUND wrong-postgres-host`) — engineer initially suspected network partition, not misconfiguration
- No runbook existed for "service up, DB connection failing" scenario

### Why it was caught at all

- Prometheus `OrderServiceDown` alert fired within 90 seconds ✅
- `order_db_errors_total` counter provided clear signal ✅
- `/health` endpoint returned `{"db":"disconnected"}` making diagnosis straightforward ✅

---

## 4. Impact Assessment

| Metric | Value |
|---|---|
| Duration | 23 minutes |
| Users affected | All users attempting to place or view orders |
| Orders lost | ~0 (client-side retry on 500 error) |
| Monthly uptime impact | ~0.053% downtime (99.947% actual vs 99% SLO) |
| SLO breach | No — remained within 99% monthly budget |
| Error rate during incident | 100% of `/orders` requests returned HTTP 500 |
| Other services affected | None — auth, product, user, payment, notification unaffected |

---

## 5. Incident Response Steps

### Detection
```
Alert: OrderServiceDown
Severity: critical
Expr: up{job="order-service"} == 0
Fired at: 14:08 UTC
```

### Investigation
```bash
# Step 1 — check running containers
docker ps | grep order

# Step 2 — inspect container logs
docker logs order-service --tail=50
# Output: Error: getaddrinfo ENOTFOUND wrong-postgres-host

# Step 3 — inspect environment variables
docker inspect order-service | grep -A 20 '"Env"'
# Found: "DB_HOST=wrong-postgres-host"
```

### Resolution
```bash
# Step 4 — stop the misconfigured container
docker stop order-service && docker rm order-service

# Step 5 — redeploy from docker-compose (correct config)
docker compose up -d order-service

# Step 6 — verify health
curl http://localhost:3003/health
# {"status":"ok","service":"order","db":"connected"}

# Step 7 — verify Prometheus target is back
curl http://localhost:9090/api/v1/query?query=up{job="order-service"}
# {"value":[1714996800,"1"]}
```

---

## 6. Metrics During Incident

### Prometheus queries used for diagnosis

```promql
# Was the service up?
up{job="order-service"}

# DB error rate during incident window
rate(order_db_errors_total[5m])

# HTTP error rate
sum(rate(order_http_requests_total{status="500"}[5m]))
  / sum(rate(order_http_requests_total[5m]))

# Confirm recovery — requests succeeding again
sum(rate(order_http_requests_total{status="200"}[5m]))
```

### Observed alert states

| Alert | Fired at | Resolved at |
|---|---|---|
| `OrderServiceDown` | 14:08 | 14:20 |
| `OrderServiceHighErrorRate` | 14:10 | 14:20 |
| `OrderServiceDBErrors` | 14:08 | 14:20 |

---

## 7. Contributing Factors

1. **Manual operation bypassed IaC** — engineer used `docker run` instead of `docker compose`
2. **No env var validation** — no schema/validation for required environment variables
3. **No change management** — manual restarts not logged or reviewed
4. **No runbook** — no documented procedure for DB connectivity failures

---

## 8. Action Items

| # | Action | Owner | Priority | Due |
|---|---|---|---|---|
| 1 | Add pre-start env var validation to all services (check DB_HOST resolves) | Dev | High | Sprint +1 |
| 2 | Write runbook: "Service up, DB connection failing" | SRE | High | Sprint +1 |
| 3 | Enforce all container operations go through `docker compose` — ban raw `docker run` in production | SRE | High | Immediate |
| 4 | Add Ansible playbook task to validate env vars before deployment | SRE | Medium | Sprint +2 |
| 5 | Configure Alertmanager with email/Slack notifications | SRE | Medium | Sprint +2 |
| 6 | Add integration test that verifies DB connectivity on startup | Dev | Medium | Sprint +2 |

---

## 9. Lessons Learned

### What went well
- Prometheus alerting detected the failure within 90 seconds of it occurring
- The `order-service` `/health` endpoint clearly exposed DB state, making the root cause easy to find
- Other 5 microservices remained fully operational — the architecture successfully isolated the failure
- Recovery was fast once the root cause was identified (3 minutes from diagnosis to resolution)

### What went poorly
- Manual operations bypassed the docker-compose source of truth
- No runbook slowed initial investigation
- No pre-deployment validation would have caught this before the service started

### What we got lucky on
- The SLO budget was not exhausted (23 min < 7.3 hr monthly budget for 99% SLO)
- No data was lost since orders route through the service, not a message queue

---

## 10. SLI/SLO Review

| SLI | SLO Target | Measured (incident window) | Measured (monthly) |
|---|---|---|---|
| Availability | ≥ 99.0% | 0% (order-service only) | 99.947% ✅ |
| Error rate | ≤ 1% | 100% (order-service) | < 0.1% ✅ |
| p95 Latency | ≤ 200ms | N/A (service down) | ~45ms ✅ |
| Request success rate | ≥ 99% | 0% (order-service) | 99.9% ✅ |

Monthly SLO status: **Within budget** — no SLO breach declared.

---

*Document prepared by: On-call SRE*
*Review status: Approved*
*Next review: 30 days*
