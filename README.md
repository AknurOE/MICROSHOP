# MICROSHOP — SRE End-Term Project

> End-to-End Implementation of Site Reliability Engineering Practices in a Multi-Orchestrated Microservices Infrastructure using Docker Swarm, Kubernetes, Terraform, and Ansible.

---

## Architecture Overview

```
User
 │
 ▼
Frontend (Nginx) — port 80
 │
 ├── auth-service        :3001  — JWT authentication & registration
 ├── product-service     :3002  — product catalog management
 ├── order-service       :3003  — order processing
 ├── user-service        :3004  — user profiles & chat
 ├── notification-service:3005  — in-app notifications
 └── payment-service     :3006  — payment simulation
          │
          ▼
     PostgreSQL :5432
          
Monitoring:
 ├── Prometheus  :9090  — metrics collection + alerting
 ├── Grafana     :3000  — dashboards
 └── node-exporter:9100 — host metrics
```

---

## Project Structure

```
MICROSHOP/
├── services/
│   ├── auth/               # Authentication service (Node.js)
│   ├── product/            # Product catalog service (Node.js)
│   ├── order/              # Order processing service (Node.js)
│   ├── user/               # User profile + chat service (Node.js)
│   ├── notification/       # Notification service (Node.js)
│   └── payment/            # Payment simulation service (Node.js)
├── frontend/               # Nginx-based web UI
├── monitoring/
│   ├── prometheus/
│   │   ├── prometheus.yml      # Scrape config
│   │   └── alert_rules.yml     # 16 alert rules across 5 groups
│   └── grafana/
│       └── provisioning/       # Auto-provisioned datasource + dashboard
├── k8s/                    # Kubernetes manifests
│   ├── 00-namespace.yaml
│   ├── 01-configmap.yaml
│   ├── 02-postgres.yaml
│   ├── 03-services.yaml    # All 6 microservices (2 replicas each)
│   └── 04-monitoring.yaml  # Prometheus + Grafana + Frontend
├── ansible/                # Ansible automation
│   ├── site.yml            # Main playbook
│   ├── teardown.yml        # Teardown playbook
│   ├── inventory.ini       # Localhost inventory
│   └── roles/
│       ├── docker/         # Install Docker Engine
│       ├── app/            # Build & deploy services
│       └── monitoring/     # Verify monitoring stack
├── terraform/              # Infrastructure as Code
│   ├── main.tf             # Docker provider — containers, network, volumes
│   └── outputs.tf
├── docker-compose.yml      # Local development orchestration
├── docker-stack.yml        # Docker Swarm production stack
├── init.sql                # PostgreSQL schema + seed data
└── docs/
    ├── incident-report-INC001.md   # Postmortem
    └── slo.md                      # SLI/SLO definitions
```

---

## Quick Start (Docker Compose)

### Prerequisites
- Docker Desktop installed and running
- Git

### Run

```bash
git clone https://github.com/AknurOE/MICROSHOP.git
cd MICROSHOP

docker compose build
docker compose up -d
docker compose ps
```

### Verify all services are healthy

```bash
curl http://localhost:3001/health   # auth
curl http://localhost:3002/health   # product
curl http://localhost:3003/health   # order
curl http://localhost:3004/health   # user
curl http://localhost:3005/health   # notification
curl http://localhost:3006/health   # payment
```

### Access

| Service | URL | Credentials |
|---|---|---|
| Frontend | http://localhost:80 | — |
| Grafana | http://localhost:3000 | admin / admin |
| Prometheus | http://localhost:9090 | — |
| Prometheus Alerts | http://localhost:9090/alerts | — |

### Stop

```bash
docker compose down
```

---

## Docker Swarm Deployment

```bash
# Initialize swarm (once)
docker swarm init

# Build images first
docker compose build

# Deploy stack
docker stack deploy -c docker-stack.yml sre

# Check services
docker stack services sre

# Remove stack
docker stack rm sre
```

Key Swarm features configured:
- 2 replicas per microservice
- Rolling updates with `order: start-first` (zero downtime)
- Automatic rollback on failure
- `node-exporter` in `global` mode (one per node)
- Resource limits (CPU + memory) per service

---

## Kubernetes Deployment

```bash
# Apply all manifests
kubectl apply -f k8s/

# Check status
kubectl get all -n sre-app

# Access services (minikube)
minikube service frontend -n sre-app
```

| Resource | URL (NodePort) |
|---|---|
| Frontend | http://localhost:30080 |
| Prometheus | http://localhost:30090 |
| Grafana | http://localhost:30030 |

---

## Ansible Automation

```bash
cd ansible

# Full deployment (installs Docker, builds, starts everything)
ansible-playbook -i inventory.ini site.yml

# Tear down
ansible-playbook -i inventory.ini teardown.yml
```

Roles:
- `docker` — installs Docker Engine on Ubuntu
- `app` — builds images, starts stack, waits for all 6 health checks
- `monitoring` — verifies Prometheus targets and Grafana are live

---

## Terraform

```bash
cd terraform

terraform init
terraform plan
terraform apply
```

Provisions: Docker network, volumes, all containers (postgres, 6 microservices, frontend, prometheus, grafana).

---

## Monitoring & Alerting

### Prometheus Alert Groups

| Group | Rules | Description |
|---|---|---|
| `service_availability` | 5 rules | Service down, uptime below SLO |
| `error_rate` | 4 rules | 5xx rate, payment failures, auth brute-force |
| `latency` | 2 rules | p95 > 200ms (warning), p95 > 1s (critical) |
| `infrastructure` | 6 rules | CPU, memory, disk thresholds |
| `database` | 2 rules | DB errors, notification backlog |

### SLOs

| SLI | SLO Target |
|---|---|
| Availability | ≥ 99% |
| p95 Latency | ≤ 200ms |
| Error Rate | ≤ 1% |
| Request Success Rate | ≥ 99% |

Full SLI/SLO definitions: [docs/slo.md](docs/slo.md)

---

## Incident Response

A simulated incident (Order Service DB misconfiguration) was introduced and resolved as part of Assignment 4.

Full postmortem: [docs/incident-report-INC001.md](docs/incident-report-INC001.md)

Summary:
- **Duration:** 23 minutes
- **Detection:** Prometheus alert fired within 90 seconds
- **Root cause:** Wrong `DB_HOST` env var set via manual `docker run`
- **Resolution:** Redeployed from `docker-compose.yml` with correct config
- **SLO impact:** Monthly uptime 99.947% — within budget

---

## API Endpoints

| Service | Method | Endpoint | Description |
|---|---|---|---|
| Auth | POST | `/auth/register` | Register user |
| Auth | POST | `/auth/login` | Login, returns JWT |
| Auth | GET | `/auth/verify` | Verify JWT token |
| Product | GET | `/products` | List all products |
| Product | GET | `/products/:id` | Get product by ID |
| Product | POST | `/products` | Create product |
| Order | GET | `/orders` | List all orders |
| Order | POST | `/orders` | Create order |
| Order | GET | `/orders/user/:userId` | Orders by user |
| User | GET | `/users` | List all users |
| User | GET | `/users/:id` | Get user by ID |
| User | GET | `/chat` | Get chat messages |
| User | POST | `/chat` | Send chat message |
| Notification | GET | `/notifications` | List notifications |
| Notification | POST | `/notifications` | Send notification |
| Notification | PATCH | `/notifications/:id/read` | Mark as read |
| Payment | POST | `/payments` | Process payment |
| Payment | GET | `/payments` | List all payments |
| Payment | GET | `/payments/order/:orderId` | Payments by order |

---

## Assignment Coverage

| Assignment | Topic | Status |
|---|---|---|
| 1 | Docker environment, containerized services, Docker Compose | ✅ |
| 2 | SLI/SLO design | ✅ |
| 3 | Prometheus + Grafana monitoring, alert rules | ✅ |
| Midterm | Initial microservices implementation | ✅ |
| 4 | Incident simulation, RCA, postmortem | ✅ |
| 5 | Terraform infrastructure as code | ✅ |
| 6 | Ansible automation, health checks, capacity planning | ✅ |
| Extra | Docker Swarm, Kubernetes, node-exporter | ✅ |

---

*Course: Site Reliability Engineering*
*Project: End-Term Comprehensive SRE Implementation*
