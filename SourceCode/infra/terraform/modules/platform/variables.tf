variable "name" {
  description = "Environment name, e.g. ccwis-demo. Used as a prefix for every resource."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{2,30}$", var.name))
    error_message = "Use 3-31 lower-case letters, digits and hyphens."
  }
}

variable "vpc_cidr" {
  description = "VPC CIDR block."
  type        = string
  default     = "10.40.0.0/16"
}

variable "availability_zones" {
  description = "Three availability zones (RTO 8 h / RPO 1 h needs multi-AZ, phase 5 §6.5)."
  type        = list(string)

  validation {
    condition     = length(var.availability_zones) == 3
    error_message = "Provide exactly three availability zones."
  }
}

variable "eks_version" {
  description = "Kubernetes version for EKS."
  type        = string
  default     = "1.33"
}

variable "eks_admin_role_arns" {
  description = "IAM role ARNs given cluster-admin access (break-glass and platform team)."
  type        = list(string)
  default     = []
}

variable "db_instance_class" {
  description = "RDS instance class."
  type        = string
  default     = "db.r6g.large"
}

variable "db_allocated_storage_gb" {
  description = "Initial RDS storage in GiB (autoscaling up to 5x)."
  type        = number
  default     = 100
}

variable "deletion_protection" {
  description = "Protect the database and documents bucket from deletion. Only false for throwaway previews."
  type        = bool
  default     = true
}

variable "document_retention_days" {
  description = "Default object-lock retention (governance mode) for documents; legal holds extend it."
  type        = number
  default     = 365
}

variable "bitbucket_oidc" {
  description = "Bitbucket Pipelines OIDC identity provider for keyless deployments. Leave null to skip."
  type = object({
    issuer_url      = string # https://api.bitbucket.org/2.0/workspaces/<workspace>/pipelines-config/identity/oidc
    audience        = string # ari:cloud:bitbucket::workspace/<workspace-uuid>
    thumbprint      = string
    repository_uuid = string # restricts the deploy role to this repository
  })
  default = null
}

variable "tags" {
  description = "Tags applied to every resource (cost allocation, data classification)."
  type        = map(string)
  default     = {}
}
