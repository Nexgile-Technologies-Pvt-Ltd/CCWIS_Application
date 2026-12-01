# Minimal-cost dev environment (docs/plans/aws-deployment-plan.md, "Dev environment"): one EC2 host
# running the stack in Docker behind CloudFront (its *.cloudfront.net address, no domain). Synthetic
# data only. No NAT, no load balancer, no Kubernetes, no SSH: admin access is Session Manager. No
# secret values live here: the host generates them on first boot (infra/dev-host/bootstrap.sh); the
# only one Terraform makes is the CloudFront-to-origin header, kept in SecureString.

data "aws_caller_identity" "current" {}

locals {
  tags = merge(var.tags, {
    "ccwis:environment"         = var.name
    "ccwis:managed-by"          = "terraform"
    "ccwis:data-classification" = "synthetic"
  })
  host_files = fileset("${path.module}/../../../dev-host", "**")
  realm_dir  = "${path.module}/../../../docker/keycloak"
}

# ---------------------------------------------------------------------------------------------
# Network: one VPC, one public subnet, no NAT gateway (the host has a public address that only
# CloudFront may reach).
# ---------------------------------------------------------------------------------------------
data "aws_availability_zones" "available" { state = "available" }

resource "aws_vpc" "this" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
  tags                 = merge(local.tags, { Name = var.name })
}

resource "aws_internet_gateway" "this" {
  vpc_id = aws_vpc.this.id
  tags   = local.tags
}

resource "aws_subnet" "public" {
  vpc_id                  = aws_vpc.this.id
  cidr_block              = cidrsubnet(var.vpc_cidr, 8, 0)
  availability_zone       = data.aws_availability_zones.available.names[0]
  map_public_ip_on_launch = false
  tags                    = merge(local.tags, { Name = "${var.name}-public" })
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.this.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.this.id
  }
  tags = local.tags
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

resource "aws_security_group" "host" {
  name_prefix = "${var.name}-host-"
  description = "Port 80 from CloudFront only; no SSH"
  vpc_id      = aws_vpc.this.id
  tags        = local.tags
}

resource "aws_vpc_security_group_ingress_rule" "from_cloudfront" {
  security_group_id = aws_security_group.host.id
  prefix_list_id    = data.aws_ec2_managed_prefix_list.cloudfront.id
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
  description       = "CloudFront origin-facing addresses"
}

resource "aws_vpc_security_group_egress_rule" "out" {
  security_group_id = aws_security_group.host.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
  description       = "Image pulls, AWS APIs, ClamAV signature updates"
}

# ---------------------------------------------------------------------------------------------
# Storage: the documents bucket (browser uploads by presigned URL) and the deploy bucket (host
# files). No VPC flow logs in the dev environment (cost); client environments keep them.
# ---------------------------------------------------------------------------------------------
resource "aws_s3_bucket" "documents" {
  bucket        = "${var.name}-documents-${data.aws_caller_identity.current.account_id}"
  force_destroy = true
  tags          = local.tags
}

resource "aws_s3_bucket" "deploy" {
  bucket        = "${var.name}-deploy-${data.aws_caller_identity.current.account_id}"
  force_destroy = true
  tags          = local.tags
}

# Increment 136 (F3): the daily audit export. Object Lock in GOVERNANCE mode by default (an
# authorised administrator can lift a lock in this development environment; client environments
# choose COMPLIANCE through the agency setting audit.settings object-lock-mode). The API sets mode
# and retain-until on each object; the bucket default is the backstop. Locked objects stay until
# their retention ends, so terraform destroy needs the locks lifted first (governance bypass).
# Product owner 2026-11-01: the bucket is created with production, not on dev
# (var.audit_export_enabled, default false); until then the export job has no bucket and skips.
locals {
  audit = var.audit_export_enabled ? { audit = true } : {}
}

resource "aws_s3_bucket" "audit" {
  for_each            = local.audit
  bucket              = "${var.name}-audit-${data.aws_caller_identity.current.account_id}"
  object_lock_enabled = true
  tags                = local.tags
}

resource "aws_s3_bucket_versioning" "audit" {
  for_each = local.audit
  bucket   = aws_s3_bucket.audit[each.key].id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_object_lock_configuration" "audit" {
  for_each = local.audit
  bucket   = aws_s3_bucket.audit[each.key].id
  rule {
    default_retention {
      mode  = "GOVERNANCE"
      years = var.audit_retention_years
    }
  }
}

resource "aws_s3_bucket_public_access_block" "audit" {
  for_each                = local.audit
  bucket                  = aws_s3_bucket.audit[each.key].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "audit" {
  for_each = local.audit
  bucket   = aws_s3_bucket.audit[each.key].id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.data.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_kms_key" "data" {
  description             = "${var.name} data at rest (documents, host files)"
  enable_key_rotation     = true
  deletion_window_in_days = 7
  tags                    = local.tags
}

resource "aws_s3_bucket_public_access_block" "documents" {
  bucket                  = aws_s3_bucket.documents.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_public_access_block" "deploy" {
  bucket                  = aws_s3_bucket.deploy.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "documents" {
  bucket = aws_s3_bucket.documents.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.data.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "deploy" {
  bucket = aws_s3_bucket.deploy.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.data.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_versioning" "documents" {
  bucket = aws_s3_bucket.documents.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_policy" "tls_only" {
  for_each = merge({ documents = aws_s3_bucket.documents, deploy = aws_s3_bucket.deploy }, aws_s3_bucket.audit)
  bucket   = each.value.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "TlsOnly"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [each.value.arn, "${each.value.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
}

resource "aws_s3_bucket_cors_configuration" "documents" {
  bucket = aws_s3_bucket.documents.id
  cors_rule {
    allowed_methods = ["GET", "PUT"]
    allowed_origins = ["https://${aws_cloudfront_distribution.this.domain_name}"]
    allowed_headers = ["*"]
    max_age_seconds = 600
  }
}

resource "aws_s3_object" "host_files" {
  for_each = local.host_files
  bucket   = aws_s3_bucket.deploy.id
  key      = "host/${each.value}"
  source   = "${path.module}/../../../dev-host/${each.value}"
  etag     = filemd5("${path.module}/../../../dev-host/${each.value}")
}

resource "aws_s3_object" "realm" {
  bucket = aws_s3_bucket.deploy.id
  key    = "host/keycloak/realm-ccwis.json"
  source = "${local.realm_dir}/realm-ccwis.json"
  etag   = filemd5("${local.realm_dir}/realm-ccwis.json")
}

resource "aws_s3_object" "theme" {
  for_each = fileset("${local.realm_dir}/themes/ccwis", "**")
  bucket   = aws_s3_bucket.deploy.id
  key      = "host/keycloak/themes/ccwis/${each.value}"
  source   = "${local.realm_dir}/themes/ccwis/${each.value}"
  etag     = filemd5("${local.realm_dir}/themes/ccwis/${each.value}")
}

# ---------------------------------------------------------------------------------------------
# Container images: immutable tags, scan on push, keep the last 15.
# ---------------------------------------------------------------------------------------------
resource "aws_ecr_repository" "app" {
  for_each             = toset(["api", "worker", "web", "portal-api", "portal"])
  name                 = "${var.name}/${each.key}"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = true
  image_scanning_configuration { scan_on_push = true }
  tags = local.tags
}

resource "aws_ecr_lifecycle_policy" "app" {
  for_each   = aws_ecr_repository.app
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 15 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 15 }
      action       = { type = "expire" }
    }]
  })
}

# ---------------------------------------------------------------------------------------------
# Parameters the host and the pipeline read. Public values as String; the origin header as
# SecureString. The host adds its generated secrets under /<name>/secrets/ itself.
# ---------------------------------------------------------------------------------------------
resource "random_password" "origin_verify" {
  length  = 40
  special = false
}

resource "aws_ssm_parameter" "public" {
  for_each = merge({
    "registry"         = "${data.aws_caller_identity.current.account_id}.dkr.ecr.${var.region}.amazonaws.com/${var.name}"
    "documents-bucket" = aws_s3_bucket.documents.id
    "deploy-bucket"    = aws_s3_bucket.deploy.id
  }, { for k, b in aws_s3_bucket.audit : "audit-bucket" => b.id })
  name  = "/${var.name}/${each.key}"
  type  = "String"
  value = each.value
  tags  = local.tags
}

# Read by deploy.sh, not at first boot (CloudFront needs the host's address first).
resource "aws_ssm_parameter" "public_url" {
  name  = "/${var.name}/public-url"
  type  = "String"
  value = "https://${aws_cloudfront_distribution.this.domain_name}"
  tags  = local.tags
}

resource "aws_ssm_parameter" "image_tag" {
  name  = "/${var.name}/image-tag"
  type  = "String"
  value = "none"
  tags  = local.tags
  # The pipeline sets the tag it deploys.
  lifecycle { ignore_changes = [value] }
}

resource "aws_ssm_parameter" "origin_verify" {
  name  = "/${var.name}/origin-verify"
  type  = "SecureString"
  value = random_password.origin_verify.result
  tags  = local.tags
}

# ---------------------------------------------------------------------------------------------
# The host: Amazon Linux 2023, IMDSv2 only (hop limit 2 so containers get the instance role),
# encrypted disk, Session Manager instead of SSH.
# ---------------------------------------------------------------------------------------------
data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_iam_role" "host" {
  name_prefix = "${var.name}-host-"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy_attachment" "host_managed" {
  for_each = toset([
    "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore",
    "arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryReadOnly",
  ])
  role       = aws_iam_role.host.name
  policy_arn = each.value
}

resource "aws_iam_role_policy" "host" {
  name = "ccwis-host"
  role = aws_iam_role.host.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        Sid      = "Documents"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:ListBucket"]
        Resource = [aws_s3_bucket.documents.arn, "${aws_s3_bucket.documents.arn}/*"]
      },
      {
        Sid      = "DataKey"
        Effect   = "Allow"
        Action   = ["kms:Decrypt", "kms:GenerateDataKey"]
        Resource = aws_kms_key.data.arn
      },
      {
        Sid      = "HostFiles"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:ListBucket"]
        Resource = [aws_s3_bucket.deploy.arn, "${aws_s3_bucket.deploy.arn}/host/*"]
      },
      {
        Sid      = "Parameters"
        Effect   = "Allow"
        Action   = ["ssm:GetParameter", "ssm:PutParameter"]
        Resource = "arn:aws:ssm:${var.region}:${data.aws_caller_identity.current.account_id}:parameter/${var.name}/*"
      },
      ], [
      # Increment 136: the audit export writes new objects with their lock; it never deletes.
      for k, b in aws_s3_bucket.audit : {
        Sid      = "AuditExport"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:PutObjectRetention"]
        Resource = "${b.arn}/*"
      }
    ])
  })
}

resource "aws_iam_instance_profile" "host" {
  name_prefix = "${var.name}-host-"
  role        = aws_iam_role.host.name
}

resource "aws_instance" "host" {
  ami                    = data.aws_ssm_parameter.al2023.value
  instance_type          = var.instance_type
  subnet_id              = aws_subnet.public.id
  vpc_security_group_ids = [aws_security_group.host.id]
  iam_instance_profile   = aws_iam_instance_profile.host.name
  monitoring             = false

  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 2
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = var.disk_gb
    encrypted   = true
    tags        = merge(local.tags, { "ccwis:snapshot" = "daily" })
  }

  user_data = templatefile("${path.module}/../../../dev-host/bootstrap.sh", {
    region          = var.region
    prefix          = var.name
    compose_version = var.compose_version
  })
  user_data_replace_on_change = false

  tags = merge(local.tags, { Name = var.name })

  depends_on = [aws_s3_object.host_files, aws_ssm_parameter.public, aws_ssm_parameter.origin_verify]

  # A new AMI does not replace the running host; rebuild it deliberately.
  lifecycle { ignore_changes = [ami] }
}

# A fixed public address so the CloudFront origin survives stop and start.
resource "aws_eip" "host" {
  instance = aws_instance.host.id
  domain   = "vpc"
  tags     = local.tags
}

# ---------------------------------------------------------------------------------------------
# CloudFront: the environment's HTTPS address (https://<id>.cloudfront.net). Nothing is cached:
# the app's pages and API answers are per user; bundles are small. The secret header proves the
# request came through this distribution.
# ---------------------------------------------------------------------------------------------
data "aws_cloudfront_cache_policy" "disabled" { name = "Managed-CachingDisabled" }
data "aws_cloudfront_origin_request_policy" "all_viewer_except_host" { name = "Managed-AllViewerExceptHostHeader" }
data "aws_cloudfront_response_headers_policy" "security" { name = "Managed-SecurityHeadersPolicy" }

# Reviewed exception (owner: platform team): no WAF on the dev distribution. Synthetic data only;
# the origin accepts only this distribution (prefix list and secret header); every page needs a
# sign-in. WAF adds about $6 a month; turn it on before any real data. Client environments have WAF.
#trivy:ignore:AVD-AWS-0011
resource "aws_cloudfront_distribution" "this" {
  enabled     = true
  comment     = "${var.name} (synthetic data only)"
  price_class = "PriceClass_100"

  origin {
    origin_id   = "host"
    domain_name = aws_eip.host.public_dns
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "http-only"
      origin_ssl_protocols   = ["TLSv1.2"]
      origin_read_timeout    = 60
    }
    custom_header {
      name  = "X-Origin-Verify"
      value = random_password.origin_verify.result
    }
  }

  default_cache_behavior {
    target_origin_id           = "host"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id   = data.aws_cloudfront_origin_request_policy.all_viewer_except_host.id
    response_headers_policy_id = data.aws_cloudfront_response_headers_policy.security.id
  }

  restrictions {
    geo_restriction {
      restriction_type = length(var.allowed_countries) == 0 ? "none" : "whitelist"
      locations        = var.allowed_countries
    }
  }

  viewer_certificate { cloudfront_default_certificate = true }

  tags = local.tags
}

# ---------------------------------------------------------------------------------------------
# Backups: a daily snapshot of the disk, kept for seven days.
# ---------------------------------------------------------------------------------------------
resource "aws_iam_role" "dlm" {
  name_prefix = "${var.name}-dlm-"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "dlm.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy_attachment" "dlm" {
  role       = aws_iam_role.dlm.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSDataLifecycleManagerServiceRole"
}

resource "aws_dlm_lifecycle_policy" "daily" {
  description        = "${var.name} daily disk snapshot"
  execution_role_arn = aws_iam_role.dlm.arn
  state              = "ENABLED"
  policy_details {
    resource_types = ["VOLUME"]
    target_tags    = { "ccwis:snapshot" = "daily" }
    schedule {
      name      = "daily"
      copy_tags = true
      create_rule {
        interval      = 24
        interval_unit = "HOURS"
        times         = ["06:00"]
      }
      retain_rule { count = 7 }
    }
  }
  tags = local.tags
}

# ---------------------------------------------------------------------------------------------
# Cost guard: a monthly budget alarm, and an optional sleep schedule (weekdays only).
# ---------------------------------------------------------------------------------------------
resource "aws_budgets_budget" "monthly" {
  name         = "${var.name}-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # No alarms until someone is named to receive them.
  dynamic "notification" {
    for_each = length(var.budget_emails) == 0 ? {} : { actual = "ACTUAL", forecast = "FORECASTED" }
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.key == "actual" ? 80 : 100
      threshold_type             = "PERCENTAGE"
      notification_type          = notification.value
      subscriber_email_addresses = var.budget_emails
    }
  }
}

resource "aws_iam_role" "scheduler" {
  count       = var.sleep_schedule == null ? 0 : 1
  name_prefix = "${var.name}-sleep-"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "scheduler.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy" "scheduler" {
  count = var.sleep_schedule == null ? 0 : 1
  name  = "start-stop-host"
  role  = aws_iam_role.scheduler[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["ec2:StartInstances", "ec2:StopInstances"]
      Resource = aws_instance.host.arn
    }]
  })
}

resource "aws_scheduler_schedule" "power" {
  for_each = var.sleep_schedule == null ? {} : {
    start = { cron = var.sleep_schedule.start_cron, action = "startInstances" }
    stop  = { cron = var.sleep_schedule.stop_cron, action = "stopInstances" }
  }
  name                         = "${var.name}-${each.key}"
  schedule_expression          = "cron(${each.value.cron})"
  schedule_expression_timezone = var.sleep_schedule.timezone
  flexible_time_window { mode = "OFF" }
  target {
    arn      = "arn:aws:scheduler:::aws-sdk:ec2:${each.value.action}"
    role_arn = aws_iam_role.scheduler[0].arn
    input    = jsonencode({ InstanceIds = [aws_instance.host.id] })
  }
}
