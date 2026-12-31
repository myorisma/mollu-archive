# The production environment (docs/spec.md 9.3, the private operations guide).
#
#   terraform -chdir=infra/terraform/prod init -backend-config=backend.hcl
#   terraform -chdir=infra/terraform/prod plan
#   terraform -chdir=infra/terraform/prod apply

terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    # Packs the asset CDN cut-off function (cdn-cutoff.tf).
    archive = {
      source  = "hashicorp/archive"
      version = "= 2.8.1"
    }
  }
  # Settings come from backend.hcl (made by infra/terraform/bootstrap).
  backend "s3" {}
}

provider "aws" {
  region = var.region
  default_tags {
    tags = local.default_tags
  }
}

# CloudFront takes ACM certificates from us-east-1 only (the asset CDN's certificate, assets.tf).
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = local.default_tags
  }
}

data "aws_caller_identity" "current" {}
data "aws_partition" "current" {}

locals {
  # Shared by both providers.
  default_tags = {
    Project     = "mollu-archive"
    Environment = "prod"
    ManagedBy   = "terraform"
  }
  name       = "mollu-prod"
  account_id = data.aws_caller_identity.current.account_id
  partition  = data.aws_partition.current.partition
  # Parameter Store values cannot be empty, so "none" stands for "not set".
  domain_param     = var.domain_name != "" ? var.domain_name : "none"
  acme_email_param = var.acme_email != "" ? var.acme_email : "none"
}
