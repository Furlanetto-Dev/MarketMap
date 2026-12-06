variable "dokploy_endpoint" {
  description = "Base URL of the Dokploy panel (e.g. https://panel.example.com)."
  type        = string
}

variable "server_ip" {
  description = "Public IPv4 address for the application DNS A records."
  type        = string
}

variable "dns_zone" {
  description = "Root DNS zone managed in Hostinger (e.g. example.com)."
  type        = string
}

variable "subdomains" {
  description = "Subdomains routed to the application."
  type        = set(string)
  default     = ["market-map"]
}

variable "github_provider_name" {
  description = "Name of the GitHub integration configured in Dokploy."
  type        = string
}

variable "github_owner" {
  description = "GitHub repository owner/organization."
  type        = string
}

variable "github_repository" {
  description = "GitHub repository name."
  type        = string
  default     = "MarketMap"
}

variable "github_branch" {
  description = "Git branch deployed by Dokploy."
  type        = string
  default     = "main"
}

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
