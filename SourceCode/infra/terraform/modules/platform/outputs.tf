output "vpc_id" {
  value = module.vpc.vpc_id
}

output "cluster_name" {
  value = module.eks.cluster_name
}

output "cluster_endpoint" {
  value = module.eks.cluster_endpoint
}

output "db_endpoint" {
  value = module.db.db_instance_endpoint
}

output "db_master_secret_arn" {
  description = "Secrets Manager secret holding the RDS-managed master password (never in state)."
  value       = module.db.db_instance_master_user_secret_arn
}

output "documents_bucket" {
  value = module.documents.s3_bucket_id
}

output "ecr_repositories" {
  value = { for k, r in aws_ecr_repository.app : k => r.repository_url }
}

output "deploy_role_arn" {
  value = try(aws_iam_role.deploy[0].arn, null)
}

output "kms_data_key_arn" {
  value = aws_kms_key.data.arn
}
