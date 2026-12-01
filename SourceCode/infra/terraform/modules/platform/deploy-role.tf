# Keyless CI deployments (engineering-standard §7.2: no long-lived keys anywhere). Bitbucket
# Pipelines presents an OIDC token; this role trusts only this repository's pipelines and may only
# push images and describe the cluster. Kubernetes permissions are granted inside the cluster.

resource "aws_iam_openid_connect_provider" "bitbucket" {
  count           = var.bitbucket_oidc == null ? 0 : 1
  url             = var.bitbucket_oidc.issuer_url
  client_id_list  = [var.bitbucket_oidc.audience]
  thumbprint_list = [var.bitbucket_oidc.thumbprint]
  tags            = local.tags
}

data "aws_iam_policy_document" "deploy_trust" {
  count = var.bitbucket_oidc == null ? 0 : 1

  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.bitbucket[0].arn]
    }
    condition {
      test     = "StringEquals"
      variable = "${trimprefix(var.bitbucket_oidc.issuer_url, "https://")}:aud"
      values   = [var.bitbucket_oidc.audience]
    }
    condition {
      test     = "StringLike"
      variable = "${trimprefix(var.bitbucket_oidc.issuer_url, "https://")}:sub"
      values   = ["${var.bitbucket_oidc.repository_uuid}:*"]
    }
  }
}

data "aws_iam_policy_document" "deploy" {
  statement {
    sid       = "EcrAuth"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }
  statement {
    sid = "EcrPush"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:CompleteLayerUpload",
      "ecr:InitiateLayerUpload",
      "ecr:PutImage",
      "ecr:UploadLayerPart",
      "ecr:BatchGetImage",
    ]
    resources = [for r in aws_ecr_repository.app : r.arn]
  }
  statement {
    sid       = "EksDescribe"
    actions   = ["eks:DescribeCluster"]
    resources = [module.eks.cluster_arn]
  }
}

resource "aws_iam_role" "deploy" {
  count                = var.bitbucket_oidc == null ? 0 : 1
  name                 = "${var.name}-ci-deploy"
  assume_role_policy   = data.aws_iam_policy_document.deploy_trust[0].json
  max_session_duration = 3600
  tags                 = local.tags
}

resource "aws_iam_role_policy" "deploy" {
  count  = var.bitbucket_oidc == null ? 0 : 1
  name   = "deploy"
  role   = aws_iam_role.deploy[0].id
  policy = data.aws_iam_policy_document.deploy.json
}
