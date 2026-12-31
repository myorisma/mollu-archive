# Logs, alarms and the budget (spec 9.3). The CloudWatch free tier is 10 alarms, 10 custom metrics
# and 5 GB of logs a month. The alarms here and the four cut-off alarms (cdn-cutoff.tf) are 14
# (15 with server_egress), so four (five) are paid, 0.10 USD each a month.

resource "aws_sns_topic" "alerts" {
  name = "${local.name}-alerts"
}

# AWS mails a confirmation link first. Alarms reach nobody until it is clicked.
resource "aws_sns_topic_subscription" "alerts_email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# The app log and the backup log (shipped by the CloudWatch agent).
resource "aws_cloudwatch_log_group" "app" {
  name              = "/mollu/prod/app"
  retention_in_days = 14
}

# Output of each deploy's Run Command.
resource "aws_cloudwatch_log_group" "deploy" {
  name              = "/mollu/prod/deploy"
  retention_in_days = 30
}

resource "aws_cloudwatch_log_metric_filter" "errors" {
  name           = "${local.name}-errors"
  log_group_name = aws_cloudwatch_log_group.app.name
  pattern        = "ERROR"
  metric_transformation {
    name          = "AppErrors"
    namespace     = "Mollu"
    value         = "1"
    default_value = "0"
  }
}

# One data point per import run that applied data (exit 0 or 2): the summary line
# "Base data import succeeded (run ..., exit code ...)" in the import log (stream <instance_id>/import).
# A manual mollu-import run counts too. No default value: hours without the line have no data,
# which the alarm below treats as breaching. The server test that pins the line is
# ScheduleImportTest ("the success line the no-success alarm counts").
resource "aws_cloudwatch_log_metric_filter" "import_succeeded" {
  name           = "${local.name}-import-succeeded"
  log_group_name = aws_cloudwatch_log_group.app.name
  pattern        = "\"Base data import succeeded\""
  metric_transformation {
    name      = "ImportSucceeded"
    namespace = "Mollu"
    value     = "1"
  }
}

# One data point per WARN line of the card picture worker (stream <instance_id>/card-picture-worker):
# a job that failed and stays for the next run, a refused job, or a run that stopped on an error.
# The lines are in CardPictureWorker.run and process (CardPictureWorkerTest pins them). A run killed
# by its time bound or by running out of memory writes no such line, and a start failure is an ERROR
# line (app_errors).
resource "aws_cloudwatch_log_metric_filter" "card_picture_worker_failed" {
  name           = "${local.name}-card-picture-worker-failed"
  log_group_name = aws_cloudwatch_log_group.app.name
  pattern        = "WARN \"Card picture worker:\""
  metric_transformation {
    name          = "CardPictureWorkerFailed"
    namespace     = "Mollu"
    value         = "1"
    default_value = "0"
  }
}

locals {
  alarm_actions = [aws_sns_topic.alerts.arn]
  instance_dim  = { InstanceId = aws_instance.app.id }
}

resource "aws_cloudwatch_metric_alarm" "app_errors" {
  alarm_name          = "${local.name}-app-errors"
  alarm_description   = "ERROR lines in the app, import or backup log. Look in log group /mollu/prod/app."
  namespace           = "Mollu"
  metric_name         = "AppErrors"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
}

# A card picture job keeps failing (card pictures plan 3.4: an attached picture is never given up,
# and a fork's copy that never succeeds keeps its source's objects). The worker's timer runs it every
# ten minutes, so a job that keeps failing keeps the hour in alarm and mails once, not every run.
resource "aws_cloudwatch_metric_alarm" "card_picture_worker" {
  alarm_name          = "${local.name}-card-picture-worker"
  alarm_description   = "The card picture worker wrote a WARN line: a job failed or was refused, or a run stopped on an error. A run killed by its time bound or out of memory writes none, and a start failure shows in the app errors alarm. Look at stream <instance_id>/card-picture-worker of /mollu/prod/app and the .job files in /var/spool/mollu-card-pictures."
  namespace           = "Mollu"
  metric_name         = "CardPictureWorkerFailed"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
}

# The daily import (mollu-import-daily.timer, 06:00 KST) has not succeeded for 60 hours: ten
# six-hour periods in a row without a success line. The periods are aligned to UTC (they start at
# 03:00, 09:00, 15:00 and 21:00 KST), and a run starts between 06:00 and 06:20 KST, inside the
# 03:00-09:00 period. After the last success the ten empty periods run from 09:00 that day to
# 21:00 KST two days later: two missed daily runs, and the alarm fires about 15 hours after the
# second (about 63 hours after the last success), so a late run never races it. It also catches a
# timer that does not run and a run that ends without an ERROR line (future schedule plan, Q10).
# Missing data is breaching, so right after the apply that creates it the alarm fires once until
# the first success; start mollu-import-daily once after that apply (the private operations guide).
resource "aws_cloudwatch_metric_alarm" "import_stale" {
  alarm_name          = "${local.name}-import-stale"
  alarm_description   = "No base data import succeeded (exit 0 or 2) for 60 hours. Look at stream <instance_id>/import of /mollu/prod/app and at mollu-import-daily.timer."
  namespace           = "Mollu"
  metric_name         = "ImportSucceeded"
  statistic           = "Sum"
  period              = 21600
  evaluation_periods  = 10
  datapoints_to_alarm = 10
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "status_check" {
  alarm_name          = "${local.name}-status-check"
  alarm_description   = "The instance failed an EC2 status check. The system check failure triggers recovery."
  namespace           = "AWS/EC2"
  metric_name         = "StatusCheckFailed_System"
  dimensions          = local.instance_dim
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  alarm_actions       = concat(local.alarm_actions, ["arn:${local.partition}:automate:${var.region}:ec2:recover"])
}

resource "aws_cloudwatch_metric_alarm" "memory" {
  alarm_name          = "${local.name}-memory"
  alarm_description   = "Memory above 90% for 15 minutes."
  namespace           = "CWAgent"
  metric_name         = "mem_used_percent"
  dimensions          = local.instance_dim
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  threshold           = 90
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "swap" {
  alarm_name          = "${local.name}-swap"
  alarm_description   = "Swap above 50% for 15 minutes: the machine is short of memory (spec 9.3)."
  namespace           = "CWAgent"
  metric_name         = "swap_used_percent"
  dimensions          = local.instance_dim
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  threshold           = 50
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "disk" {
  alarm_name          = "${local.name}-disk"
  alarm_description   = "Root disk above 80%."
  namespace           = "CWAgent"
  metric_name         = "disk_used_percent"
  dimensions          = merge(local.instance_dim, { path = "/", fstype = "xfs" })
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 80
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "cpu_credits" {
  alarm_name = "${local.name}-cpu-credits"
  # A new T4g in standard mode starts at 0 credits and earns them back within the first hour or
  # so; two hours below the threshold keeps that start from raising the alarm.
  alarm_description   = "CPU credits nearly used up for two hours. In standard mode the instance is slowed to its baseline."
  namespace           = "AWS/EC2"
  metric_name         = "CPUCreditBalance"
  dimensions          = local.instance_dim
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 24
  threshold           = 20
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "missing"
  alarm_actions       = local.alarm_actions
}

resource "aws_budgets_budget" "monthly" {
  name         = "${local.name}-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # Count usage before credits. Otherwise the sign-up credits keep the cost at 0 and the alerts
  # stay silent until the credits run out.
  cost_types {
    include_credit = false
    include_refund = false
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 70
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alert_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.alert_email]
  }
}

# --- Asset CDN (us-east-1) -----------------------------------------------------------------------

# Hotlinking and cost abuse of the asset CDN (assets.tf). CloudFront publishes its metrics only in
# us-east-1, so the alarms live there. Their topic too: AWS does not document an alarm sending to
# a topic in another Region. The metrics are the distribution's free default ones. These two only
# mail; the four that switch the CDN off are in cdn-cutoff.tf.
resource "aws_sns_topic" "assets_alerts" {
  provider = aws.us_east_1
  name     = "${local.name}-assets-alerts"
}

# A second confirmation mail, apart from the Seoul topic's. Asset alarms reach nobody until it is
# clicked.
resource "aws_sns_topic_subscription" "assets_alerts_email" {
  provider  = aws.us_east_1
  topic_arn = aws_sns_topic.assets_alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

locals {
  assets_alarm_actions = [aws_sns_topic.assets_alerts.arn]
  distribution_dim     = { DistributionId = one(aws_cloudfront_distribution.assets[*].id), Region = "Global" }
}

# CloudFront sends no data points while nobody asks for anything, so missing data is not breaching.
# Both windows slide: each evaluation looks at the last hour or the last 24 hours.
resource "aws_cloudwatch_metric_alarm" "assets_requests" {
  count               = local.cdn ? 1 : 0
  provider            = aws.us_east_1
  alarm_name          = "${local.name}-assets-requests"
  alarm_description   = "Asset CDN requests in one hour at or above ${var.asset_alarm_requests_per_hour}. Check the CloudFront Top Referrers report (the private operations guide)."
  namespace           = "AWS/CloudFront"
  metric_name         = "Requests"
  dimensions          = local.distribution_dim
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = var.asset_alarm_requests_per_hour
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.assets_alarm_actions
}

# A day is allowed: period times evaluation_periods may reach 7 days once the period is an hour or
# longer.
resource "aws_cloudwatch_metric_alarm" "assets_bytes" {
  count               = local.cdn ? 1 : 0
  provider            = aws.us_east_1
  alarm_name          = "${local.name}-assets-bytes"
  alarm_description   = "Asset CDN sent ${var.asset_alarm_gb_per_day} GB or more in one day. Check the CloudFront Top Referrers report (the private operations guide)."
  namespace           = "AWS/CloudFront"
  metric_name         = "BytesDownloaded"
  dimensions          = local.distribution_dim
  statistic           = "Sum"
  period              = 86400
  evaluation_periods  = 1
  threshold           = var.asset_alarm_gb_per_day * 1000000000
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.assets_alarm_actions
}

# While the instance serves the assets (var.assets_origin server or both). NetworkOut is all the
# instance sends: the site, the assets, backups to S3 and ACME, not only assets. Seoul topic.
resource "aws_cloudwatch_metric_alarm" "server_egress" {
  count               = local.dns_cdn ? 0 : 1
  alarm_name          = "${local.name}-server-egress"
  alarm_description   = "The instance sent ${var.server_egress_gb_per_day} GB or more in one day (everything it sends, assets included, while it serves them)."
  namespace           = "AWS/EC2"
  metric_name         = "NetworkOut"
  dimensions          = local.instance_dim
  statistic           = "Sum"
  period              = 86400
  evaluation_periods  = 1
  threshold           = var.server_egress_gb_per_day * 1000000000
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
}
