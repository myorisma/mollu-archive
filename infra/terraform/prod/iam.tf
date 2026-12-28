# Least privilege for the server and for the GitHub deploy. No long-lived access keys anywhere.

# --- The server's role ---------------------------------------------------------------------------

resource "aws_iam_role" "app" {
  name = "${local.name}-instance"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_instance_profile" "app" {
  name = "${local.name}-instance"
  role = aws_iam_role.app.name
}

# Session Manager and Run Command.
resource "aws_iam_role_policy_attachment" "app_ssm" {
  role       = aws_iam_role.app.name
  policy_arn = "arn:${local.partition}:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

# Metrics and log shipping by the CloudWatch agent.
resource "aws_iam_role_policy_attachment" "app_cloudwatch" {
  role       = aws_iam_role.app.name
  policy_arn = "arn:${local.partition}:iam::aws:policy/CloudWatchAgentServerPolicy"
}

resource "aws_iam_role_policy" "app" {
  name = "mollu-app"
  role = aws_iam_role.app.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        Sid      = "ReadReleaseBundles"
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = "${aws_s3_bucket.artifacts.arn}/releases/*"
      },
      {
        # Write only: the server cannot read, list or delete backups, so a broken-in server
        # cannot wipe them. Versioning keeps an overwritten one.
        Sid    = "WriteBackups"
        Effect = "Allow"
        Action = "s3:PutObject"
        Resource = [
          "${aws_s3_bucket.backups.arn}/daily/*",
          "${aws_s3_bucket.backups.arn}/weekly/*",
          "${aws_s3_bucket.backups.arn}/monthly/*",
        ]
      },
      {
        # The asset copy writes, reads and deletes under its kinds' prefixes only
        # (local.asset_writer_prefixes). No s3:DeleteObjectVersion or s3:ListBucketVersions:
        # removing replaced versions is done by a person (takedown).
        Sid      = "WriteAssets"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]
        Resource = [for p in local.asset_writer_prefixes : "${aws_s3_bucket.assets.arn}/${p}*"]
      },
      {
        # The prefixes a person uploads from a local folder (local.asset_read_only_prefixes): read only.
        Sid      = "ReadUploadedAssets"
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = [for p in local.asset_read_only_prefixes : "${aws_s3_bucket.assets.arn}/${p}*"]
      },
      {
        # The official picture upload adds under these (local.asset_put_only_prefixes); no s3:DeleteObject,
        # so the role cannot delete here; an object it overwrites stays 30 days in the bucket's versions.
        Sid      = "PutOfficialPictures"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:GetObject"]
        Resource = [for p in local.asset_put_only_prefixes : "${aws_s3_bucket.assets.arn}/${p}*"]
      },
      {
        Sid      = "ListAssets"
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = aws_s3_bucket.assets.arn
        Condition = {
          StringLike = {
            "s3:prefix" = [for p in concat(local.asset_writer_prefixes, local.asset_put_only_prefixes, local.asset_read_only_prefixes) : "${p}*"]
          }
        }
      },
      {
        # AmazonSSMManagedInstanceCore allows GetParameter(s) on every parameter in the account.
        # This explicit deny wins over it: the server reads nothing outside /mollu/prod/. The
        # account itself holds only this service (spec 9.3), so this is a second fence.
        Sid    = "NoOtherSettings"
        Effect = "Deny"
        Action = [
          "ssm:GetParameter",
          "ssm:GetParameters",
          "ssm:GetParametersByPath",
          "ssm:GetParameterHistory",
        ]
        NotResource = [
          "arn:${local.partition}:ssm:${var.region}:${local.account_id}:parameter/mollu/prod",
          "arn:${local.partition}:ssm:${var.region}:${local.account_id}:parameter/mollu/prod/*",
        ]
      },
      {
        Sid    = "ReadSettings"
        Effect = "Allow"
        Action = ["ssm:GetParametersByPath", "ssm:GetParameters", "ssm:GetParameter"]
        Resource = [
          "arn:${local.partition}:ssm:${var.region}:${local.account_id}:parameter/mollu/prod",
          "arn:${local.partition}:ssm:${var.region}:${local.account_id}:parameter/mollu/prod/*",
        ]
      },
      ], [for arn in aws_cloudfront_distribution.assets[*].arn : {
        # The card picture worker drops a removed picture's two paths from the CDN. IAM cannot
        # narrow an invalidation below the distribution. Only while the distribution exists.
        Sid      = "InvalidateCardPictures"
        Effect   = "Allow"
        Action   = "cloudfront:CreateInvalidation"
        Resource = arn
    }])
  })
}

# --- GitHub Actions deploy (OIDC) ----------------------------------------------------------------

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

resource "aws_iam_role" "deploy" {
  name                 = "${local.name}-github-deploy"
  max_session_duration = 3600
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          # Only workflow runs on the main branch of this repository.
          "token.actions.githubusercontent.com:sub" = "${var.github_oidc_subject_prefix}:ref:refs/heads/main"
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "deploy" {
  name = "deploy"
  role = aws_iam_role.deploy.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "UploadBundle"
        Effect   = "Allow"
        Action   = "s3:PutObject"
        Resource = "${aws_s3_bucket.artifacts.arn}/releases/*"
      },
      {
        Sid    = "RunInstallOnTheServer"
        Effect = "Allow"
        Action = "ssm:SendCommand"
        Resource = [
          "arn:${local.partition}:ssm:${var.region}::document/AWS-RunShellScript",
          aws_instance.app.arn,
        ]
      },
      {
        # Reading a command's result cannot be limited to one resource.
        Sid      = "ReadCommandResult"
        Effect   = "Allow"
        Action   = ["ssm:GetCommandInvocation", "ssm:ListCommandInvocations"]
        Resource = "*"
      },
    ]
  })
}
