terraform {
  required_providers {
    docker = {
      source  = "kreuzwerker/docker"
      version = "~> 3.0"
    }
    null = {
      source  = "hashicorp/null"
      version = "~> 3.2"
    }
  }
}

provider "docker" {}

# ─────────────────────────────────────────────
# NETWORK
# ─────────────────────────────────────────────
resource "docker_network" "app_network" {
  name = "app-network"
}

# ─────────────────────────────────────────────
# VOLUMES (STATEFUL LAYER)
# ─────────────────────────────────────────────
resource "docker_volume" "postgres_data" {
  name = "postgres-data"
}

resource "docker_volume" "grafana_data" {
  name = "grafana-data"
}

resource "docker_volume" "prometheus_data" {
  name = "prometheus-data"
}

# ─────────────────────────────────────────────
# POSTGRES (DATABASE LAYER)
# ─────────────────────────────────────────────
resource "docker_image" "postgres" {
  name = "postgres:15-alpine"
}

resource "docker_container" "postgres" {
  name  = "postgres"
  image = docker_image.postgres.name

  env = [
    "POSTGRES_DB=appdb",
    "POSTGRES_USER=admin",
    "POSTGRES_PASSWORD=password"
  ]

  ports {
    internal = 5432
    external = 5432
  }

  networks_advanced {
    name = docker_network.app_network.name
  }

  volumes {
    volume_name    = docker_volume.postgres_data.name
    container_path = "/var/lib/postgresql/data"
  }
}

# ─────────────────────────────────────────────
# MICROSERVICES (FAULT-READY DESIGN)
# ─────────────────────────────────────────────
locals {
  services = {
    auth    = 3001
    product = 3002
    order   = 3003
    user    = 3004
  }
}

resource "docker_image" "services" {
  for_each = local.services

  name = "${each.key}-service:latest"

  build {
    context = "../services/${each.key}"
  }
}

resource "docker_container" "services" {
  for_each = local.services

  name  = "${each.key}-service"
  image = docker_image.services[each.key].name

  ports {
    internal = each.value
    external = each.value
  }

  env = [
    "DB_HOST=postgres",
    "DB_NAME=appdb",
    "DB_USER=admin",
    "DB_PASSWORD=password"
  ]

  networks_advanced {
    name = docker_network.app_network.name
  }

  depends_on = [docker_container.postgres]
}

# ─────────────────────────────────────────────
# FRONTEND (NGINX UI LAYER)
# ─────────────────────────────────────────────
resource "docker_image" "frontend" {
  name = "frontend:latest"

  build {
    context = "../frontend"
  }
}

resource "docker_container" "frontend" {
  name  = "frontend"
  image = docker_image.frontend.name

  ports {
    internal = 80
    external = 80
  }

  networks_advanced {
    name = docker_network.app_network.name
  }

  depends_on = [docker_container.services]
}

# ─────────────────────────────────────────────
# PROMETHEUS (OBSERVABILITY)
# ─────────────────────────────────────────────
resource "docker_image" "prometheus" {
  name = "prom/prometheus:latest"
}

resource "docker_container" "prometheus" {
  name  = "prometheus"
  image = docker_image.prometheus.name

  ports {
    internal = 9090
    external = 9090
  }

  volumes {
    host_path      = abspath("${path.module}/../monitoring/prometheus/prometheus.yml")
    container_path = "/etc/prometheus/prometheus.yml"
  }

  networks_advanced {
    name = docker_network.app_network.name
  }
}

# ─────────────────────────────────────────────
# GRAFANA (VISUALIZATION LAYER)
# ─────────────────────────────────────────────
resource "docker_image" "grafana" {
  name = "grafana/grafana:latest"
}

resource "docker_container" "grafana" {
  name  = "grafana"
  image = docker_image.grafana.name

  ports {
    internal = 3000
    external = 3000
  }

  env = [
    "GF_SECURITY_ADMIN_USER=admin",
    "GF_SECURITY_ADMIN_PASSWORD=admin"
  ]

  volumes {
    host_path      = abspath("${path.module}/../monitoring/grafana/provisioning")
    container_path = "/etc/grafana/provisioning"
  }

  networks_advanced {
    name = docker_network.app_network.name
  }

  depends_on = [docker_container.prometheus]
}