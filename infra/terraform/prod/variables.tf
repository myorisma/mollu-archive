variable "region" {
  type    = string
  default = "ap-northeast-2"
}

variable "instance_type" {
  description = "t4g.small until the memory is measured, then t4g.micro if it fits (spec 9.3)."
  type        = string
  default     = "t4g.small"
}

variable "root_volume_gb" {
  description = "Root disk. PostgreSQL lives on it too."
  type        = number
  default     = 20
}

variable "domain_name" {
  description = "Apex domain, e.g. example.com. Empty until it is bought: then no DNS zone is made and Caddy serves plain http on the IP."
  type        = string
  default     = ""
}

variable "acme_email" {
  description = "Optional mail address for Let's Encrypt expiry notices."
  type        = string
  default     = ""
}

variable "alert_email" {
  description = "Where alarm and budget mails go. AWS sends a confirmation mail first."
  type        = string
}

variable "monthly_budget_usd" {
  description = "Budget alerts fire at 70% actual and 100% forecast."
  type        = number
  default     = 22
}

variable "asset_alarm_requests_per_hour" {
  description = "Asset CDN requests in one hour that raise an alarm. 200,000 is about 2% of the free 10M a month in one hour; a cold page load is about 281 icons."
  type        = number
  default     = 200000
}

variable "asset_alarm_gb_per_day" {
  description = "Asset CDN bytes sent in one day, in GB (10^9 bytes), that raise an alarm. 30 is roughly the pace that would use the free 1 TB in a month."
  type        = number
  default     = 30
}

variable "github_oidc_subject_prefix" {
  description = <<-EOT
    Start of the "sub" claim in GitHub's OIDC token for this repository. The repository uses
    GitHub's immutable subject format (owner and repository with their numeric IDs), so a renamed
    or re-created repository of the same name cannot deploy. Read it with:
      gh api repos/OWNER/REPO/actions/oidc/customization/sub   (field sub_claim_prefix)
    Format: repo:<owner>@<owner-id>/<repo>@<repo-id>. No default: set it in terraform.tfvars.
  EOT
  type        = string
}
