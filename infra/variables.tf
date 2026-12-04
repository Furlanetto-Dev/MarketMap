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

variable "clickhouse_password" {
  type      = string
  sensitive = true
}
