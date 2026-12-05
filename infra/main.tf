terraform {
  required_version = ">= 1.5"

  required_providers {
    dokploy = {
      source  = "vanillauys/dokploy"
      version = "~> 1.10"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
    hostinger = {
      source  = "hostinger/hostinger"
      version = "~> 0.1.23"
    }
  }
}

locals {
  dokploy_endpoint     = "https://panel.furlanetto.me"
  github_provider_name = "random-projects"
  github_owner         = "Furlanetto-Dev"
  github_repository    = "MarketMap"
  github_branch        = "main"
  server_ip            = "187.77.49.96"
  dns_zone             = "furlanetto.me"
  subdomains           = toset(["b3-heatmap", "market-map"])
  app_port             = 8811
  database_name        = "hypeinvest"
  database_user        = "hypeinvest"
  trusted_proxy_hops   = 1
  clickhouse_host      = "hypeinvest-clickhouse"
  clickhouse_url       = "http://${local.clickhouse_host}:8123"
  clickhouse_user      = "hypeinvest"
  clickhouse_database  = "hypeinvest"
}

provider "dokploy" {
  endpoint = local.dokploy_endpoint
}

provider "hostinger" {}

moved {
  from = hostinger_dns_record.app
  to   = hostinger_dns_record.app["b3-heatmap"]
}

resource "hostinger_dns_record" "app" {
  for_each = local.subdomains

  zone  = local.dns_zone
  name  = each.value
  type  = "A"
  value = local.server_ip
  ttl   = 300
}

data "dokploy_github_provider" "org" {
  name = local.github_provider_name
}

resource "dokploy_project" "hypeinvest" {
  name = "hypeinvest"
}

resource "random_password" "database" {
  length  = 32
  special = false
}

resource "dokploy_postgres" "database" {
  name              = "hypeinvest-db"
  environment_id    = dokploy_project.hypeinvest.production_environment_id
  database_name     = local.database_name
  database_user     = local.database_user
  database_password = random_password.database.result
  docker_image      = "postgres:18-alpine"
  env               = <<-EOT
    TZ=America/Sao_Paulo
  EOT
}

resource "dokploy_compose" "clickhouse" {
  name             = "hypeinvest-analytics"
  environment_id   = dokploy_project.hypeinvest.production_environment_id
  compose_type     = "docker-compose"
  deploy_on_change = true

  raw = {
    compose_file = <<-EOT
      services:
        clickhouse:
          image: clickhouse/clickhouse-server:26.3
          restart: unless-stopped
          environment:
            CLICKHOUSE_USER: $${CLICKHOUSE_USER}
            CLICKHOUSE_PASSWORD: $${CLICKHOUSE_PASSWORD}
            CLICKHOUSE_DB: $${CLICKHOUSE_DB}
            TZ: America/Sao_Paulo
          volumes:
            - clickhouse-data:/var/lib/clickhouse
          ulimits:
            nofile:
              soft: 262144
              hard: 262144
          healthcheck:
            test: ["CMD-SHELL", "wget --no-verbose --tries=1 --spider http://127.0.0.1:8123/ping || exit 1"]
            interval: 5s
            timeout: 3s
            retries: 20
          networks:
            dokploy-network:
              aliases:
                - ${local.clickhouse_host}

      volumes:
        clickhouse-data:

      networks:
        dokploy-network:
          external: true
    EOT
  }

  env = <<-EOT
    CLICKHOUSE_USER=${local.clickhouse_user}
    CLICKHOUSE_PASSWORD=${var.clickhouse_password}
    CLICKHOUSE_DB=${local.clickhouse_database}
  EOT
}

locals {
  database_url = "postgres://${local.database_user}:${random_password.database.result}@${dokploy_postgres.database.app_name}:5432/${local.database_name}"
}

resource "dokploy_application" "hypeinvest" {
  name           = "hypeinvest"
  environment_id = dokploy_project.hypeinvest.production_environment_id
  auto_deploy    = true

  github = {
    github_id    = data.dokploy_github_provider.org.id
    owner        = local.github_owner
    repository   = local.github_repository
    branch       = local.github_branch
    trigger_type = "push"
  }

  build = {
    type         = "dockerfile"
    dockerfile   = "Dockerfile"
    context_path = "."
  }

  env = <<-EOT
    PORT=${local.app_port}
    QUOTES_FAKE=false
    BRAPI_TOKEN=${var.brapi_token}
    DATABASE_URL=${local.database_url}
    DISCORD_CLIENT_ID=${var.discord_client_id}
    DISCORD_CLIENT_SECRET=${var.discord_client_secret}
    TRUSTED_PROXY_HOPS=${local.trusted_proxy_hops}
    CLICKHOUSE_URL=${local.clickhouse_url}
    CLICKHOUSE_USER=${local.clickhouse_user}
    CLICKHOUSE_PASSWORD=${var.clickhouse_password}
    CLICKHOUSE_DATABASE=${local.clickhouse_database}
  EOT

  depends_on = [dokploy_compose.clickhouse]
}

moved {
  from = dokploy_domain.hypeinvest
  to   = dokploy_domain.hypeinvest["b3-heatmap"]
}

resource "dokploy_domain" "hypeinvest" {
  for_each = local.subdomains

  application_id   = dokploy_application.hypeinvest.id
  host             = "${each.value}.${local.dns_zone}"
  port             = local.app_port
  https            = true
  certificate_type = "letsencrypt"

  depends_on = [hostinger_dns_record.app]
}

output "urls" {
  value = [for subdomain in sort(tolist(local.subdomains)) : "https://${subdomain}.${local.dns_zone}"]
}
