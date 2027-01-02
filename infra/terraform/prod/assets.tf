# Asset CDN: one private bucket for every kind of asset, served at assets.<domain>. Kinds are split
# by key prefix (students/icon/, students/collection/, students/portrait/, ui/terrain/, ui/type/,
# ui/class/, ui/sprite/, ui/coming-soon/, ui/gacha/, ui/gift-grade/, ui/icons/terrain-aptitude/, brand/, bosses/banner/, bosses/banner-insane/, bosses/lobby-bg/, bosses/portrait/,
# events/banner/, events/enter/, events/main/, events/logo/, events/key-art/, events/treasure/, ost/cover/, multi-floor-raids/,
# enemies/drill/, ui/timeattack-rules/, ui/arena-maps/, stories/main-volume/, stories/main-chapter/, ui/school/, students/weapon/,
# students/skill-icon/, items/equipment/, items/gear/, items/gift/, coupons/picture/, ui/stack-help/, items/currency/, items/reward/, ui/raid-grade/, bosses/skill-icon/,
# enemies/icon/, recruitment/pickup/, user/card-pictures/), and only the prefixes the screen uses are
# served (local.asset_served_prefixes). Every key carries a content hash and is never rewritten, so
# objects are cached for a year. Card pictures (user/card-pictures/) are the exception: members
# upload them, their keys are random, and they are cached for a day (the objects' own Cache-Control).
#
# var.assets_origin picks who serves them:
# - cloudfront: CloudFront through Origin Access Control. The certificate, its validation and the
#   CAA and alias records (dns.tf) are made only once the domain is set; without a domain the
#   distribution answers on its own *.cloudfront.net name and ASSETS_BASE_URL points there.
# - server: Caddy on the instance (infra/server/Caddyfile.assets) from a mirror of the served
#   prefixes; no distribution, and assets.<domain> points at the instance. A stopgap while
#   CloudFront cannot be used.
# - both: as server, plus the distribution, so that it can be tried before DNS moves to it.
# The bucket, its policy and the asset URLs are the same in every state.

locals {
  assets_host = var.domain_name != "" ? "assets.${var.domain_name}" : ""

  # Whether the distribution exists, and whether DNS points at it.
  cdn     = var.assets_origin != "server"
  dns_cdn = var.assets_origin == "cloudfront"

  # Base of every asset URL (imageUrl = base + key). Goes to Parameter Store (storage.tf).
  assets_base_url = (var.domain_name != ""
    ? "https://${local.assets_host}/"
    : "https://${one(aws_cloudfront_distribution.assets[*].domain_name)}/"
  )

  # The site's own origin, the one page that may read assets with CORS (the response headers
  # policy below). The same value as MOLLU_SITE_URL (outputs.tf).
  site_origin = var.domain_name != "" ? "https://${var.domain_name}" : "http://${aws_eip.app.public_ip}"

  # Prefixes the server may write, read, delete and list (iam.tf). One line per asset kind, in
  # step with AssetPrefixes in the server code. errors/ is not here: only Terraform writes it.
  asset_writer_prefixes = [
    "students/icon/",
    "students/collection/",
    "students/portrait/",
    "ui/terrain/",
    "ui/type/",
    # Written only by the card picture worker and clean-card-pictures (both mollu-copy); the web unit
    # has no role at all (its IMDS block).
    "user/card-pictures/",
  ]

  # Prefixes the server may read, list and add to, but never delete from (iam.tf): the official picture
  # upload step (upload-official-pictures, mollu-copy) puts a checked picture under a new key and never
  # removes one. A person still uploads here too (coupon-picture, by hand). The role cannot delete them;
  # an object it overwrites stays 30 days in the bucket's versions.
  asset_put_only_prefixes = [
    "coupons/picture/",
    "events/key-art/",
    "ost/cover/",
    "stories/main-chapter/",
  ]

  # Prefixes the server may only read and list (iam.tf): a person uploads these from a local
  # folder, and the server only records what it finds (fill-class-images, fill-ui-sprites,
  # fill-boss-banners, fill-boss-insane, fill-boss-lobby-bg, fill-event-banners, fill-event-enter,
  # fill-event-main, fill-event-logo, fill-raid-pictures, fill-detail-pictures; ui/stack-help/,
  # items/currency/ and ui/raid-grade/ by hand, one file at a time after the user's OK; items/reward/
  # (keys items/reward/<kind>/<id>-<hash>.webp), bosses/skill-icon/, enemies/icon/
  # and recruitment/pickup/ by upload commands after the user's OK on the list; spec 11.1).
  asset_read_only_prefixes = [
    "ui/class/",
    "ui/sprite/",
    "ui/coming-soon/",
    "ui/gacha/",
    "ui/gift-grade/",
    "ui/icons/terrain-aptitude/",
    "brand/",
    "bosses/banner/",
    "bosses/banner-insane/",
    "bosses/lobby-bg/",
    "bosses/portrait/",
    "events/banner/",
    "events/enter/",
    "events/main/",
    "events/logo/",
    "events/treasure/",
    "multi-floor-raids/",
    "enemies/drill/",
    "ui/timeattack-rules/",
    "ui/arena-maps/",
    "stories/main-volume/",
    "ui/school/",
    "students/weapon/",
    "students/skill-icon/",
    "items/equipment/",
    "items/gear/",
    "items/gift/",
    "ui/stack-help/",
    "items/currency/",
    "items/reward/",
    "ui/raid-grade/",
    "bosses/skill-icon/",
    "enemies/icon/",
    "recruitment/pickup/",
  ]

  # Prefixes CloudFront may read (the bucket policy below), that is, what has a public address.
  # students/collection/ is served for the shared student portrait and students/portrait/ for the
  # full body on the student detail (spec 11.1). errors/ holds the CDN's own 404 body and must stay.
  # A kind the screen is to use gets a line here, after the spec says so, and in $servedPrefixes of
  # infra/scripts/takedown-assets.ps1.
  asset_served_prefixes = [
    "students/icon/",
    "students/collection/",
    "students/portrait/",
    "ui/terrain/",
    "ui/type/",
    "ui/class/",
    "ui/sprite/",
    "ui/coming-soon/",
    "ui/gacha/",
    "ui/gift-grade/",
    "ui/icons/terrain-aptitude/",
    "brand/",
    "bosses/banner/",
    "bosses/banner-insane/",
    "bosses/lobby-bg/",
    "bosses/portrait/",
    "events/banner/",
    "events/enter/",
    "events/main/",
    "events/logo/",
    "events/key-art/",
    "events/treasure/",
    "ost/cover/",
    "multi-floor-raids/",
    "enemies/drill/",
    "ui/timeattack-rules/",
    "ui/arena-maps/",
    "stories/main-volume/",
    "stories/main-chapter/",
    "ui/school/",
    "students/weapon/",
    "students/skill-icon/",
    "items/equipment/",
    "items/gear/",
    "items/gift/",
    "coupons/picture/",
    "ui/stack-help/",
    "items/currency/",
    "items/reward/",
    "ui/raid-grade/",
    "bosses/skill-icon/",
    "enemies/icon/",
    "recruitment/pickup/",
    "user/card-pictures/",
    "errors/",
  ]

  # The served prefixes without errors/, for the server (ASSETS_SERVED_PREFIXES in storage.tf):
  # the mirror copies these and Caddy answers only under them.
  asset_served_prefixes_param = join(",", [for p in local.asset_served_prefixes : p if p != "errors/"])
}

# --- Bucket --------------------------------------------------------------------------------------

# Public access block, BucketOwnerEnforced (needed for OAC) and SSE-S3 come from the for_each in
# storage.tf. SSE-S3, not KMS: KMS would need CloudFront in the key policy and gains nothing for
# public pictures. No website hosting: OAC does not work with website endpoints.
resource "aws_s3_bucket" "assets" {
  bucket = local.buckets.assets
  # Losing it breaks every picture on the site.
  lifecycle {
    prevent_destroy = true
  }
}

# Versioning: an overwritten or deleted asset stays recoverable, even after a misuse of the
# server's role.
resource "aws_s3_bucket_versioning" "assets" {
  bucket = aws_s3_bucket.assets.id
  versioning_configuration {
    status = "Enabled"
  }
}

# Replaced versions are kept 30 days: time to notice a bad write.
resource "aws_s3_bucket_lifecycle_configuration" "assets" {
  bucket = aws_s3_bucket.assets.id

  rule {
    id     = "replaced-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 30
    }
    expiration {
      expired_object_delete_marker = true
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }

  # Card pictures a member removed should not linger: their old versions go after a day, not 30.
  # Where two rules overlap, the earlier expiration wins.
  rule {
    id     = "card-pictures-replaced-versions"
    status = "Enabled"
    filter {
      prefix = "user/card-pictures/"
    }
    noncurrent_version_expiration {
      noncurrent_days = 1
    }
    expiration {
      expired_object_delete_marker = true
    }
  }

  depends_on = [aws_s3_bucket_versioning.assets]
}

# A bucket has only one policy, so this one holds both the http deny (storage.tf's tls_only does
# it for the other buckets) and, while the distribution exists, CloudFront's read access, bound to
# it. Always made, so that the http deny stays in every state of var.assets_origin.
# CloudFront reads the served prefixes only (local.asset_served_prefixes) and gets no
# s3:ListBucket: a missing key, and any key outside those prefixes, answers 403 (turned into 404
# below) and the root lists nothing. No s3:GetObjectVersion either, so it reads current versions
# only.
resource "aws_s3_bucket_policy" "assets" {
  bucket = aws_s3_bucket.assets.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      {
        Sid       = "DenyInsecureTransport"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource = [
          aws_s3_bucket.assets.arn,
          "${aws_s3_bucket.assets.arn}/*",
        ]
        Condition = { Bool = { "aws:SecureTransport" = "false" } }
      },
      ], [for arn in aws_cloudfront_distribution.assets[*].arn : {
        Sid       = "AllowCloudFrontServicePrincipalReadOnly"
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource  = [for p in local.asset_served_prefixes : "${aws_s3_bucket.assets.arn}/${p}*"]
        Condition = { StringEquals = { "AWS:SourceArn" = arn } }
    }])
  })
  depends_on = [aws_s3_bucket_public_access_block.all]
}

# Body of the 404 answer (custom_error_response below). A hand-written line, not game material.
resource "aws_s3_object" "not_found" {
  bucket        = aws_s3_bucket.assets.id
  key           = "errors/not-found.txt"
  content       = "Not found: there is no asset at this address.\n"
  content_type  = "text/plain"
  cache_control = "max-age=300"
}

# --- CloudFront ----------------------------------------------------------------------------------

# always: CloudFront signs every request to S3, over HTTPS.
resource "aws_cloudfront_origin_access_control" "assets" {
  name                              = "${local.name}-assets"
  description                       = "CloudFront reads the asset bucket"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

# No query strings, cookies or headers in the cache key; up to a year, so the objects' own
# max-age=31536000 holds. Looked up by name rather than by ID.
data "aws_cloudfront_cache_policy" "caching_optimized" {
  name = "Managed-CachingOptimized"
}

# Added to every answer, cached ones too.
# - X-Robots-Tag: assets are copyrighted game pictures, kept out of search even after the site
#   opens. Fixed here, unlike the app's switch.
# - CSP: an asset opened as a document runs nothing, and sandbox gives it an origin of its own.
#   Together with the server's allowed Content-Type per prefix.
# - Cross-Origin-Resource-Policy: same-site, only with a domain. Browsers then refuse to draw our
#   pictures inside other sites' pages (hotlinking), even when such a page sends no Referer.
#   assets.<domain> and <domain> are the same site, so our own pages are unaffected, and so are
#   opening an asset directly and server-side link previews. Requests still arrive and are billed,
#   and scripts ignore the header: the asset alarms in monitoring.tf watch for that. Without a
#   domain the app loads assets from the *.cloudfront.net name, another site, which it would block.
# - CORS for the site's own origin only (GET, HEAD, no credentials). The UI pictures (ui/terrain/,
#   ui/type/, ui/class/, ui/sprite/) are CSS masks, and browsers fetch mask-image in CORS mode: without
#   Access-Control-Allow-Origin they draw nothing. CloudFront adds the header at the edge, after
#   the cache, to an answer whose request has a matching Origin. So the cached object holds no
#   origin's header and the cache key stays the path; origin_override wins over S3 (it sends none).
#   <img> requests (student faces) send no Origin and get no CORS headers, as before.
resource "aws_cloudfront_response_headers_policy" "assets" {
  name    = "${local.name}-assets"
  comment = "noindex, nosniff, a CSP that runs nothing, CORS for the site and (with a domain) same-site CORP"

  cors_config {
    access_control_allow_credentials = false
    origin_override                  = true
    access_control_max_age_sec       = 86400

    access_control_allow_origins {
      items = [local.site_origin]
    }
    access_control_allow_methods {
      items = ["GET", "HEAD"]
    }
    access_control_allow_headers {
      items = ["*"]
    }
  }

  custom_headers_config {
    items {
      header   = "X-Robots-Tag"
      value    = "noindex"
      override = true
    }
    dynamic "items" {
      for_each = var.domain_name != "" ? ["same-site"] : []
      content {
        header   = "Cross-Origin-Resource-Policy"
        value    = items.value
        override = true
      }
    }
  }

  # S3 user metadata is internal bookkeeping; never pass it on to visitors as x-amz-meta-* headers.
  # Add any other metadata name the code starts writing to this list.
  remove_headers_config {
    items {
      header = "x-amz-meta-source"
    }
  }

  security_headers_config {
    content_type_options {
      override = true
    }
    content_security_policy {
      content_security_policy = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
      override                = true
    }
  }
}

# No default root object, no access logs (they hold visitors' IPs; spec 11.3).
# Against hotlinking and cost abuse there is CORP above and the asset alarms (monitoring.tf), and
# not these:
# - WAF: $5 a web ACL plus $1 a rule a month even with no abuse (about $7.30 per resource from
#   2027-02-01). A rate-based rule is the next step if the alarms show abuse (spec 9.3).
# - A Referer-checking CloudFront Function: a hotlinking page drops the Referer with
#   referrerpolicy="no-referrer", unless empty Referers are blocked, which breaks direct opens.
#   A blocked request is most likely still billed.
# - A flat-rate plan: Free covers only 1M requests and 100 GB a month, the custom response headers
#   policy above needs the Business tier, and accounts "using AWS Free Tier" can't subscribe.
# PriceClass_200 takes in the Korean and Japanese edges; 100 is only North America and Europe.
# Only while var.assets_origin is cloudfront or both. Refer to it as
# one(aws_cloudfront_distribution.assets[*].<attribute>).
# On when made. Afterwards Terraform keeps what it finds (ignore_changes): the cut-off
# (cdn-cutoff.tf) switches it off, and only a person switches it on again. The check below warns
# while it is off.
resource "aws_cloudfront_distribution" "assets" {
  count           = local.cdn ? 1 : 0
  enabled         = true
  comment         = "${local.name} assets"
  is_ipv6_enabled = true
  http_version    = "http2and3"
  price_class     = "PriceClass_200"
  aliases         = var.domain_name != "" ? [local.assets_host] : []

  origin {
    origin_id                = "assets-bucket"
    domain_name              = aws_s3_bucket.assets.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.assets.id
  }

  default_cache_behavior {
    target_origin_id           = "assets-bucket"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = data.aws_cloudfront_cache_policy.caching_optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.assets.id
    compress                   = true
  }

  # S3 answers 403 for a missing key (no s3:ListBucket) and for a key outside the served prefixes.
  # A changed response code needs a body path.
  custom_error_response {
    error_code            = 403
    response_code         = 404
    response_page_path    = "/${aws_s3_object.not_found.key}"
    error_caching_min_ttl = 60
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  # With a domain: the validated ACM certificate. Without: CloudFront's own certificate.
  viewer_certificate {
    cloudfront_default_certificate = var.domain_name == ""
    acm_certificate_arn            = var.domain_name != "" ? aws_acm_certificate_validation.assets[0].certificate_arn : null
    ssl_support_method             = var.domain_name != "" ? "sni-only" : null
    minimum_protocol_version       = var.domain_name != "" ? "TLSv1.2_2021" : null
  }

  lifecycle {
    ignore_changes = [enabled]
  }
}

check "assets_cdn_on" {
  assert {
    condition     = alltrue(aws_cloudfront_distribution.assets[*].enabled)
    error_message = "The asset CDN is switched off (the cut-off in cdn-cutoff.tf, or by hand): pictures fall back to text. Terraform does not switch it on; a person does, by the private operations guide."
  }
}

# --- Certificate (only with a domain) ------------------------------------------------------------

# DNS validated, in us-east-1. Nothing refers to the CAA record, so depends_on puts it first.
# create_before_destroy: when the name changes, the new certificate is made before the one the
# distribution still uses is deleted.
resource "aws_acm_certificate" "assets" {
  count             = var.domain_name != "" ? 1 : 0
  provider          = aws.us_east_1
  domain_name       = local.assets_host
  validation_method = "DNS"

  depends_on = [aws_route53_record.assets_caa]

  lifecycle {
    create_before_destroy = true
  }
}

# ACM renews the certificate on its own as long as this record stays. Empty without a domain.
resource "aws_route53_record" "assets_cert_validation" {
  for_each = {
    for dvo in flatten(aws_acm_certificate.assets[*].domain_validation_options) : dvo.domain_name => {
      name   = dvo.resource_record_name
      type   = dvo.resource_record_type
      record = dvo.resource_record_value
    }
  }
  zone_id = aws_route53_zone.main[0].zone_id
  name    = each.value.name
  type    = each.value.type
  ttl     = 300
  records = [each.value.record]
}

# Waits until the certificate is issued; the distribution uses it only after that.
resource "aws_acm_certificate_validation" "assets" {
  count                   = var.domain_name != "" ? 1 : 0
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.assets[0].arn
  validation_record_fqdns = [for r in aws_route53_record.assets_cert_validation : r.fqdn]
}
