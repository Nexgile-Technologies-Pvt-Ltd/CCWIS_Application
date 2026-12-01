# One CCWIS environment on AWS (GovCloud for the demo and first client; phase 5 §6.4–6.5, ADR-0001:
# one installation per agency). No secret values live in Terraform: the database master password is
# generated and rotated by RDS in Secrets Manager; application secrets are created empty and filled
# out of band.

data "aws_partition" "current" {}
data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

locals {
  tags = merge(var.tags, {
    "ccwis:environment" = var.name
    "ccwis:managed-by"  = "terraform"
  })
  private_subnets  = [for i in range(3) : cidrsubnet(var.vpc_cidr, 4, i)]
  public_subnets   = [for i in range(3) : cidrsubnet(var.vpc_cidr, 8, 48 + i)]
  database_subnets = [for i in range(3) : cidrsubnet(var.vpc_cidr, 8, 64 + i)]
}

# ---------------------------------------------------------------------------------------------
# Encryption keys: one for data at rest (RDS, S3, Secrets Manager, logs), one for EKS secrets.
# ---------------------------------------------------------------------------------------------
resource "aws_kms_key" "data" {
  description             = "${var.name} data at rest"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  tags                    = local.tags
}

resource "aws_kms_alias" "data" {
  name          = "alias/${var.name}-data"
  target_key_id = aws_kms_key.data.key_id
}

# ---------------------------------------------------------------------------------------------
# Network: private subnets for workloads, isolated database subnets, NAT per AZ, flow logs.
# ---------------------------------------------------------------------------------------------
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 6.7"

  name                         = var.name
  cidr                         = var.vpc_cidr
  azs                          = var.availability_zones
  private_subnets              = local.private_subnets
  public_subnets               = local.public_subnets
  database_subnets             = local.database_subnets
  create_database_subnet_group = true

  enable_nat_gateway     = true
  one_nat_gateway_per_az = true
  enable_dns_hostnames   = true

  enable_flow_log                      = true
  create_flow_log_cloudwatch_log_group = true
  create_flow_log_cloudwatch_iam_role  = true
  flow_log_max_aggregation_interval    = 60

  private_subnet_tags = { "kubernetes.io/role/internal-elb" = "1" }
  public_subnet_tags  = { "kubernetes.io/role/elb" = "1" }

  tags = local.tags
}

# ---------------------------------------------------------------------------------------------
# Kubernetes: private API endpoint, envelope-encrypted secrets, managed nodes in private subnets.
# ---------------------------------------------------------------------------------------------
module "eks" {
  source  = "terraform-aws-modules/eks/aws"
  version = "~> 21.29"

  name               = var.name
  kubernetes_version = var.eks_version
  vpc_id             = module.vpc.vpc_id
  subnet_ids         = module.vpc.private_subnets

  endpoint_public_access  = false
  endpoint_private_access = true
  enabled_log_types       = ["api", "audit", "authenticator"]

  encryption_config = { resources = ["secrets"] }

  eks_managed_node_groups = {
    general = {
      instance_types = ["m6i.xlarge"]
      min_size       = 2
      max_size       = 6
      desired_size   = 3
    }
  }

  access_entries = {
    for i, arn in var.eks_admin_role_arns : "admin-${i}" => {
      principal_arn = arn
      policy_associations = {
        admin = {
          policy_arn   = "arn:${data.aws_partition.current.partition}:eks::aws:cluster-access-policy/AmazonEKSClusterAdminPolicy"
          access_scope = { type = "cluster" }
        }
      }
    }
  }

  tags = local.tags
}

# ---------------------------------------------------------------------------------------------
# PostgreSQL 16 (ADR-0007): multi-AZ, point-in-time recovery, TLS only, IAM auth, managed password.
# ---------------------------------------------------------------------------------------------
resource "aws_security_group" "db" {
  name_prefix = "${var.name}-db-"
  description = "PostgreSQL reachable only from the EKS nodes"
  vpc_id      = module.vpc.vpc_id
  tags        = local.tags
}

resource "aws_vpc_security_group_ingress_rule" "db_from_nodes" {
  security_group_id            = aws_security_group.db.id
  referenced_security_group_id = module.eks.node_security_group_id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
  description                  = "EKS nodes to PostgreSQL"
}

module "db" {
  source  = "terraform-aws-modules/rds/aws"
  version = "~> 7.2"

  identifier                          = var.name
  engine                              = "postgres"
  engine_version                      = "16"
  family                              = "postgres16"
  major_engine_version                = "16"
  instance_class                      = var.db_instance_class
  allocated_storage                   = var.db_allocated_storage_gb
  max_allocated_storage               = var.db_allocated_storage_gb * 5
  storage_encrypted                   = true
  kms_key_id                          = aws_kms_key.data.arn
  multi_az                            = true
  db_name                             = "ccwis"
  username                            = "ccwis_owner"
  manage_master_user_password         = true
  master_user_secret_kms_key_id       = aws_kms_key.data.arn
  iam_database_authentication_enabled = true

  db_subnet_group_name   = module.vpc.database_subnet_group_name
  vpc_security_group_ids = [aws_security_group.db.id]

  backup_retention_period         = 35
  deletion_protection             = var.deletion_protection
  skip_final_snapshot             = !var.deletion_protection
  performance_insights_enabled    = true
  performance_insights_kms_key_id = aws_kms_key.data.arn
  enabled_cloudwatch_logs_exports = ["postgresql", "upgrade"]

  parameters = [
    { name = "rds.force_ssl", value = "1" },
    { name = "log_min_duration_statement", value = "1000" },
  ]

  tags = local.tags
}

# ---------------------------------------------------------------------------------------------
# Documents (engineering-standard §6.6): private, KMS-encrypted, versioned, object lock, TLS only.
# ---------------------------------------------------------------------------------------------
module "documents" {
  source  = "terraform-aws-modules/s3-bucket/aws"
  version = "~> 5.16"

  bucket              = "${var.name}-documents-${data.aws_caller_identity.current.account_id}"
  force_destroy       = !var.deletion_protection
  object_lock_enabled = true
  object_lock_configuration = {
    rule = { default_retention = { mode = "GOVERNANCE", days = var.document_retention_days } }
  }

  versioning = { enabled = true }
  server_side_encryption_configuration = {
    rule = {
      apply_server_side_encryption_by_default = {
        sse_algorithm     = "aws:kms"
        kms_master_key_id = aws_kms_key.data.arn
      }
      bucket_key_enabled = true
    }
  }

  block_public_acls                     = true
  block_public_policy                   = true
  ignore_public_acls                    = true
  restrict_public_buckets               = true
  control_object_ownership              = true
  object_ownership                      = "BucketOwnerEnforced"
  attach_deny_insecure_transport_policy = true
  attach_require_latest_tls_policy      = true

  cors_rule = [{
    allowed_methods = ["PUT", "GET"]
    allowed_origins = ["https://*"]
    allowed_headers = ["*"]
    max_age_seconds = 300
  }]

  tags = local.tags
}

# ---------------------------------------------------------------------------------------------
# Application secrets: created empty; values are set out of band and injected at runtime.
# ---------------------------------------------------------------------------------------------
resource "aws_secretsmanager_secret" "app" {
  for_each   = toset(["api", "worker", "portal-api"])
  name       = "${var.name}/${each.key}"
  kms_key_id = aws_kms_key.data.arn
  tags       = local.tags
}

# ---------------------------------------------------------------------------------------------
# Container images: immutable tags, scan on push.
# ---------------------------------------------------------------------------------------------
resource "aws_ecr_repository" "app" {
  for_each             = toset(["api", "worker", "portal-api", "web", "portal"])
  name                 = "${var.name}/${each.key}"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration {
    encryption_type = "KMS"
    kms_key         = aws_kms_key.data.arn
  }
  tags = local.tags
}
