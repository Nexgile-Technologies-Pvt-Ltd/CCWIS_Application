# Keyless CI deployments for the dev host (engineering-standard §7.2). Bitbucket Pipelines presents
# an OIDC token; this role trusts only this repository's pipelines and may only push images, set the
# image tag and run the deploy script on this host through Systems Manager.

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
    sid       = "ImageTag"
    actions   = ["ssm:PutParameter", "ssm:GetParameter"]
    resources = [aws_ssm_parameter.image_tag.arn]
  }
  statement {
    sid     = "RunDeployOnHost"
    actions = ["ssm:SendCommand"]
    resources = [
      aws_instance.host.arn,
      "arn:aws:ssm:${var.region}::document/AWS-RunShellScript",
    ]
  }
  statement {
    sid       = "ReadCommandResult"
    actions   = ["ssm:GetCommandInvocation", "ssm:ListCommandInvocations"]
    resources = ["*"]
  }
  statement {
    sid       = "DataKey"
    actions   = ["kms:GenerateDataKey", "kms:Decrypt"]
    resources = [aws_kms_key.data.arn]
  }
  statement {
    sid       = "HostFiles"
    actions   = ["s3:PutObject", "s3:DeleteObject", "s3:ListBucket"]
    resources = [aws_s3_bucket.deploy.arn, "${aws_s3_bucket.deploy.arn}/host/*"]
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
