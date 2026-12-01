# Minimal-cost dev environment (docs/plans/aws-deployment-plan.md, "Dev environment"): one host
# behind CloudFront in a commercial region. Synthetic data only. Client environments use
# envs/<client> on GovCloud (modules/platform).
terraform {
  required_version = ">= 1.13.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.68"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
  }

  # State in S3 with native locking. The bucket comes from backend.hcl, which is not committed:
  # terraform init -backend-config=backend.hcl
  backend "s3" {
    use_lockfile = true
    encrypt      = true
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      "ccwis:data-classification" = "synthetic"
      "ccwis:owner"               = var.owner_tag
    }
  }
}

module "dev" {
  source = "../../modules/dev-host"

  name               = "ccwis-dev"
  region             = var.region
  instance_type      = var.instance_type
  monthly_budget_usd = var.monthly_budget_usd
  budget_emails      = var.budget_emails
  sleep_schedule     = var.sleep_schedule
  bitbucket_oidc     = var.bitbucket_oidc
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "owner_tag" {
  type    = string
  default = "ccwis-platform"
}

variable "instance_type" {
  type    = string
  default = "t3.large"
}

variable "monthly_budget_usd" {
  type    = number
  default = 100
}

variable "budget_emails" {
  type    = list(string)
  default = []
}

variable "sleep_schedule" {
  type = object({
    start_cron = string
    stop_cron  = string
    timezone   = string
  })
  default = null
}

variable "bitbucket_oidc" {
  type = object({
    issuer_url      = string
    audience        = string
    thumbprint      = string
    repository_uuid = string
  })
  default = null
}

output "url" {
  value = module.dev.url
}

output "instance_id" {
  value = module.dev.instance_id
}

output "registry" {
  value = module.dev.registry
}

output "deploy_role_arn" {
  value = module.dev.deploy_role_arn
}
