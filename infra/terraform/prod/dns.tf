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

# --- Asset CDN (assets.tf) -----------------------------------------------------------------------

# A CA follows the parent name's CAA when a name has none, so without this record ACM could not
# issue the assets certificate. Only Amazon may issue for this name. No issuewild: no wildcard
# certificate. Kept for renewals.
resource "aws_route53_record" "assets_caa" {
  count   = var.domain_name != "" ? 1 : 0
  zone_id = aws_route53_zone.main[0].zone_id
  name    = local.assets_host
  type    = "CAA"
  ttl     = 3600
  records = ["0 issue \"amazon.com\""]
}

# IPv6 is on in the distribution, so both A and AAAA aliases.
resource "aws_route53_record" "assets_a" {
  count   = var.domain_name != "" ? 1 : 0
  zone_id = aws_route53_zone.main[0].zone_id
  name    = local.assets_host
  type    = "A"
  alias {
    name                   = aws_cloudfront_distribution.assets.domain_name
    zone_id                = aws_cloudfront_distribution.assets.hosted_zone_id
    evaluate_target_health = false
  }
}

resource "aws_route53_record" "assets_aaaa" {
  count   = var.domain_name != "" ? 1 : 0
  zone_id = aws_route53_zone.main[0].zone_id
  name    = local.assets_host
  type    = "AAAA"
  alias {
    name                   = aws_cloudfront_distribution.assets.domain_name
    zone_id                = aws_cloudfront_distribution.assets.hosted_zone_id
    evaluate_target_health = false
  }
}
