# The dev environment's database on Amazon RDS for PostgreSQL 16, beside the dev host that envs/dev
# builds. A separate root with its own state: it only reads the dev network and host (by their Name
# tags) and adds the database, so applying it never plans a change to the host's resources.
# Synthetic data only. The host switches to it when /<name>/db-host exists (infra/dev-host/deploy.sh);
# deleting that parameter and redeploying goes back to the host's own Postgres container.
#
#   terraform init -backend-config="bucket=<state bucket>" -backend-config="key=ccwis/dev-database/terraform.tfstate" -backend-config="region=us-east-1"
#   terraform plan -out plan.tfplan -var 'allowed_cidrs=["203.0.113.10/32"]'
terraform {
  required_version = ">= 1.11.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.68"
    }
  }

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

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "owner_tag" {
  type    = string
  default = "ccwis-platform"
}

variable "name" {
  description = "The dev environment's name (envs/dev): its Name tags and parameter prefix."
  type        = string
  default     = "ccwis-dev"
}

variable "instance_class" {
  type    = string
  default = "db.t4g.small"
}

variable "engine_version" {
  description = "PostgreSQL 16, as the host's container (postgres:16.x)."
  type        = string
  default     = "16.15"
}

variable "allocated_gb" {
  type    = number
  default = 20
}

variable "allowed_cidrs" {
  description = "Addresses (CIDR) that may reach the database directly, e.g. a developer's /32 for a SQL client. Empty keeps the database private to the dev host."
  type        = list(string)
  default     = []
}

variable "host_uses_database" {
  description = "Create /<name>/db-host, which moves the dev host onto this database at its next deploy. Turn on only after the data is copied (docs/runbooks/dev-database-rds.md)."
  type        = bool
  default     = false
}

data "aws_caller_identity" "current" {}

data "aws_vpc" "dev" {
  tags = { Name = var.name }
}

data "aws_subnet" "host" {
  vpc_id = data.aws_vpc.dev.id
  tags   = { Name = "${var.name}-public" }
}

data "aws_route_table" "public" {
  subnet_id = data.aws_subnet.host.id
}

data "aws_instance" "host" {
  filter {
    name   = "tag:Name"
    values = [var.name]
  }
  filter {
    name   = "instance-state-name"
    values = ["pending", "running", "stopping", "stopped"]
  }
}

data "aws_availability_zones" "available" { state = "available" }

locals {
  # RDS needs a subnet group in two zones; the host's subnet is the first.
  second_zone = [for z in data.aws_availability_zones.available.names : z if z != data.aws_subnet.host.availability_zone][0]
  public      = length(var.allowed_cidrs) > 0
}

resource "aws_subnet" "database" {
  vpc_id                  = data.aws_vpc.dev.id
  cidr_block              = cidrsubnet(data.aws_vpc.dev.cidr_block, 8, 1)
  availability_zone       = local.second_zone
  map_public_ip_on_launch = false
  tags                    = { Name = "${var.name}-database" }
}

# The same route table as the host's subnet, so an allowed address can reach the database.
resource "aws_route_table_association" "database" {
  subnet_id      = aws_subnet.database.id
  route_table_id = data.aws_route_table.public.id
}

resource "aws_db_subnet_group" "this" {
  name       = "${var.name}-database"
  subnet_ids = [data.aws_subnet.host.id, aws_subnet.database.id]
}

resource "aws_security_group" "database" {
  name_prefix = "${var.name}-database-"
  description = "PostgreSQL from the dev host and the allowed addresses only"
  vpc_id      = data.aws_vpc.dev.id
  lifecycle { create_before_destroy = true }
}

resource "aws_vpc_security_group_ingress_rule" "from_host" {
  for_each                     = toset(data.aws_instance.host.vpc_security_group_ids)
  security_group_id            = aws_security_group.database.id
  referenced_security_group_id = each.value
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
  description                  = "The dev host (API, Keycloak, jobs)"
}

resource "aws_vpc_security_group_ingress_rule" "allowed" {
  for_each          = toset(var.allowed_cidrs)
  security_group_id = aws_security_group.database.id
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 5432
  to_port           = 5432
  description       = "SQL client"
}

# The host generated the database password at first boot (bootstrap.sh) and keeps it in Parameter
# Store. Read ephemerally and passed write-only: it is never in the plan or the state.
ephemeral "aws_ssm_parameter" "password" {
  arn             = "arn:aws:ssm:${var.region}:${data.aws_caller_identity.current.account_id}:parameter/${var.name}/secrets/POSTGRES_PASSWORD"
  with_decryption = true
}

resource "aws_db_instance" "this" {
  identifier     = "${var.name}-db"
  engine         = "postgres"
  engine_version = var.engine_version
  instance_class = var.instance_class

  # The host's names, so the stored secrets stay valid.
  db_name             = "ccwis"
  username            = "ccwis"
  password_wo         = ephemeral.aws_ssm_parameter.password.value
  password_wo_version = 1

  allocated_storage = var.allocated_gb
  storage_type      = "gp3"
  storage_encrypted = true

  db_subnet_group_name   = aws_db_subnet_group.this.name
  vpc_security_group_ids = [aws_security_group.database.id]
  publicly_accessible    = local.public
  availability_zone      = data.aws_subnet.host.availability_zone
  multi_az               = false

  backup_retention_period    = 7
  auto_minor_version_upgrade = true
  apply_immediately          = true
  deletion_protection        = true
  skip_final_snapshot        = false
  final_snapshot_identifier  = "${var.name}-db-final"
  copy_tags_to_snapshot      = true

  tags = { Name = "${var.name}-db" }
}

# deploy.sh points the services at this address when the parameter exists.
resource "aws_ssm_parameter" "db_host" {
  count = var.host_uses_database ? 1 : 0
  name  = "/${var.name}/db-host"
  type  = "String"
  value = aws_db_instance.this.address
}

output "endpoint" {
  description = "Host name for a SQL client (port 5432, database and user ccwis, TLS required)."
  value       = aws_db_instance.this.address
}
