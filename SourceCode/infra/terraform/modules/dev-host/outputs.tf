output "url" {
  description = "The environment's address."
  value       = "https://${aws_cloudfront_distribution.this.domain_name}"
}

output "instance_id" {
  description = "For Session Manager (aws ssm start-session --target …)."
  value       = aws_instance.host.id
}

output "registry" {
  value = "${data.aws_caller_identity.current.account_id}.dkr.ecr.${var.region}.amazonaws.com/${var.name}"
}

output "deploy_role_arn" {
  value = var.bitbucket_oidc == null ? null : aws_iam_role.deploy[0].arn
}

output "audit_bucket" {
  description = "The audit export bucket (Object Lock); null until audit_export_enabled (production)."
  value       = try(aws_s3_bucket.audit["audit"].id, null)
}
