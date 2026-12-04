variable "brapi_token" {
  type      = string
  sensitive = true
}

variable "discord_client_id" {
  type = string
}

variable "discord_client_secret" {
  type      = string
  sensitive = true
}

variable "clickhouse_url" {
  type        = string
  description = "Internal Docker/Dokploy network or HTTPS URL for ClickHouse (avoid plain HTTP over public IP)."
}

variable "clickhouse_password" {
  type      = string
  sensitive = true
}
