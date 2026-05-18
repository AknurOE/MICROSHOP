# SLI / SLO Definitions
## MICROSHOP — SRE End-Term Project

---

## 1. Overview

Service Level Indicators (SLIs) are quantitative measures of service behavior. Service Level Objectives (SLOs) are target values for those indicators. This document defines the SLIs and SLOs for all six microservices in the MICROSHOP system.

---

## 2. SLI Definitions

### SLI 1 — Availability

**Definition:** The percentage of time a service is reachable and returning non-5xx responses, measured over a rolling 30-day window.

**Formula:**
```
Availability = (total_requests - failed_requests) / total_requests × 100%

Where failed_requests = HTTP 5xx responses + connection timeouts
```

**Prometheus expression:**
```promql
(
  sum(rate(http_requests_total{status!~"5.."}[30d]))
  /
  sum(rate(http_requests_total[30d]))
) * 100
```

**Measured via:** `/health` endpoint + `up` metric from Prometheus scrape

---

### SLI 2 — Latency

**Definition:** The time from receiving a request to sending the response, measured at the 95th percentile (p95) over a 5-minute window.

**Formula:**
```
p95 latency = 95th percentile of http_request_duration_seconds
```

**Prometheus expression:**
```promql
histogram_quantile(0.95,
  sum by (job, le) (
    rate(http_request_duration_seconds_bucket[5m])
  )
)
```

**Why p95:** Covers the experience of 95% of users while excluding extreme outliers caused by rare GC pauses or cold starts.

---

### SLI 3 — Error Rate

**Definition:** The percentage of requests that result in an HTTP 5xx response, measured over a 5-minute window.

**Formula:**
```
Error Rate = sum(5xx requests) / sum(all requests) × 100%
```

**Prometheus expression:**
```promql
(
  sum(rate(order_http_requests_total{status="500"}[5m]))
  /
  sum(rate(order_http_requests_total[5m]))
) * 100
```

**Applies to:** All 6 services individually and as an aggregate.

---

### SLI 4 — Request Success Rate

**Definition:** The percentage of requests that return HTTP 2xx responses, measured over a 5-minute window.

**Formula:**
```
Success Rate = sum(2xx requests) / sum(all requests) × 100%
```

**Note:** Differs from availability — a service can be "up" but returning 4xx errors (client errors), which do not count against the success rate SLO.

---

## 3. SLO Targets

| Service | Availability SLO | Latency SLO (p95) | Error Rate SLO | Success Rate SLO |
|---|---|---|---|---|
| auth-service | ≥ 99.0% | ≤ 200ms | ≤ 1% | ≥ 99% |
| product-service | ≥ 99.0% | ≤ 200ms | ≤ 1% | ≥ 99% |
| order-service | ≥ 99.0% | ≤ 200ms | ≤ 1% | ≥ 99% |
| user-service | ≥ 99.0% | ≤ 200ms | ≤ 1% | ≥ 99% |
| notification-service | ≥ 99.0% | ≤ 300ms | ≤ 1% | ≥ 99% |
| payment-service | ≥ 99.0% | ≤ 500ms | ≤ 1% | ≥ 90%* |

> *Payment service success rate SLO is 90% because the service intentionally simulates a 10% payment decline rate (card declined / insufficient funds). This is business logic, not a service failure.

---

## 4. Error Budget

The error budget is the allowed amount of downtime/errors before an SLO is breached.

### Availability Error Budget (99% SLO)

| Period | Total minutes | Allowed downtime (1%) |
|---|---|---|
| Daily | 1,440 min | 14.4 minutes |
| Weekly | 10,080 min | 100.8 minutes |
| Monthly | 43,200 min | 432 minutes (7.2 hours) |
| Quarterly | 129,600 min | 1,296 minutes (21.6 hours) |

### How error budget is consumed

```
Budget consumed = downtime_minutes / total_period_minutes × 100%
```

Example — INC-001 (Order Service, 23 minutes):
```
23 / 43,200 = 0.053% of monthly budget consumed
Remaining budget: 99.947% → 409 minutes left in the month
```

---

## 5. SLO Measurement Windows

| SLO | Measurement window | Rationale |
|---|---|---|
| Availability | 30 days rolling | Standard industry window; smooths short spikes |
| Latency (p95) | 5 minutes | Reflects current user experience |
| Error rate | 5 minutes | Fast detection of degradation |
| Success rate | 5 minutes | Same as error rate |

---

## 6. Alert Thresholds

Alerts fire before the SLO is fully breached, giving time to act.

| SLO | Warning threshold | Critical threshold | Alert name |
|---|---|---|---|
| Availability | service down > 30s | service down > 1min | `ServiceDown` |
| Availability (monthly) | uptime < 99% over 1h | — | `UptimeBelowSLO` |
| Error rate | any 5xx errors for 2m | order error rate > 1% | `HighErrorRateWarning` |
| Latency p95 | > 200ms for 3m | > 1000ms for 2m | `HighLatencyWarning` |
| CPU | > 80% for 5m | > 95% for 2m | `HighCPUUsage` |
| Memory | > 85% for 5m | > 95% for 2m | `HighMemoryUsage` |
| Disk | > 80% for 5m | > 95% for 2m | `DiskSpaceLow` |

All rules are defined in `monitoring/prometheus/alert_rules.yml`.

---

## 7. SLO Review — Incident INC-001

The Order Service was unavailable for 23 minutes on 2025-04-14.

| SLI | SLO Target | During incident | Monthly result | Breach? |
|---|---|---|---|---|
| Availability | ≥ 99% | 0% (order only) | 99.947% | ❌ No |
| Error rate | ≤ 1% | 100% (order only) | < 0.1% | ❌ No |
| p95 Latency | ≤ 200ms | N/A | ~45ms | ❌ No |
| Success rate | ≥ 99% | 0% (order only) | 99.9% | ❌ No |

**Conclusion:** No SLO was breached. The error budget was consumed by 0.053% for the month. The microservices architecture successfully isolated the failure — the other 5 services remained fully within SLO throughout the incident.

---

## 8. Capacity Planning Notes

Based on service resource usage observations:

**High load services** (order, payment): consume the most CPU and memory due to DB queries and business logic. Recommended: horizontal scaling to 3+ replicas under load.

**Medium load services** (auth, product, user): stable resource usage. 2 replicas sufficient for current traffic.

**Low load services** (notification): lightweight, 1-2 replicas adequate.

**Database bottleneck:** PostgreSQL is a single point of failure and a performance bottleneck under high concurrent writes. Mitigation strategies: connection pooling (PgBouncer), read replicas, or migration to managed DB service.

**Scaling strategy:**
- Horizontal scaling (more replicas) for stateless microservices
- Vertical scaling (more CPU/RAM) for PostgreSQL
- Database query optimization and indexing for high-traffic tables (orders, payments)

---

*Document version: 1.0*
*Project: MICROSHOP SRE End-Term*
