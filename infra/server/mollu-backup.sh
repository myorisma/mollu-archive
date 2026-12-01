#!/bin/bash
# Daily database backup to S3 (spec 9.3). Installed as /usr/local/bin/mollu-backup and run by
# mollu-backup.timer. The instance role may only put objects under daily/, weekly/ and monthly/;
# the bucket's lifecycle rules delete old ones.
#
# Any failure ends with a line containing ERROR in /var/log/mollu-backup/backup.log. The CloudWatch
# agent ships that file, and the ERROR filter on the log group sends an alarm mail. If
# HEALTHCHECK_BACKUP_URL is set in Parameter Store, healthchecks.io also hears about every run, so a
# run that never happens is noticed too.
set -Eeuo pipefail

LOG=/var/log/mollu-backup/backup.log
work=""

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" | tee -a "$LOG"; }
ping_healthcheck() {
  [ -n "${HEALTHCHECK_BACKUP_URL:-}" ] || return 0
  curl -fsS -m 10 --retry 3 -o /dev/null "$HEALTHCHECK_BACKUP_URL$1" || true
}
# One EXIT trap sees every failure, also an unset variable, which an ERR trap would miss.
on_exit() {
  local rc=$?
  if [ -n "$work" ]; then rm -rf "$work"; fi
  if [ "$rc" -ne 0 ]; then
    log "ERROR backup failed (exit $rc)"
    ping_healthcheck /fail
  fi
}
trap on_exit EXIT

# shellcheck disable=SC1091
. /etc/mollu/config.env
export AWS_DEFAULT_REGION
[ -n "${BACKUP_BUCKET:-}" ] || { log "BACKUP_BUCKET is missing in /etc/mollu/config.env"; exit 1; }

work="$(mktemp -d /var/tmp/mollu-backup.XXXXXX)"
chown postgres "$work"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
log "backup $stamp started"
# The session tables go in without their rows (plan step 5, section 4). A backup is kept up to 190
# days and restored on a PC (.\mollu restore-test), so it must not carry live session ids or a
# pending sign-up's Google subject. Their definitions stay, so the schema matches the Flyway
# history. A restore logs everyone out. Each daily disk snapshot holds the sessions that were live
# when it was taken, and is deleted after 7 days.
runuser -u postgres -- pg_dump --format=custom --dbname=mollu_archive \
  --exclude-table-data=public.spring_session --exclude-table-data=public.spring_session_attributes \
  --file="$work/db.dump"
# pg_dump takes a pattern that matches nothing without a word, so look at the dump's table of
# contents: it lists TABLE DATA even for an empty table. Such a dump is not uploaded. Into a
# variable first, so a failing pg_restore stops the script (in the if, a pipe into grep would read
# as "no match").
toc="$(runuser -u postgres -- pg_restore --list "$work/db.dump")"
if grep -Eq '^[0-9]+; [0-9]+ [0-9]+ TABLE DATA public spring_session(_attributes)? ' <<< "$toc"; then
  log "the dump has TABLE DATA for spring_session or spring_session_attributes; not uploaded"
  exit 1
fi
# Roles without passwords, in case the database has to be rebuilt by hand.
runuser -u postgres -- pg_dumpall --globals-only --no-role-passwords --file="$work/globals.sql"

upload() {
  aws s3 cp "$work/db.dump" "s3://$BACKUP_BUCKET/$1/$stamp.dump" --only-show-errors
  aws s3 cp "$work/globals.sql" "s3://$BACKUP_BUCKET/$1/$stamp.globals.sql" --only-show-errors
}
upload daily
# Sunday and the first of the month are kept longer. The machine runs on Asia/Seoul time.
if [ "$(date +%u)" = "7" ]; then upload weekly; fi
if [ "$(date +%d)" = "01" ]; then upload monthly; fi

log "backup $stamp done ($(du -h "$work/db.dump" | cut -f1))"
ping_healthcheck ""
