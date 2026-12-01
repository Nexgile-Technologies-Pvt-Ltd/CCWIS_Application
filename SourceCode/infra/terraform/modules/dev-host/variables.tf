variable "name" {
  description = "Environment name; prefixes every resource and parameter (e.g. ccwis-dev)."
  type        = string
}

variable "region" {
  description = "AWS region (a commercial region: GovCloud has no CloudFront)."
  type        = string
}

variable "vpc_cidr" {
  type    = string
  default = "10.50.0.0/16"
}

variable "instance_type" {
  description = "t3.large (2 vCPU, 8 GB) fits the whole stack; t3.xlarge if it is slow."
  type        = string
  default     = "t3.large"
}

variable "disk_gb" {
  type    = number
  default = 40
}

variable "compose_version" {
  description = "Docker Compose plugin release installed on the host (checksum verified)."
  type        = string
  default     = "2.29.7"
}

variable "allowed_countries" {
  description = "Optional CloudFront country allow-list (ISO codes); empty allows every country."
  type        = list(string)
  default     = []
}

variable "monthly_budget_usd" {
  type    = number
  default = 100
}

variable "budget_emails" {
  description = "Who gets the budget alarm; empty creates the budget without alarms."
  type        = list(string)
  default     = []
}

variable "sleep_schedule" {
  description = "Optional: start and stop the host on a schedule (EventBridge Scheduler cron, e.g. weekdays 07:00–20:00)."
  type = object({
    start_cron = string
    stop_cron  = string
    timezone   = string
  })
  default = null
}

variable "bitbucket_oidc" {
  description = "Bitbucket Pipelines OIDC settings for the keyless deploy role; null to skip."
  type = object({
    issuer_url      = string
    audience        = string
    thumbprint      = string
    repository_uuid = string
  })
  default = null
}

variable "tags" {
  type    = map(string)
  default = {}
}

variable "audit_export_enabled" {
  description = "Create the Object Lock audit export bucket (increment 136). Product owner 2026-11-01: off on dev; turned on with production."
  type        = bool
  default     = false
}

variable "audit_retention_years" {
  description = "Default Object Lock retention of the audit export bucket (increment 136; agency setting audit.settings retention-years, default 7)."
  type        = number
  default     = 7
}
