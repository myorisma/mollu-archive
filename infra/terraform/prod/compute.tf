# One EC2 instance runs the JAR, PostgreSQL and Caddy (spec 9.3). The database lives on the root
# disk, so the instance and its disk are guarded against deletion and snapshotted daily.

data "aws_ssm_parameter" "al2023_arm64" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64"
}

resource "aws_instance" "app" {
  ami                     = data.aws_ssm_parameter.al2023_arm64.value
  instance_type           = var.instance_type
  subnet_id               = aws_subnet.public["a"].id
  vpc_security_group_ids  = [aws_security_group.web.id]
  iam_instance_profile    = aws_iam_instance_profile.app.name
  monitoring              = false # detailed monitoring costs extra
  disable_api_termination = true

  # standard: the instance slows down when its CPU credits run out, instead of buying more.
  # unlimited (the default for T4g) bills the surplus.
  credit_specification {
    cpu_credits = "standard"
  }

  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required" # IMDSv2 only
    http_put_response_hop_limit = 1
  }

  root_block_device {
    volume_type           = "gp3"
    volume_size           = var.root_volume_gb
    encrypted             = true
    delete_on_termination = false
    tags = {
      Name   = "${local.name}-root"
      Backup = "daily" # picked up by the Data Lifecycle Manager policy below
    }
  }

  # First boot only. Everything else is done by infra/server/install.sh on each deploy.
  user_data = file("${path.module}/user-data.sh")

  tags = { Name = local.name }

  lifecycle {
    prevent_destroy = true
    # A newer AMI or a changed first-boot script must not replace the server and its database.
    ignore_changes = [ami, user_data]
  }
}

resource "aws_eip" "app" {
  domain   = "vpc"
  instance = aws_instance.app.id
  tags     = { Name = local.name }
  # An address can only be attached once the VPC has an internet gateway.
  depends_on = [aws_internet_gateway.main]
}

# Daily snapshots of the root disk, seven kept.
resource "aws_iam_role" "dlm" {
  name = "${local.name}-dlm"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "dlm.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "dlm" {
  role       = aws_iam_role.dlm.name
  policy_arn = "arn:${local.partition}:iam::aws:policy/service-role/AWSDataLifecycleManagerServiceRole"
}

resource "aws_dlm_lifecycle_policy" "daily" {
  description        = "${local.name} daily root disk snapshots"
  execution_role_arn = aws_iam_role.dlm.arn
  state              = "ENABLED"

  policy_details {
    resource_types = ["VOLUME"]
    target_tags    = { Backup = "daily" }

    schedule {
      name      = "daily"
      copy_tags = true
      create_rule {
        interval      = 24
        interval_unit = "HOURS"
        times         = ["20:00"] # UTC, 05:00 in Seoul, after the 04:00 database dump
      }
      retain_rule {
        count = 7
      }
    }
  }
}
