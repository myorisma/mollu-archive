# DNS in Route 53, made only once the domain is set (var.domain_name). After apply, put the
# zone's name servers (output name_servers) into the registrar.

resource "aws_route53_zone" "main" {
  count = var.domain_name != "" ? 1 : 0
  name  = var.domain_name
}

resource "aws_route53_record" "apex" {
  count   = var.domain_name != "" ? 1 : 0
  zone_id = aws_route53_zone.main[0].zone_id
  name    = var.domain_name
  type    = "A"
  ttl     = 300
  records = [aws_eip.app.public_ip]
}

# Only Let's Encrypt may issue certificates for the domain (Caddy's). The assets name has its own
# record below.
resource "aws_route53_record" "caa" {
  count   = var.domain_name != "" ? 1 : 0
  zone_id = aws_route53_zone.main[0].zone_id
  name    = var.domain_name
  type    = "CAA"
  ttl     = 3600
  records = ["0 issue \"letsencrypt.org\""]
}

# Search Console domain ownership, which the Google OAuth brand verification asks for (public by design).
resource "aws_route53_record" "google_verification" {
  count   = var.domain_name != "" ? 1 : 0
  zone_id = aws_route53_zone.main[0].zone_id
  name    = var.domain_name
  type    = "TXT"
  ttl     = 3600
  records = ["google-site-verification=XLfHqthe-v8msTBiSlkjFWKUekMx8NQY1hXBZqEZoyE"]
}

# --- Asset CDN (assets.tf) -----------------------------------------------------------------------

# A CA follows the parent name's CAA when a name has none, so without this record ACM could not
# issue the assets certificate. Amazon may issue for this name (kept for the ACM certificate's
# renewals), and Let's Encrypt too while the instance serves it (Caddy's certificate). No
# issuewild: no wildcard certificate.
resource "aws_route53_record" "assets_caa" {
  count   = var.domain_name != "" ? 1 : 0
  zone_id = aws_route53_zone.main[0].zone_id
  name    = local.assets_host
  type    = "CAA"
  ttl     = 3600
  records = local.dns_cdn ? ["0 issue \"amazon.com\""] : ["0 issue \"amazon.com\"", "0 issue \"letsencrypt.org\""]
}

# One record in every state (two resources for the same name and type would clash): an alias to
# the distribution when var.assets_origin is cloudfront, the instance's address otherwise. The
# bucket policy goes first, so the distribution can read before DNS points at it.
resource "aws_route53_record" "assets_a" {
  count   = var.domain_name != "" ? 1 : 0
  zone_id = aws_route53_zone.main[0].zone_id
  name    = local.assets_host
  type    = "A"
  ttl     = local.dns_cdn ? null : 300
  records = local.dns_cdn ? null : [aws_eip.app.public_ip]

  dynamic "alias" {
    for_each = local.dns_cdn ? [1] : []
    content {
      name                   = one(aws_cloudfront_distribution.assets[*].domain_name)
      zone_id                = one(aws_cloudfront_distribution.assets[*].hosted_zone_id)
      evaluate_target_health = false
    }
  }

  depends_on = [aws_s3_bucket_policy.assets]
}

# IPv6 is on in the distribution; the VPC has none, so no AAAA while the instance serves.
resource "aws_route53_record" "assets_aaaa" {
  count   = var.domain_name != "" && local.dns_cdn ? 1 : 0
  zone_id = aws_route53_zone.main[0].zone_id
  name    = local.assets_host
  type    = "AAAA"
  alias {
    name                   = one(aws_cloudfront_distribution.assets[*].domain_name)
    zone_id                = one(aws_cloudfront_distribution.assets[*].hosted_zone_id)
    evaluate_target_health = false
  }

  depends_on = [aws_s3_bucket_policy.assets]
}
