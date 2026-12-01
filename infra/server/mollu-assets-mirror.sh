#!/bin/bash
# Managed by infra/server/install.sh, installed as /usr/local/bin/mollu-assets-mirror. Run by
# mollu-assets-mirror.service (its timer) as the user mollu-mirror, only while the instance serves
# the assets (ASSETS_SERVED_BY=server).
#
# Copies the served prefixes of the asset bucket (ASSETS_SERVED_PREFIXES, comma separated, from
# /etc/mollu/mirror.env) to $STATE_DIRECTORY (/var/lib/mollu-assets), where Caddy serves them
# (Caddyfile.assets). --delete removes what is gone from the bucket, so a takedown reaches the
# server on the next run. When listing the bucket fails, aws s3 sync stops before it deletes.
#
# Every prefix is tried even when one fails. A failed prefix prints "ERROR mirror <prefix> failed",
# which the CloudWatch agent ships to /mollu/prod/app, where the ERROR filter raises app-errors.
set -uo pipefail

# The log, opened by this script as mollu-mirror (not by systemd as root; the unit says why). First,
# so that the checks below land in it too. 644 by the unit's UMask, for the CloudWatch agent.
exec >> "${LOGS_DIRECTORY:?LOGS_DIRECTORY is not set (LogsDirectory= in the unit)}/mirror.log" 2>&1

: "${ASSETS_BUCKET:?ASSETS_BUCKET is not set (/etc/mollu/mirror.env)}"
: "${ASSETS_SERVED_PREFIXES:?ASSETS_SERVED_PREFIXES is not set (/etc/mollu/mirror.env)}"
: "${STATE_DIRECTORY:?STATE_DIRECTORY is not set (StateDirectory= in the unit)}"

log() { echo "[mirror $(date -u +%Y-%m-%dT%H:%M:%SZ)] $*"; }

failed=0
IFS=',' read -r -a prefixes <<< "$ASSETS_SERVED_PREFIXES"
for p in "${prefixes[@]}"; do
  # The same shape install.sh checks. The trailing / matters: the instance role may read only
  # under each prefix with its /, so a sync without it is refused.
  if [[ ! "$p" =~ ^[a-z0-9]+(/[a-z0-9_-]+)*/$ ]]; then
    log "ERROR mirror $p failed: not a prefix ending with /"
    failed=1
    continue
  fi
  mkdir -p "$STATE_DIRECTORY/$p"
  if aws s3 sync "s3://$ASSETS_BUCKET/$p" "$STATE_DIRECTORY/$p" --delete --only-show-errors; then
    log "mirrored $p"
  else
    log "ERROR mirror $p failed"
    failed=1
  fi
done
exit "$failed"
