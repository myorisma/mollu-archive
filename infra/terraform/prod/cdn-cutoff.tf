# Asset CDN cut-off (us-east-1, with the asset alarms in monitoring.tf). When the CDN sends far more
# than the site ever does, one of four alarms calls the function, which disables the distribution.
# Each alarm also mails the asset alarm topic, and the function's result goes to the same topic. A
# person switches the CDN on again; Terraform leaves it as it finds it (assets.tf).
#
# Try it without switching anything off: invoke the function asynchronously with {"test": true}; it
# writes the config back unchanged and the success mail comes.

locals {
  cutoff_name = "${local.name}-assets-cutoff"

  # Each window slides: the alarm looks at the last hour or the last 24 hours every minute.
  assets_cutoff_alarms = {
    bytes-hour = {
      metric    = "BytesDownloaded"
      period    = 3600
      threshold = var.asset_cutoff_gb_per_hour * 1000000000
      what      = "${var.asset_cutoff_gb_per_hour} GB in one hour"
    }
    requests-hour = {
      metric    = "Requests"
      period    = 3600
      threshold = var.asset_cutoff_requests_per_hour
      what      = "${var.asset_cutoff_requests_per_hour} requests in one hour"
    }
    bytes-day = {
      metric    = "BytesDownloaded"
      period    = 86400
      threshold = var.asset_cutoff_gb_per_day * 1000000000
      what      = "${var.asset_cutoff_gb_per_day} GB in one day"
    }
    requests-day = {
      metric    = "Requests"
      period    = 86400
      threshold = var.asset_cutoff_requests_per_day
      what      = "${var.asset_cutoff_requests_per_day} requests in one day"
    }
  }
}

data "archive_file" "assets_cutoff" {
  type        = "zip"
  source_file = "${path.module}/cdn-cutoff/index.mjs"
  output_path = "${path.module}/.terraform/assets-cutoff.zip"
}

resource "aws_cloudwatch_log_group" "assets_cutoff" {
  count             = local.cdn ? 1 : 0
  provider          = aws.us_east_1
  name              = "/aws/lambda/${local.cutoff_name}"
  retention_in_days = 30
}

resource "aws_iam_role" "assets_cutoff" {
  count = local.cdn ? 1 : 0
  name  = local.cutoff_name
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

# Nothing else. UpdateDistribution can change any setting of this distribution, not only Enabled;
# IAM has no narrower right.
resource "aws_iam_role_policy" "assets_cutoff" {
  count = local.cdn ? 1 : 0
  name  = local.cutoff_name
  role  = aws_iam_role.assets_cutoff[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["cloudfront:GetDistributionConfig", "cloudfront:UpdateDistribution"]
        Resource = aws_cloudfront_distribution.assets[0].arn
      },
      {
        Effect   = "Allow"
        Action   = "sns:Publish"
        Resource = aws_sns_topic.assets_alerts.arn
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.assets_cutoff[0].arn}:*"
      },
    ]
  })
}

# The runtime holds the AWS SDK, so the zip is the one file.
resource "aws_lambda_function" "assets_cutoff" {
  count            = local.cdn ? 1 : 0
  provider         = aws.us_east_1
  function_name    = local.cutoff_name
  role             = aws_iam_role.assets_cutoff[0].arn
  runtime          = "nodejs24.x"
  handler          = "index.handler"
  filename         = data.archive_file.assets_cutoff.output_path
  source_code_hash = data.archive_file.assets_cutoff.output_base64sha256
  timeout          = 30
  memory_size      = 256 # The drill used 109 of the default 128 MB.

  environment {
    variables = { DISTRIBUTION_ID = aws_cloudfront_distribution.assets[0].id }
  }

  depends_on = [aws_cloudwatch_log_group.assets_cutoff, aws_iam_role_policy.assets_cutoff]
}

# The result mail. Lambda retries a failed call twice first, so a failure mail comes within minutes.
resource "aws_lambda_function_event_invoke_config" "assets_cutoff" {
  count         = local.cdn ? 1 : 0
  provider      = aws.us_east_1
  function_name = aws_lambda_function.assets_cutoff[0].function_name

  destination_config {
    on_success {
      destination = aws_sns_topic.assets_alerts.arn
    }
    on_failure {
      destination = aws_sns_topic.assets_alerts.arn
    }
  }
}

# Treat missing data as not breaching, as the two mail alarms do: CloudFront sends no values while
# nobody asks, and the alarm must go back to OK after the cut-off.
resource "aws_cloudwatch_metric_alarm" "assets_cutoff" {
  for_each            = local.cdn ? local.assets_cutoff_alarms : {}
  provider            = aws.us_east_1
  alarm_name          = "${local.cutoff_name}-${each.key}"
  alarm_description   = "Asset CDN sent ${each.value.what} or more: the cut-off function switches the distribution off. Switch it on again by the private operations guide."
  namespace           = "AWS/CloudFront"
  metric_name         = each.value.metric
  dimensions          = local.distribution_dim
  statistic           = "Sum"
  period              = each.value.period
  evaluation_periods  = 1
  threshold           = each.value.threshold
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_lambda_function.assets_cutoff[0].arn, aws_sns_topic.assets_alerts.arn]
}

# Only these alarms, from this account, may call the function.
resource "aws_lambda_permission" "assets_cutoff" {
  for_each       = aws_cloudwatch_metric_alarm.assets_cutoff
  provider       = aws.us_east_1
  statement_id   = "cutoff-alarm-${each.key}"
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.assets_cutoff[0].function_name
  principal      = "lambda.alarms.cloudwatch.amazonaws.com"
  source_account = local.account_id
  source_arn     = each.value.arn
}
