# Demo environment on AWS GovCloud (US-West) (phase 5 I7). Synthetic data only.
terraform {
  required_version = ">= 1.13.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.68"
    }
  }

  # State in S3 with native locking. Bucket, key and KMS key come from backend.hcl, which is not
  # committed: terraform init -backend-config=backend.hcl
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

module "platform" {
  source = "../../modules/platform"

  name                = "ccwis-demo"
  availability_zones  = ["${var.region}a", "${var.region}b", "${var.region}c"]
  eks_admin_role_arns = var.eks_admin_role_arns
  bitbucket_oidc      = var.bitbucket_oidc
  deletion_protection = true
}

variable "region" {
  type    = string
  default = "us-gov-west-1"
}

variable "owner_tag" {
  description = "Team or cost centre that owns the environment."
  type        = string
  default     = "ccwis-platform"
}

variable "eks_admin_role_arns" {
  type    = list(string)
  default = []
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

output "platform" {
  value = module.platform
}
