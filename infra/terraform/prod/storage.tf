# Release bundles for the deploy, and database backups. The asset bucket and its CDN are in
# assets.tf; its access block, ownership and encryption come from the for_each below.

locals {
  buckets = {
    artifacts = "mollu-archive-artifacts-${local.account_id}"
    backups   = "mollu-archive-backups-${local.account_id}"
    assets    = "mollu-archive-assets-${local.account_id}"
  }
}

resource "aws_s3_bucket" "artifacts" {
  bucket = local.buckets.artifacts
}

resource "aws_s3_bucket" "backups" {
  bucket = local.buckets.backups
  lifecycle {
    prevent_destroy = true
  }
}

locals {
  bucket_ids = {
    artifacts = aws_s3_bucket.artifacts.id
    backups   = aws_s3_bucket.backups.id
    assets    = aws_s3_bucket.assets.id
  }
}

resource "aws_s3_bucket_public_access_block" "all" {
  for_each                = local.bucket_ids
  bucket                  = each.value
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "all" {
  for_each = local.bucket_ids
  bucket   = each.value
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "all" {
  for_each = local.bucket_ids
  bucket   = each.value
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# Plain http requests are refused. A bucket has only one policy, so the asset bucket carries this
# rule in its own policy next to CloudFront's read access (assets.tf).
resource "aws_s3_bucket_policy" "tls_only" {
  for_each = { for k, v in local.bucket_ids : k => v if k != "assets" }
  bucket   = each.value
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "DenyInsecureTransport"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource = [
        "arn:${local.partition}:s3:::${each.value}",
        "arn:${local.partition}:s3:::${each.value}/*",
      ]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
  depends_on = [aws_s3_bucket_public_access_block.all]
}

# Bundles are only needed while they are deployed; the server keeps its last five.
resource "aws_s3_bucket_lifecycle_configuration" "artifacts" {
  bucket = aws_s3_bucket.artifacts.id
  rule {
    id     = "old-releases"
    status = "Enabled"
    filter {
      prefix = "releases/"
    }
    expiration {
      days = 30
    }
  }
  rule {
    id     = "abort-uploads"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}

# Versioning: an overwritten or deleted backup stays recoverable for a while.
resource "aws_s3_bucket_versioning" "backups" {
  bucket = aws_s3_bucket.backups.id
  versioning_configuration {
    status = "Enabled"
  }
}

# Retention (spec 14, item 52): daily 8 days, weekly 35, monthly 190; replaced versions 7 days.
resource "aws_s3_bucket_lifecycle_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id

  dynamic "rule" {
    for_each = { daily = 8, weekly = 35, monthly = 190 }
    content {
      id     = "${rule.key}-backups"
      status = "Enabled"
      filter {
        prefix = "${rule.key}/"
      }
      expiration {
        days = rule.value
      }
    }
  }

  rule {
    id     = "replaced-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 7
    }
    expiration {
      expired_object_delete_marker = true
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }

  depends_on = [aws_s3_bucket_versioning.backups]
}

# Settings the server reads at install time (infra/server/install.sh). Not secrets.
# The ASSETS_ values are always set, with or without a domain (assets.tf). ASSETS_SERVED_BY says
# whether the instance serves assets.<domain> (server, while var.assets_origin is server or both)
# or not (cloudfront); ASSETS_SERVED_PREFIXES is what it mirrors and serves then.
# ASSETS_DISTRIBUTION_ID is the distribution the card picture worker invalidates, "none" without one.
resource "aws_ssm_parameter" "config" {
  for_each = {
    DOMAIN                 = local.domain_param
    ACME_EMAIL             = local.acme_email_param
    BACKUP_BUCKET          = aws_s3_bucket.backups.bucket
    ASSETS_BUCKET          = aws_s3_bucket.assets.bucket
    ASSETS_BASE_URL        = local.assets_base_url
    ASSETS_SERVED_BY       = local.dns_cdn ? "cloudfront" : "server"
    ASSETS_SERVED_PREFIXES = local.asset_served_prefixes_param
    ASSETS_DISTRIBUTION_ID = coalesce(one(aws_cloudfront_distribution.assets[*].id), "none")
  }
  name  = "/mollu/prod/config/${each.key}"
  type  = "String"
  value = each.value
}
