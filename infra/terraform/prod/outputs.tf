output "instance_id" {
  value = aws_instance.app.id
}

output "public_ip" {
  value = aws_eip.app.public_ip
}

output "artifacts_bucket" {
  value = aws_s3_bucket.artifacts.bucket
}

output "backups_bucket" {
  value = aws_s3_bucket.backups.bucket
}

# The asset CDN (assets.tf). The takedown script reads these.
output "assets_bucket" {
  value = aws_s3_bucket.assets.bucket
}

output "assets_distribution_id" {
  description = "Null while var.assets_origin is server: there is no distribution."
  value       = one(aws_cloudfront_distribution.assets[*].id)
}

output "assets_served_by" {
  description = "Who answers at assets.<domain>: server (Caddy on the instance) or cloudfront."
  value       = local.dns_cdn ? "cloudfront" : "server"
}

output "assets_base_url" {
  description = "Base of every asset URL: https://assets.<domain>/, or the distribution's own address without a domain."
  value       = local.assets_base_url
}

output "deploy_role_arn" {
  value = aws_iam_role.deploy.arn
}

output "name_servers" {
  description = "Put these into the registrar once the domain is set."
  value       = var.domain_name != "" ? aws_route53_zone.main[0].name_servers : []
}

output "github_variables" {
  description = "Repository variables for .github/workflows/deploy.yml (gh variable set NAME --body VALUE)."
  value = {
    AWS_REGION     = var.region
    MOLLU_SITE_URL = var.domain_name != "" ? "https://${var.domain_name}" : "http://${aws_eip.app.public_ip}"
    DEPLOY_ENABLED = "true"
  }
}

output "github_secrets" {
  description = "Repository secrets for .github/workflows/deploy.yml (gh secret set NAME --body VALUE). Secrets, so that the public Actions logs mask them."
  sensitive   = true
  value = {
    AWS_DEPLOY_ROLE_ARN   = aws_iam_role.deploy.arn
    MOLLU_INSTANCE_ID     = aws_instance.app.id
    MOLLU_ARTIFACT_BUCKET = aws_s3_bucket.artifacts.bucket
  }
}
