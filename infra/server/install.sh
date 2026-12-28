#!/bin/bash
# Installs or updates the production server from one release bundle. Running it again is safe.
#
# The deploy (the private operations guide) unpacks a bundle to /opt/mollu/releases/<id>/ and runs
#   bash /opt/mollu/releases/<id>/server/install.sh <id>
# as root through SSM Run Command. The bundle holds mollu-archive.jar and this folder.
#
# Steps: packages, users and folders, settings from Parameter Store, PostgreSQL, Caddy, the
# systemd units (with the backup timer, the daily import timer and the one-shot import and picture
# copies), the asset mirror (only while the instance serves the assets), the CloudWatch agent, then
# the new JAR, then the card picture worker and cleanup units, then a check that the CloudWatch
# agent can read the logs. If the new JAR does not answer the health check, the previous JAR is
# put back.
set -euo pipefail
# Without this, a failure inside "$(...)" would not stop the script.
shopt -s inherit_errexit

RELEASE_ID="${1:?usage: install.sh <release-id>}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RELEASE_DIR="$(dirname "$HERE")"
PARAM_PATH=/mollu/prod/
CADDY_VERSION=2.11.9
# From caddy_2.11.9_checksums.txt of the GitHub release.
CADDY_SHA512_ARM64=9e5e76d7888542924de2c25353ae87c5f77e2a22c5b1198633cae13688922282e05383d142599205c88d8d80eee5e967d291214d7abce4835329a191b20dd6e0
CADDY_SHA512_AMD64=0e85544340290a16ce4bfb76fe7d65e9de1bf3a6e67f5ccfff30b30d27ea4c73e078077b7bf3e58ae60b6b12e44327705287059c775bca5782e8ee85ea7edd75
PGDATA=/var/lib/pgsql/data
# Also in the ReadWritePaths of mollu.service and the two card picture units.
CARD_PICTURE_SPOOL=/var/spool/mollu-card-pictures
# Also in the ReadWritePaths of the official picture units.
OFFICIAL_PICTURE_FOLDER=/var/spool/mollu-official-pictures
# The run markers and the wake file (OfficialPictureMarkers): the web app sets fetch-pending and writes
# wake after saving a request (mollu-fetch-official-pictures.path watches wake); the two steps set and
# clear their markers, which their units' ExecCondition checks. Never the picture folder. Also in the
# ReadWritePaths of mollu.service and the two official picture services.
PICTURE_REQUEST_DIR=/var/spool/mollu-picture-requests

log() { echo "[install $(date +%H:%M:%S)] $*"; }

[ "$(id -u)" -eq 0 ] || { echo "Run as root." >&2; exit 1; }
[ -f "$RELEASE_DIR/mollu-archive.jar" ] || { echo "No mollu-archive.jar in $RELEASE_DIR" >&2; exit 1; }

# Writes stdin to a file only when the content differs. Prints "changed" when it wrote.
write_if_changed() {
  local target="$1" mode="$2" owner="$3" tmp
  tmp="$(mktemp)"
  cat > "$tmp"
  if [ -f "$target" ] && cmp -s "$tmp" "$target"; then
    rm -f "$tmp"
    return 0
  fi
  install -m "$mode" -o "${owner%:*}" -g "${owner#*:}" "$tmp" "$target"
  rm -f "$tmp"
  echo changed
}

# --- Region (the AWS CLI on the instance does not guess it) ------------------------------------
imds_token="$(curl -fsS -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 300')"
REGION="$(curl -fsS -H "X-aws-ec2-metadata-token: $imds_token" http://169.254.169.254/latest/meta-data/placement/region)"
export AWS_DEFAULT_REGION="$REGION"

# --- Packages ----------------------------------------------------------------------------------
packages=(java-25-amazon-corretto-headless postgresql18-server amazon-cloudwatch-agent)
missing=()
for p in "${packages[@]}"; do rpm -q "$p" > /dev/null 2>&1 || missing+=("$p"); done
if [ ${#missing[@]} -gt 0 ]; then
  log "installing ${missing[*]}"
  dnf install -y "${missing[@]}"
fi
# setpriv for the CloudWatch agent check at the end. Here, so a dnf failure stops before the JAR.
command -v setpriv > /dev/null || dnf install -y /usr/bin/setpriv
java -version 2>&1 | grep -q 'version "25' || { echo "java is not 25: $(java -version 2>&1 | head -1)" >&2; exit 1; }

case "$(uname -m)" in
  aarch64) caddy_arch=arm64; caddy_sha="$CADDY_SHA512_ARM64" ;;
  x86_64) caddy_arch=amd64; caddy_sha="$CADDY_SHA512_AMD64" ;;
  *) echo "Unsupported CPU: $(uname -m)" >&2; exit 1 ;;
esac
caddy_installed=""
if [[ "$(/usr/local/bin/caddy version 2> /dev/null || true)" != "v$CADDY_VERSION "* ]]; then
  log "installing Caddy $CADDY_VERSION"
  caddy_installed=1
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/caddy.tar.gz" \
    "https://github.com/caddyserver/caddy/releases/download/v$CADDY_VERSION/caddy_${CADDY_VERSION}_linux_${caddy_arch}.tar.gz"
  echo "$caddy_sha  $tmp/caddy.tar.gz" | sha512sum -c --quiet -
  tar -xzf "$tmp/caddy.tar.gz" -C "$tmp" caddy
  install -m 755 "$tmp/caddy" /usr/local/bin/caddy
  rm -rf "$tmp"
fi

# --- Users and folders -------------------------------------------------------------------------
id mollu > /dev/null 2>&1 || useradd --system --home-dir /opt/mollu --no-create-home --shell /sbin/nologin mollu
# The picture copies run as their own user, so the web user cannot look into them (ptrace, /proc)
# for the instance role's credentials. Its primary group mollu reads mollu.env and lets the
# CloudWatch agent read their logs.
id mollu-copy > /dev/null 2>&1 || useradd --system -g mollu --home-dir /opt/mollu --no-create-home --shell /sbin/nologin mollu-copy
# The official picture fetch opens outside addresses, so it is neither the web user nor the one
# with the role (official picture fetch plan, section 3).
id mollu-fetch > /dev/null 2>&1 || useradd --system -g mollu --home-dir /opt/mollu --no-create-home --shell /sbin/nologin mollu-fetch
id caddy > /dev/null 2>&1 || useradd --system --home-dir /var/lib/caddy --create-home --shell /sbin/nologin caddy
# The CloudWatch agent reads the app's log files through the group.
if id cwagent > /dev/null 2>&1; then usermod -aG mollu cwagent; fi
install -d -m 755 -o root -g root /opt/mollu /opt/mollu/releases
install -d -m 750 -o mollu -g mollu /var/log/mollu
# The backup runs as root, so its log is in a folder the app cannot write to. Otherwise the app
# could swap the log file for a link and have root append to any file.
install -d -m 755 -o root -g root /var/log/mollu-backup
install -d -m 750 -o root -g mollu /etc/mollu
install -d -m 755 -o root -g root /etc/caddy
# The card picture spool (card pictures plan 11.1 B): the web app (mollu) leaves pictures and jobs
# here, and the worker (mollu-copy) takes them up. Only those two reach it, through the group
# mollu-spool (the group mollu also has the CloudWatch agent). 2770 with setgid, so every file in it
# gets the group; the app refuses a .tmp/ with any other mode. Owned by root, so neither user can
# change the modes.
getent group mollu-spool > /dev/null || groupadd --system mollu-spool
usermod -aG mollu-spool mollu
usermod -aG mollu-spool mollu-copy
install -d -m 2770 -o root -g mollu-spool "$CARD_PICTURE_SPOOL" "$CARD_PICTURE_SPOOL/.tmp"
# The official picture folder (official picture fetch plan, section 3): a trust boundary between
# the fetch (mollu-fetch) and the upload (mollu-copy), the only two in the group mollu-pictures. The
# web app is not in it. 2770 with setgid and owned by root, as the card picture spool.
getent group mollu-pictures > /dev/null || groupadd --system mollu-pictures
usermod -aG mollu-pictures mollu-fetch
usermod -aG mollu-pictures mollu-copy
install -d -m 2770 -o root -g mollu-pictures "$OFFICIAL_PICTURE_FOLDER" "$OFFICIAL_PICTURE_FOLDER/.tmp"
# Empty files only (the request is the row). Group mollu: the web app's, and the primary group of both
# steps' units (Group=mollu), so that each can set and clear a marker another user left.
install -d -m 2770 -o mollu -g mollu "$PICTURE_REQUEST_DIR"

# --- Settings from Parameter Store -------------------------------------------------------------
# /mollu/prod/config/<KEY> are plain settings that Terraform writes. /mollu/prod/secret/<KEY> are
# SecureStrings that a person puts in. Neither is in Git, and no secret is in the Terraform state.
# Read into a variable first: a failure here then stops the script before config.env and mollu.env
# are written.
params="$(aws ssm get-parameters-by-path --path "$PARAM_PATH" --recursive --with-decryption \
  --query 'Parameters[].[Name,Value]' --output text)"
config_lines=""
secret_lines=""
# The secret/ keys that go to mollu.env, and no others (plan step 5, section 8). In mollu.env the
# secret/ lines come after the ones this script writes, the last line of a name wins, and the file
# wins over the units' Environment=. Spring and the JVM read many names, so any other key could undo
# production: SPRING_PROFILES_ACTIVE=default drops the prod profile (and with it
# mollu.auth.required and the Secure cookie), SPRING_APPLICATION_JSON or MOLLU_AUTH_REQUIRED=false
# turns the app's check off and then lets a test-only address through, DB_PASSWORD or
# MOLLU_ASSETS_STORE replaces a value written here, and JAVA_OPTS, JDK_JAVA_OPTIONS or
# JAVA_TOOL_OPTIONS passes -D flags to the JVM. A new secret is added to this list on purpose.
# app_secret_keys must be set; optional_secret_keys may be missing (Discord sign-in is off without
# its client, operations guide 9a) and go to the app when they are there.
app_secret_keys=(GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET ADMIN_PROVIDER ADMIN_SUBJECT)
optional_secret_keys=(DISCORD_CLIENT_ID DISCORD_CLIENT_SECRET)
declare -A is_app_secret=()
for k in "${app_secret_keys[@]}" "${optional_secret_keys[@]}"; do is_app_secret[$k]=1; done
# For the accounts check below: which secret/ keys have a value (the last one wins, as in the
# env file), the admin's provider, and the secret/ keys that are not in the list.
declare -A secret_filled=()
admin_provider=""
unknown_secrets=()
while IFS=$'\t' read -r name value; do
  [ -n "$name" ] || continue
  # Every line starts with a parameter name. One that does not is the rest of a value with a line
  # break. Say so without the line: it is part of a value, maybe a secret.
  [[ "$name" == "$PARAM_PATH"* ]] || { echo "A value under Parameter Store $PARAM_PATH has a line break. Put it in again on one line." >&2; exit 1; }
  key="${name##*/}"
  [[ "$key" =~ ^[A-Z][A-Z0-9_]*$ ]] || { echo "Bad parameter name: $name" >&2; exit 1; }
  case "$name" in
    "${PARAM_PATH}config/"*) config_lines+="$key=$value"$'\n' ;;
    "${PARAM_PATH}secret/"*)
      if [ -z "${is_app_secret[$key]:-}" ]; then
        unknown_secrets+=("$key")
        continue
      fi
      secret_lines+="$key=$value"$'\n'
      if [[ "$value" =~ [^[:space:]] ]]; then secret_filled[$key]=1; else secret_filled[$key]=""; fi
      if [ "$key" = ADMIN_PROVIDER ]; then admin_provider="$value"; fi
      ;;
  esac
done <<< "$params"
# Terraform always writes these, with or without a domain. The ASSETS_ values arrive with the
# asset CDN (plan step 4, section 11) and ASSETS_SERVED_BY and ASSETS_SERVED_PREFIXES with
# var.assets_origin: apply it before deploying a release with this check.
for required in BACKUP_BUCKET ASSETS_BUCKET ASSETS_BASE_URL ASSETS_SERVED_BY ASSETS_SERVED_PREFIXES; do
  if ! grep -q "^$required=." <<< "$config_lines"; then
    echo "$required is not in Parameter Store ${PARAM_PATH}config/" >&2
    exit 1
  fi
done
# The last line of a name wins, as in the env file.
config_value() { grep "^$1=" <<< "$config_lines" | tail -n 1 | cut -d= -f2-; }
# Who serves assets.<domain> (assets.tf): server is Caddy here, from the mirror; cloudfront is the
# distribution. Checked before config.env changes, so a bad value leaves the running release as it
# is.
assets_served_by="$(config_value ASSETS_SERVED_BY)"
assets_served_prefixes="$(config_value ASSETS_SERVED_PREFIXES)"
config_domain="$(config_value DOMAIN)"
config_domain="${config_domain:-none}"
case "$assets_served_by" in
  server)
    if [ "$config_domain" = none ]; then
      echo "ASSETS_SERVED_BY is server but there is no DOMAIN: the instance serves assets.<domain>" >&2
      exit 1
    fi
    # Exactly this address: Caddy serves only the host, on the default port, at the root.
    if [ "$(config_value ASSETS_BASE_URL)" != "https://assets.$config_domain/" ]; then
      echo "ASSETS_SERVED_BY is server but ASSETS_BASE_URL is not https://assets.<DOMAIN>/" >&2
      exit 1
    fi
    IFS=',' read -r -a served_prefixes <<< "$assets_served_prefixes"
    for p in "${served_prefixes[@]}"; do
      # The prefixes become a regular expression in the Caddyfile and paths on disk, so only plain
      # key prefixes.
      if [[ ! "$p" =~ ^[a-z0-9]+(/[a-z0-9_-]+)*/$ ]]; then
        echo "ASSETS_SERVED_PREFIXES has an entry that is not a key prefix ending with /: $p" >&2
        exit 1
      fi
    done
    ;;
  cloudfront)
    # Going back to CloudFront: the Caddy block and the mirror are removed below, so stop while
    # assets.<domain> still points at this instance (Terraform applied, DNS not yet moved, TTL
    # 300). The next deploy, after DNS has moved, goes through.
    if [ "$config_domain" != none ] && [ -e /etc/systemd/system/mollu-assets-mirror.timer ]; then
      imds_token="$(curl -fsS -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 300')"
      public_ip="$(curl -fsS -H "X-aws-ec2-metadata-token: $imds_token" http://169.254.169.254/latest/meta-data/public-ipv4)"
      if getent ahostsv4 "assets.$config_domain" | awk '{print $1}' | grep -qxF "$public_ip"; then
        echo "ASSETS_SERVED_BY is cloudfront but assets.$config_domain still points at this instance. Wait for DNS (TTL 300) and deploy again." >&2
        exit 1
      fi
    fi
    ;;
  *)
    echo "ASSETS_SERVED_BY in Parameter Store ${PARAM_PATH}config/ must be server or cloudfront" >&2
    exit 1
    ;;
esac
# Accounts (plan step 5, section 8). In production (mollu.auth.required) the app does not start
# without the Google client and the admin, and once a release with accounts has run, neither does
# the release it goes back to. So stop here, before config.env, mollu.env, the units and the JAR
# change: the running release keeps running. The packages, the Caddy binary, the users and the
# folders above may already be updated. The values are secrets and the admin's Google subject, so
# only key names are printed.
missing_secrets=()
for required in "${app_secret_keys[@]}"; do
  if [ -z "${secret_filled[$required]:-}" ]; then
    # config/ does not reach the app (only secret/ goes to mollu.env), so say so when it is there.
    if grep -q "^$required=" <<< "$config_lines"; then
      missing_secrets+=("$required (it is under config/, which the app does not read)")
    else
      missing_secrets+=("$required")
    fi
  fi
done
if [ ${#missing_secrets[@]} -gt 0 ]; then
  echo "Missing or empty in Parameter Store ${PARAM_PATH}secret/:" >&2
  printf '  %s\n' "${missing_secrets[@]}" >&2
fi
# Any other secret/ key could override a setting of production (see app_secret_keys above). Both
# lists are printed, so a misspelt key shows up next to the one it was meant to be.
if [ ${#unknown_secrets[@]} -gt 0 ]; then
  echo "Remove from Parameter Store ${PARAM_PATH}secret/ (only ${app_secret_keys[*]} ${optional_secret_keys[*]} go to the app):" >&2
  printf '  %s\n' "${unknown_secrets[@]}" >&2
fi
if [ ${#missing_secrets[@]} -gt 0 ] || [ ${#unknown_secrets[@]} -gt 0 ]; then exit 1; fi
# The app trims the value and takes only google for now.
if [[ ! "$admin_provider" =~ ^[[:space:]]*google[[:space:]]*$ ]]; then
  echo "ADMIN_PROVIDER in Parameter Store ${PARAM_PATH}secret/ must be google" >&2
  exit 1
fi

printf 'AWS_DEFAULT_REGION=%s\n%s' "$REGION" "$config_lines" | write_if_changed /etc/mollu/config.env 640 root:mollu > /dev/null
# shellcheck disable=SC1091
. /etc/mollu/config.env
DOMAIN="${DOMAIN:-none}"
ACME_EMAIL="${ACME_EMAIL:-none}"

# The app refuses to start with a malformed store or base URL, and so would the previous release
# it goes back to. Stop here instead, before mollu.env changes.
if [[ ! "$ASSETS_BUCKET" =~ ^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$ ]]; then
  echo "ASSETS_BUCKET in /etc/mollu/config.env is not a bucket name" >&2
  exit 1
fi
if [[ ! "$ASSETS_BASE_URL" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?/([A-Za-z0-9._~-]+/)*$ ]]; then
  echo "ASSETS_BASE_URL in /etc/mollu/config.env is not an https:// address ending with /" >&2
  exit 1
fi
# The distribution the card picture worker invalidates (storage.tf); none, or missing before the
# Terraform apply that writes it, means no invalidation.
ASSETS_DISTRIBUTION_ID="${ASSETS_DISTRIBUTION_ID:-none}"
if [ "$ASSETS_DISTRIBUTION_ID" != none ] && [[ ! "$ASSETS_DISTRIBUTION_ID" =~ ^[A-Z0-9]+$ ]]; then
  echo "ASSETS_DISTRIBUTION_ID in /etc/mollu/config.env is not a CloudFront distribution ID" >&2
  exit 1
fi

# The database is on this machine, so its password is made here and never leaves it.
if [ ! -s /etc/mollu/db-password ]; then
  log "creating the database password"
  (umask 077 && head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' > /etc/mollu/db-password)
fi
DB_PASSWORD="$(cat /etc/mollu/db-password)"

app_env_changed="$(
  {
    echo "SPRING_PROFILES_ACTIVE=prod"
    echo "DB_URL=jdbc:postgresql://127.0.0.1:5432/mollu_archive"
    echo "DB_USER=mollu_app"
    echo "DB_PASSWORD=$DB_PASSWORD"
    # The asset store and the base of every imageUrl (plan step 4, section 9). The web and the
    # picture copies read this same file, so they always agree.
    echo "MOLLU_ASSETS_STORE=s3://$ASSETS_BUCKET/"
    echo "MOLLU_ASSETS_BASEURL=$ASSETS_BASE_URL"
    # The card picture spool, for the web app, the worker and the cleanup alike, and the CDN the
    # worker invalidates.
    echo "MOLLU_CARDPICTURES_SPOOL=$CARD_PICTURE_SPOOL"
    echo "MOLLU_OFFICIALPICTURES_FOLDER=$OFFICIAL_PICTURE_FOLDER"
    echo "MOLLU_OFFICIALPICTURES_REQUESTFOLDER=$PICTURE_REQUEST_DIR"
    if [ "$ASSETS_DISTRIBUTION_ID" != none ]; then echo "MOLLU_CARDPICTURES_DISTRIBUTIONID=$ASSETS_DISTRIBUTION_ID"; fi
    printf '%s' "$secret_lines"
  } | write_if_changed /etc/mollu/mollu.env 640 root:mollu
)"

# --- PostgreSQL --------------------------------------------------------------------------------
if [ ! -f "$PGDATA/PG_VERSION" ]; then
  log "initialising PostgreSQL"
  # UTF-8 with the built-in C.UTF-8 locale: the same everywhere, independent of the OS locale.
  PGSETUP_INITDB_OPTIONS='--encoding=UTF8 --locale-provider=builtin --builtin-locale=C.UTF-8' \
    postgresql-setup --initdb
fi
write_if_changed "$PGDATA/pg_hba.conf" 600 postgres:postgres < "$HERE/pg_hba.conf" > /dev/null
systemctl enable --now postgresql
psql_admin() { runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 "$@"; }
# Sized for a 1-2 GB machine that also runs the JVM.
psql_admin <<'SQL'
ALTER SYSTEM SET listen_addresses = 'localhost';
ALTER SYSTEM SET max_connections = '30';
ALTER SYSTEM SET shared_buffers = '128MB';
ALTER SYSTEM SET effective_cache_size = '512MB';
ALTER SYSTEM SET work_mem = '4MB';
ALTER SYSTEM SET maintenance_work_mem = '64MB';
ALTER SYSTEM SET password_encryption = 'scram-sha-256';
-- The server log goes to journald, which keeps it at most 7 days (journald-mollu.conf), instead of
-- files of its own under PGDATA (spec 11.3). Takes effect at the restart below.
ALTER SYSTEM SET logging_collector = 'off';
SQL
systemctl reload postgresql
if [ "$(psql_admin -tA -c 'select count(*) from pg_settings where pending_restart')" != "0" ]; then
  log "restarting PostgreSQL for new settings"
  # The app stops first, so no request meets the database going away; it starts again below (the
  # release step sees it inactive). Absent on a first install.
  systemctl stop mollu 2> /dev/null || true
  systemctl restart postgresql
fi
# The files the log collector wrote before it was turned off (the PGDATA default, one per weekday).
rm -f "$PGDATA"/log/postgresql-*.log
# The password goes in on stdin, not on the command line where ps would show it.
{
  printf '\\set pw %s\n' "$DB_PASSWORD"
  cat <<'SQL'
SELECT 'CREATE ROLE mollu_app LOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mollu_app')\gexec
ALTER ROLE mollu_app WITH LOGIN PASSWORD :'pw';
SELECT 'CREATE DATABASE mollu_archive OWNER mollu_app' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'mollu_archive')\gexec
SQL
} | psql_admin

# --- Caddy -------------------------------------------------------------------------------------
if [ "$DOMAIN" = "none" ]; then site=":80"; else site="$DOMAIN"; fi
# The e-mail goes into the template's one global options block (the admin socket is there too),
# since a second block in front would not be global options. Plain bash, so no character in the
# values is special. The placeholder line is matched whole, tab included.
# While the instance serves the assets, the assets block (Caddyfile.assets) follows, in the same
# stream and the same write, so Caddy never sees one without the other.
asset_prefix_alt="${ASSETS_SERVED_PREFIXES//,/|}"
caddy_changed="$(
  {
    while IFS= read -r line || [ -n "$line" ]; do
      case "$line" in
        $'\t__ACME_EMAIL__')
          if [ "$ACME_EMAIL" != "none" ]; then printf '\temail %s\n' "$ACME_EMAIL"; fi
          ;;
        *) printf '%s\n' "${line//__SITE__/"$site"}" ;;
      esac
    done < "$HERE/Caddyfile"
    if [ "$ASSETS_SERVED_BY" = server ]; then
      printf '\n'
      while IFS= read -r line || [ -n "$line" ]; do
        line="${line//__ASSETS_HOST__/"assets.$DOMAIN"}"
        line="${line//__SITE_ORIGIN__/"https://$DOMAIN"}"
        printf '%s\n' "${line//__ASSET_PREFIX_ALT__/"$asset_prefix_alt"}"
      done < "$HERE/Caddyfile.assets"
    fi
  } | write_if_changed /etc/caddy/Caddyfile 644 root:root
)"
if grep -q '__[A-Z_]*__' /etc/caddy/Caddyfile; then
  echo "A placeholder is left in /etc/caddy/Caddyfile" >&2
  exit 1
fi
/usr/local/bin/caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile > /dev/null

# --- systemd units -----------------------------------------------------------------------------
units_changed=""
import_unit_changed=""
# mollu-import.service, mollu-import-recruitment-banners.service and mollu-fill-recruitment-events.service
# are installed but not enabled: a person starts them (the private operations guide).
# mollu-copy-students.service is not enabled either: a successful import starts it (spec 11.5). It
# stays in /etc because a takedown masks the single copy units, not this one.
# Nothing here runs them, so their change needs only the daemon-reload, not the restarts below.
for unit in mollu.service caddy.service mollu-backup.service mollu-backup.timer mollu-import.service \
  mollu-import-recruitment-banners.service mollu-fill-recruitment-events.service mollu-copy-students.service; do
  changed="$(write_if_changed "/etc/systemd/system/$unit" 644 root:root < "$HERE/$unit")"
  case "$unit" in
    mollu-import.service | mollu-import-recruitment-banners.service | mollu-fill-recruitment-events.service | mollu-copy-students.service) import_unit_changed+="$changed" ;;
    *) units_changed+="$changed" ;;
  esac
done
write_if_changed /usr/local/bin/mollu-backup 755 root:root < "$HERE/mollu-backup.sh" > /dev/null
# The picture copies, one unit per kind, are started by a person like the import, so a change needs
# only the daemon-reload. They go to /usr/local/lib/systemd/system/, not /etc/systemd/system/: an
# asset takedown masks a unit with a link to /dev/null in /etc (the private operations guide), which
# would fail next to a unit file there. The link wins over the file, so writing it here keeps a
# masked unit masked.
install -d -m 755 -o root -g root /usr/local/lib/systemd/system
copy_units=(mollu-copy-student-icons.service mollu-copy-student-collection.service mollu-copy-student-portrait.service mollu-fill-class-images.service mollu-fill-ui-sprites.service mollu-fill-boss-banners.service mollu-fill-boss-insane.service mollu-fill-boss-lobby-bg.service mollu-fill-event-banners.service mollu-fill-event-enter.service mollu-fill-event-main.service mollu-fill-event-logo.service mollu-fill-event-key-art.service mollu-fill-story-main-chapter.service mollu-fill-raid-pictures.service mollu-fill-detail-pictures.service mollu-fill-portrait-boxes.service mollu-fetch-official-pictures.service)
copy_units_changed=""
for unit in "${copy_units[@]}"; do
  copy_units_changed+="$(write_if_changed "/usr/local/lib/systemd/system/$unit" 644 root:root < "$HERE/$unit")"
done
if [ -n "$units_changed" ] || [ -n "$import_unit_changed" ] || [ -n "$copy_units_changed" ]; then systemctl daemon-reload; fi
for unit in "${copy_units[@]}"; do
  if [ "$(systemctl is-enabled "$unit" 2> /dev/null || true)" = "masked" ]; then
    log "$unit is masked (an asset takedown); leaving it so"
  fi
done
# The daily automatic import (mollu-import-daily.timer and .service; the future schedule plan, Q7).
# Also in /usr/local/lib/systemd/system/: stopping the daily runs (for example when SchaleDB asks us
# to stop) masks the timer, and a masked timer stays masked and off here. Otherwise it is enabled
# and started; enabling it the first time runs nothing until 06:00.
daily_import_changed=""
for unit in mollu-import-daily.service mollu-import-daily.timer; do
  daily_import_changed+="$(write_if_changed "/usr/local/lib/systemd/system/$unit" 644 root:root < "$HERE/$unit")"
done
if [ -n "$daily_import_changed" ]; then systemctl daemon-reload; fi
if [ "$(systemctl is-enabled mollu-import-daily.timer 2> /dev/null || true)" = "masked" ]; then
  log "mollu-import-daily.timer is masked (the daily import is stopped); leaving it so"
else
  systemctl enable --now mollu-import-daily.timer
  # A changed schedule takes effect from the next start of the timer.
  if [ -n "$daily_import_changed" ]; then systemctl restart mollu-import-daily.timer; fi
fi
systemctl enable --now caddy mollu-backup.timer
# A new binary or unit needs a restart; a new Caddyfile only a reload.
if [ -n "$caddy_installed" ] || [ -n "$units_changed" ]; then
  systemctl restart caddy
elif [ -n "$caddy_changed" ]; then
  systemctl reload-or-restart caddy
fi
# The admin API must be on its socket, not on localhost:2019. A run that stopped between writing
# the files and restarting Caddy leaves the old process with the old admin address, and the next
# run sees nothing changed, so look every time.
caddy_admin_socket=/run/caddy/admin.sock
if [ ! -S "$caddy_admin_socket" ]; then
  log "restarting Caddy: no admin socket at $caddy_admin_socket"
  systemctl restart caddy
fi
for _ in $(seq 1 10); do
  if [ -S "$caddy_admin_socket" ]; then break; fi
  sleep 1
done
if [ ! -S "$caddy_admin_socket" ]; then
  echo "ERROR Caddy has no admin socket at $caddy_admin_socket" >&2
  exit 1
fi

# --- Asset mirror (only while the instance serves the assets) ----------------------------------
mirror_unit=/etc/systemd/system/mollu-assets-mirror.service
mirror_timer=/etc/systemd/system/mollu-assets-mirror.timer
if [ "$ASSETS_SERVED_BY" = server ]; then
  # Its own user, not in the mollu group (mollu-assets-mirror.service).
  id mollu-mirror > /dev/null 2>&1 || useradd --system --home-dir /nonexistent --no-create-home --shell /sbin/nologin mollu-mirror
  # Only what the mirror needs. config.env has other values (the backup health check address, the
  # ACME e-mail) that it has no use for. None of these is a secret, so 644.
  mirror_changed="$(
    printf 'ASSETS_BUCKET=%s\nAWS_DEFAULT_REGION=%s\nASSETS_SERVED_PREFIXES=%s\n' \
      "$ASSETS_BUCKET" "$REGION" "$ASSETS_SERVED_PREFIXES" | write_if_changed /etc/mollu/mirror.env 644 root:root
  )"
  mirror_changed+="$(write_if_changed /usr/local/bin/mollu-assets-mirror 755 root:root < "$HERE/mollu-assets-mirror.sh")"
  mirror_changed+="$(write_if_changed "$mirror_unit" 644 root:root < "$HERE/mollu-assets-mirror.service")"
  mirror_changed+="$(write_if_changed "$mirror_timer" 644 root:root < "$HERE/mollu-assets-mirror.timer")"
  if [ -n "$mirror_changed" ]; then systemctl daemon-reload; fi
  systemctl enable --now mollu-assets-mirror.timer
elif [ -e "$mirror_timer" ] || [ -e "$mirror_unit" ]; then
  # Back on CloudFront (the DNS check above passed, and the Caddy block is gone already).
  log "removing the asset mirror: CloudFront serves the assets"
  systemctl disable --now mollu-assets-mirror.timer || true
  systemctl stop mollu-assets-mirror.service || true
  rm -f "$mirror_unit" "$mirror_timer" /usr/local/bin/mollu-assets-mirror /etc/mollu/mirror.env
  systemctl daemon-reload
  systemctl reset-failed mollu-assets-mirror.service mollu-assets-mirror.timer 2> /dev/null || true
  rm -rf /var/lib/mollu-assets /var/cache/mollu-assets-mirror
fi

# --- Journal retention -------------------------------------------------------------------------
# At most 7 days of journal (spec 11.3: the privacy policy states it). A restart of journald keeps
# the entries and applies the limits at once.
mkdir -p /etc/systemd/journald.conf.d
journald_changed="$(write_if_changed /etc/systemd/journald.conf.d/mollu.conf 644 root:root < "$HERE/journald-mollu.conf")"
if [ -n "$journald_changed" ]; then
  log "applying the journal retention"
  systemctl restart systemd-journald
fi

# --- CloudWatch agent --------------------------------------------------------------------------
# The agent rewrites its own etc folder, so the source of truth is kept here.
cw_config=/etc/mollu/cloudwatch-agent.json
cw_changed="$(write_if_changed "$cw_config" 644 root:root < "$HERE/cloudwatch-agent.json")"
# The agent's switch to cwagent may drop the group mollu above (amazon-cloudwatch-agent-mollu.conf).
cw_dropin_dir=/etc/systemd/system/amazon-cloudwatch-agent.service.d
install -d -m 755 -o root -g root "$cw_dropin_dir"
cw_unit_changed="$(write_if_changed "$cw_dropin_dir/mollu.conf" 644 root:root < "$HERE/amazon-cloudwatch-agent-mollu.conf")"
if [ -n "$cw_unit_changed" ]; then systemctl daemon-reload; fi
if [ -n "$cw_changed" ] || [ -n "$cw_unit_changed" ] || ! systemctl is-active --quiet amazon-cloudwatch-agent; then
  log "starting the CloudWatch agent"
  /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -s -c "file:$cw_config"
fi

# --- The new JAR -------------------------------------------------------------------------------
# A new T4g in standard credit mode starts with no CPU credits and runs at its baseline, so the
# first start is slow. Wait up to five minutes.
health_ok() {
  local i
  for i in $(seq 1 150); do
    if [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/api/v1/health || true)" = "200" ]; then return 0; fi
    sleep 2
  done
  return 1
}
switch_to() {
  ln -sfn "$1" /opt/mollu/current.jar.new
  mv -T /opt/mollu/current.jar.new /opt/mollu/current.jar
}

previous="$(readlink -f /opt/mollu/current.jar 2> /dev/null || true)"
target="$RELEASE_DIR/mollu-archive.jar"
systemctl enable mollu > /dev/null 2>&1
if [ "$previous" = "$target" ] && [ -z "$app_env_changed" ] && [ -z "$units_changed" ] && systemctl is-active --quiet mollu; then
  log "release $RELEASE_ID is already running"
else
  log "starting release $RELEASE_ID"
  switch_to "$target"
  systemctl restart mollu
  if ! health_ok; then
    # The journal goes to the Run Command output only (log group /mollu/prod/deploy), not to the
    # public deploy log, which shows only the [install lines. No file: /var/log/mollu belongs to the
    # app, which could swap a file there for a link (see /var/log/mollu-backup above).
    log "release $RELEASE_ID failed the health check; the last journal lines are in the log group /mollu/prod/deploy"
    journalctl -u mollu -n 80 --no-pager 2>&1 || true
    if [ -n "$previous" ] && [ "$previous" != "$target" ] && [ -f "$previous" ]; then
      echo "ERROR release $RELEASE_ID failed the health check. Going back to $previous" >&2
      switch_to "$previous"
      systemctl restart mollu
      health_ok || echo "ERROR the previous release does not answer either" >&2
    else
      echo "ERROR release $RELEASE_ID failed the health check and there is no previous release" >&2
    fi
    exit 1
  fi
fi

# --- Card pictures: the worker and the daily cleanup (card pictures plan 3.4, 11.1 B) ------------
# After the new JAR, so the units never start an older JAR that has no such commands. In
# /usr/local/lib/systemd/system/ like the copy units, so a masked unit stays masked and off.
card_picture_changed=""
for unit in mollu-card-picture-worker.service mollu-card-picture-worker.path mollu-card-picture-worker.timer \
  mollu-clean-card-pictures.service mollu-clean-card-pictures.timer; do
  card_picture_changed+="$(write_if_changed "/usr/local/lib/systemd/system/$unit" 644 root:root < "$HERE/$unit")"
done
if [ -n "$card_picture_changed" ]; then systemctl daemon-reload; fi
for unit in mollu-card-picture-worker.path mollu-card-picture-worker.timer mollu-clean-card-pictures.timer; do
  if [ "$(systemctl is-enabled "$unit" 2> /dev/null || true)" = "masked" ]; then
    log "$unit is masked; leaving it so"
    continue
  fi
  systemctl enable --now "$unit"
  # A changed path or schedule takes effect from the next start.
  if [ -n "$card_picture_changed" ]; then systemctl restart "$unit"; fi
done

# --- Official pictures: the upload step (official picture fetch plan, section 3) -----------------
# After the new JAR, as the card picture units, and in /usr/local/lib/systemd/system/ so a masked unit
# stays masked. A saved request starts the fetch (the path unit), a fetch run starts the upload when it
# ends, and the two timers take what a run left.
official_picture_changed=""
for unit in mollu-upload-official-pictures.service mollu-upload-official-pictures.timer \
  mollu-fetch-official-pictures.timer mollu-fetch-official-pictures.path; do
  official_picture_changed+="$(write_if_changed "/usr/local/lib/systemd/system/$unit" 644 root:root < "$HERE/$unit")"
done
if [ -n "$official_picture_changed" ]; then systemctl daemon-reload; fi
for unit in mollu-upload-official-pictures.timer mollu-fetch-official-pictures.timer mollu-fetch-official-pictures.path; do
  # A takedown masks the timer (and the path unit) and its service together; either one masked leaves
  # them off (systemd will not start a timer or path unit whose service is masked).
  if [ "$(systemctl is-enabled "$unit" 2> /dev/null || true)" = "masked" ] ||
    [ "$(systemctl is-enabled "${unit%.*}.service" 2> /dev/null || true)" = "masked" ]; then
    log "$unit or its service is masked; leaving it so"
    continue
  fi
  systemctl enable --now "$unit"
  # A changed schedule or path takes effect from the next start.
  if [ -n "$official_picture_changed" ]; then systemctl restart "$unit"; fi
done

# --- Japan ranking import (japan ranking stats plan 4) ------------------------------------------
# Written and reloaded, never enabled here: a person enables the timer once the first fill is checked
# (sudo systemctl enable --now mollu-import-ranking.timer). In /usr/local/lib/systemd/system/ so that
# a mask (a stop request or a block) stays. A timer a person enabled is left on; a changed schedule
# takes effect from its next start.
ranking_changed=""
for unit in mollu-import-ranking.service mollu-import-ranking.timer mollu-import-ranking-hand.service; do
  ranking_changed+="$(write_if_changed "/usr/local/lib/systemd/system/$unit" 644 root:root < "$HERE/$unit")"
done
# The hand unit's options; empty until a person writes them (RANKING_ARGS=--season=YYYYMMDD).
if [ ! -f /etc/mollu/ranking-hand.env ]; then
  printf 'RANKING_ARGS=\n' | write_if_changed /etc/mollu/ranking-hand.env 640 root:mollu > /dev/null
fi
if [ -n "$ranking_changed" ]; then systemctl daemon-reload; fi
# A changed schedule reaches a timer a person turned on. Not when it or its service is masked (masked
# without --now, it can still be active): systemd refuses the restart and set -e would end the deploy
# after the new JAR is live.
if [ -n "$ranking_changed" ] && systemctl is-active --quiet mollu-import-ranking.timer; then
  # masked-runtime too (systemctl mask --runtime).
  if [[ "$(systemctl is-enabled mollu-import-ranking.timer 2> /dev/null || true)" == masked* ]] ||
    [[ "$(systemctl is-enabled mollu-import-ranking.service 2> /dev/null || true)" == masked* ]]; then
    log "mollu-import-ranking.timer or its service is masked; leaving it so"
  else
    systemctl restart mollu-import-ranking.timer
  fi
fi

# A first copy right away rather than at the timer's next run. Not waited for: a failure prints an
# ERROR line to the mirror's log, and the timer tries again.
if [ "$ASSETS_SERVED_BY" = server ]; then
  systemctl start --no-block mollu-assets-mirror.service || log "could not start the asset mirror; the timer tries again"
fi

# --- Keep the five newest releases, and always the running one --------------------------------
current_dir="$(dirname "$(readlink -f /opt/mollu/current.jar)")"
# shellcheck disable=SC2012
ls -1dt /opt/mollu/releases/*/ 2> /dev/null | sed 's|/$||' | tail -n +6 | while read -r old; do
  if [ "$old" != "$current_dir" ]; then rm -rf "$old"; fi
done

# --- The CloudWatch agent can read the logs ---------------------------------------------------
# Otherwise the app-errors, import-stale and card picture alarms watch nothing. Tested with the
# running agent's own uid, gid and groups from /proc: sudo -u or runuser would give cwagent its
# groups from /etc/group, which the agent may not have. Last, so the new release is in either way.
cw_agent_bin="$(readlink -f /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent)"
cw_pid=""
for _ in $(seq 1 30); do
  pid="$(systemctl show -p MainPID --value amazon-cloudwatch-agent)"
  # The unit's starter runs as root until it switches and execs the agent itself. After an
  # in-place upgrade of the agent without a restart, the link ends in " (deleted)".
  exe="$(readlink "/proc/$pid/exe" 2> /dev/null || true)"
  if [ "$pid" != 0 ] && [ "${exe% (deleted)}" = "$cw_agent_bin" ]; then
    cw_pid="$pid"
    break
  fi
  sleep 1
done
[ -n "$cw_pid" ] || { echo "ERROR the CloudWatch agent is not running" >&2; exit 1; }
cw_uid="$(awk '/^Uid:/ {print $3}' "/proc/$cw_pid/status")"
cw_gid="$(awk '/^Gid:/ {print $3}' "/proc/$cw_pid/status")"
cw_groups="$(awk '/^Groups:/ {for (i = 2; i <= NF; i++) printf "%s%s", (i > 2 ? "," : ""), $i}' "/proc/$cw_pid/status")"
as_agent() {
  if [ -n "$cw_groups" ]; then
    setpriv --reuid="$cw_uid" --regid="$cw_gid" --groups="$cw_groups" -- "$@"
  else
    setpriv --reuid="$cw_uid" --regid="$cw_gid" --clear-groups -- "$@"
  fi
}
for dir in /var/log/mollu /var/log/mollu-copy /var/log/mollu-fetch /var/log/mollu-ranking; do
  # mollu-copy appears with the first picture copy or card picture run, mollu-fetch with the first fetch,
  # mollu-ranking with the first ranking import.
  [ -d "$dir" ] || continue
  file="$(find "$dir" -maxdepth 1 -type f -name '*.log' -print -quit)"
  if ! as_agent test -x "$dir" || { [ -n "$file" ] && ! as_agent test -r "$file"; }; then
    echo "ERROR the CloudWatch agent (uid $cw_uid, groups ${cw_groups:-none}) cannot read ${file:-$dir}: its alarms are blind" >&2
    exit 1
  fi
done

log "done: release $RELEASE_ID, site $site"
