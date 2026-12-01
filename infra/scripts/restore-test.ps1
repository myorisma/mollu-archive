# Restores the newest production backup into a throwaway database on this PC and checks it
# (spec 9.3, the private operations guide). Run from the repository root: .\mollu restore-test
#
# Needs, in .env:
#   RESTORE_BACKUP_BUCKET  the backups bucket (terraform output backups_bucket)
#   RESTORE_AWS_PROFILE    an AWS CLI profile that may read it (aws sso login --profile ...)
#   RESTORE_PG_BIN         folder with pg_restore and psql 18, e.g. C:\Program Files\PostgreSQL\18\bin
#   RESTORE_PG_USER        a local role that may create databases
#   RESTORE_PG_PASSWORD    its password
# Optional: -Key daily/20261126T190000Z.dump to restore a given backup instead of the newest.
param(
    [string]$Key = ""
)
$ErrorActionPreference = "Stop"

function Read-DotEnv([string]$Path) {
    $values = @{}
    if (Test-Path $Path) {
        foreach ($line in Get-Content $Path) {
            if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { $values[$Matches[1]] = $Matches[2] }
        }
    }
    return $values
}

function Get-Setting([hashtable]$EnvFile, [string]$Name) {
    $value = [Environment]::GetEnvironmentVariable($Name)
    if (-not $value) { $value = $EnvFile[$Name] }
    if (-not $value) { throw "$Name is not set. Put it in .env (see .env.example)." }
    return $value
}

function Invoke-Native([string]$Exe, [string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe failed with exit code $LASTEXITCODE" }
}

$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$dotEnv = Read-DotEnv (Join-Path $root ".env")
$bucket = Get-Setting $dotEnv "RESTORE_BACKUP_BUCKET"
$profile = Get-Setting $dotEnv "RESTORE_AWS_PROFILE"
$pgBin = Get-Setting $dotEnv "RESTORE_PG_BIN"
$env:PGUSER = Get-Setting $dotEnv "RESTORE_PG_USER"
$env:PGPASSWORD = Get-Setting $dotEnv "RESTORE_PG_PASSWORD"
$env:PGHOST = "localhost"
$psql = Join-Path $pgBin "psql.exe"
$pgRestore = Join-Path $pgBin "pg_restore.exe"

if (-not $Key) {
    $Key = & aws s3api list-objects-v2 --bucket $bucket --prefix daily/ --profile $profile `
        --query "sort_by(Contents[?ends_with(Key, '.dump')], &LastModified)[-1].Key" --output text
    if ($LASTEXITCODE -ne 0 -or -not $Key -or $Key -eq "None") { throw "No backup found under daily/ in $bucket" }
}
Write-Host "Backup: s3://$bucket/$Key"

$work = Join-Path ([IO.Path]::GetTempPath()) ("mollu-restore-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Path $work | Out-Null
$dump = Join-Path $work "db.dump"
$database = "mollu_restore_test_" + (Get-Date -Format "yyyyMMddHHmmss")
$created = $false
try {
    Invoke-Native "aws" @("s3", "cp", "s3://$bucket/$Key", $dump, "--profile", $profile, "--only-show-errors")
    Write-Host ("Size: {0:N0} bytes" -f (Get-Item $dump).Length)

    # Sessions (plan step 5, section 4). mollu-backup dumps the two session tables without their
    # rows: a backup must not bring live session ids or a pending sign-up's Google subject to this
    # PC. pg_dump takes a pattern that matches nothing without a word, so look at the table of
    # contents before anything is restored. It lists TABLE DATA even for an empty table.
    $toc = & $pgRestore --list $dump
    if ($LASTEXITCODE -ne 0) { throw "Could not list the contents of the backup." }
    $sessionData = @($toc | Where-Object { $_ -match '^\d+; \d+ \d+ TABLE DATA public spring_session(_attributes)? ' })
    if ($sessionData.Count -gt 0) {
        throw "The backup has TABLE DATA for spring_session or spring_session_attributes, so nothing was restored. mollu-backup must dump both tables with --exclude-table-data."
    }

    Invoke-Native $psql @("-X", "-q", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", "create database $database")
    $created = $true
    # --no-owner: the production role mollu_app need not exist here.
    Invoke-Native $pgRestore @("--dbname=$database", "--no-owner", "--no-privileges", "--exit-on-error", $dump)

    $version = & $psql -X -tA -d $database -c "select version from flyway_schema_history where success and version is not null order by installed_rank desc limit 1"
    if ($LASTEXITCODE -ne 0 -or -not $version) { throw "The restored database has no Flyway history." }
    $tables = & $psql -X -tA -d $database -c "select count(*) from information_schema.tables where table_schema = 'public'"
    Write-Host "Restored into $database. Migration version $version, $tables tables in public."

    # The session tables themselves are there from migration 4 on. Without them a later migration
    # moved the sessions, and the exclusions in mollu-backup.sh and the check above match nothing.
    # Only the counts are read, never a row.
    $hasSessions = & $psql -X -tA -d $database -c "select to_regclass('public.spring_session') is not null"
    if ($LASTEXITCODE -ne 0) { throw "Could not look for spring_session." }
    if ($hasSessions -eq "t") {
        $sessionCounts = & $psql -X -tA -F " " -d $database -c "select (select count(*) from public.spring_session), (select count(*) from public.spring_session_attributes)"
        if ($LASTEXITCODE -ne 0 -or -not $sessionCounts) { throw "Could not count the session rows." }
        $counts = "$sessionCounts".Trim() -split " "
        if ($counts.Count -ne 2 -or $counts[0] -ne "0" -or $counts[1] -ne "0") {
            throw "The backup holds session rows (spring_session, spring_session_attributes: $sessionCounts). mollu-backup must dump both tables with --exclude-table-data."
        }
        Write-Host "Sessions: the two session tables are in the backup without their rows."
    }
    elseif ([int]("$version".Trim() -split '\.')[0] -ge 4) {
        throw "No public.spring_session table in a backup at migration $version. If a migration moved or renamed the session tables, change the exclusions in mollu-backup.sh and the session checks here to match."
    }
    else {
        Write-Host "Sessions: no spring_session table (a backup from before migration 4)."
    }

    # Takedown flags (plan step 4, section 8). A dump from before a takedown has none and brings
    # the image keys back, so after a real restore the takedowns in the record in
    # the private operations guide that were not reopened are done again. Printed every week so that
    # the two can be compared. Only ASCII columns: the note may be Korean.
    $hasFlags = & $psql -X -tA -d $database -c "select to_regclass('public.operation_flags') is not null"
    if ($LASTEXITCODE -ne 0) { throw "Could not look for operation_flags." }
    if ($hasFlags -eq "t") {
        $flags = @(& $psql -X -tA -F " " -d $database -c "select flag, case when scope = '' then '(all)' else scope end, to_char(set_at at time zone 'Asia/Seoul', 'YYYY-MM-DD') from operation_flags order by set_at, flag, scope" |
            Where-Object { $_ })
        if ($LASTEXITCODE -ne 0) { throw "Could not read operation_flags." }
        if ($flags.Count -eq 0) {
            Write-Host "Takedown flags: none."
        }
        else {
            Write-Host "Takedown flags (flag, scope, set on):"
            foreach ($flag in $flags) { Write-Host "  $flag" }
        }
    }
    else {
        Write-Host "Takedown flags: no operation_flags table (a backup from before migration 3)."
    }

    # One-student takedowns have no flag (a scope ends in /). They are an admin correction that
    # empties the student's image source, which stops all three picture kinds (icon, collection,
    # portrait), so list those too, for the record's students/<kind>/<id>- rows. Such a correction
    # may also have another reason; its note says which.
    $hasCorrections = & $psql -X -tA -d $database -c "select to_regclass('public.base_data_corrections') is not null"
    if ($LASTEXITCODE -ne 0) { throw "Could not look for base_data_corrections." }
    if ($hasCorrections -eq "t") {
        $cleared = @(& $psql -X -tA -F " " -d $database -c "select entity_key, to_char(updated_at at time zone 'Asia/Seoul', 'YYYY-MM-DD') from base_data_corrections where entity = 'student' and field = 'imageSourceUrl' and origin = 'admin' and corrected_value = 'null'::jsonb order by updated_at, entity_key" |
            Where-Object { $_ })
        if ($LASTEXITCODE -ne 0) { throw "Could not read base_data_corrections." }
        if ($cleared.Count -eq 0) {
            Write-Host "Picture sources (icon, collection, portrait) cleared by an admin correction: none."
        }
        else {
            Write-Host "Picture sources (icon, collection, portrait) cleared by an admin correction (student, since):"
            foreach ($row in $cleared) { Write-Host "  $row" }
        }
    }
    else {
        Write-Host "Picture sources cleared by an admin correction: no base_data_corrections table (a backup from before migration 2)."
    }
    Write-Host "Compare both lists with the takedown record in the private operations guide."
    Write-Host "OK: the backup restores."
}
finally {
    # The downloaded dump is production data: remove it first, whatever happens next.
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
    # The restored database is a copy of production data too. DROP DATABASE must be the only
    # statement: psql -c runs a string of several statements as one transaction, and DROP DATABASE
    # cannot run inside a transaction block. psql reports a failed statement by its exit code, not
    # by throwing, so look at that.
    if ($created) {
        $ErrorActionPreference = "Continue"
        & $psql -X -q -d postgres -c "drop database if exists $database" | Out-Null
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "Could not drop $database. It holds a copy of production data: drop it by hand (drop database $database)."
        }
        else {
            Write-Host "Dropped $database."
        }
    }
}
