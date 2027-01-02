# Takes assets down from the asset CDN on request (plan step 4, section 8; the takedown procedure
# in the private operations guide). Deletes every version and delete marker under a key prefix in the
# asset bucket, then invalidates that path on CloudFront and waits until the edges have dropped it.
# Without -Apply it only counts what it would delete and changes nothing.
#
# While the instance serves the assets (terraform output assets_served_by is server, or -NoCdn),
# Caddy answers from a mirror of the bucket that a timer refreshes every ten minutes. Then the
# script invalidates only if a distribution exists too (var.assets_origin both), and waits until a
# removed key answers 404 at the asset address: up to 15 minutes, every 30 seconds.
#
# This is step 4 of the procedure. The takedown flag, the unit mask and the SQL come first, so that
# no copy writes the objects again.
#
# Run it on this PC with a person's AWS profile (aws sso login). The server's role may not delete
# old versions or invalidate. From the repository root:
#   powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\takedown-assets.ps1 -Prefix students/icon/
#   powershell -NoProfile -ExecutionPolicy Bypass -File infra\scripts\takedown-assets.ps1 -Prefix students/icon/ -Apply
#
# -Prefix          A key prefix: students/icon/ (one kind of asset) or students/icon/10000- (one
#                  student).
# -AllAssets       Every asset instead of a prefix (errors/, the CDN's own 404 body, stays). A
#                  switch and not -Prefix "": Windows PowerShell 5.1 drops an empty-string argument
#                  on its way to another program, powershell.exe -File included.
# -Bucket          The asset bucket. Default: terraform output assets_bucket.
# -DistributionId  The CloudFront distribution. Default: terraform output assets_distribution_id,
#                  which is empty while there is none; then nothing is invalidated.
# -NoCdn           The instance serves the assets (Caddy), whatever terraform output says.
# -BaseUrl         The CDN address, to see that a removed key now answers 404. Default: terraform
#                  output assets_base_url.
# -AwsProfile      The AWS CLI profile. Default: $env:AWS_PROFILE.
# -Apply           Delete and invalidate. Without it, nothing changes.
#
# Windows PowerShell 5.1 does not escape double quotes inside arguments to other programs, so the
# JSON for delete-objects is never on the command line: it goes through a UTF-8 file without a BOM
# (file://).
param(
    [string]$Prefix = "",
    [switch]$AllAssets,
    [string]$Bucket = "",
    [string]$DistributionId = "",
    [string]$BaseUrl = "",
    [string]$AwsProfile = "",
    [switch]$NoCdn,
    [switch]$Apply
)
$ErrorActionPreference = "Stop"

# The CDN's 404 body (Terraform's aws_s3_object.not_found). Never deleted here.
$keptPrefix = "errors/"
# delete-objects takes at most 1,000 keys per call.
$batchSize = 1000
# The asset prefixes the CDN serves, in step with local.asset_served_prefixes (assets.tf), which is
# also ASSETS_SERVED_PREFIXES in Parameter Store (what the instance mirrors and serves). Under any
# other prefix every key already answers 404.
$servedPrefixes = @("students/icon/", "students/collection/", "students/portrait/", "ui/terrain/", "ui/type/", "ui/class/", "ui/sprite/", "ui/coming-soon/", "ui/gacha/", "ui/gift-grade/", "ui/icons/terrain-aptitude/", "brand/", "bosses/banner/", "bosses/banner-insane/", "bosses/lobby-bg/", "bosses/portrait/", "events/banner/", "events/enter/", "events/main/", "events/logo/", "events/key-art/", "events/treasure/", "ost/cover/", "multi-floor-raids/", "enemies/drill/", "ui/timeattack-rules/", "ui/arena-maps/", "stories/main-volume/", "stories/main-chapter/", "ui/school/", "students/weapon/", "students/skill-icon/", "items/equipment/", "items/gear/", "items/gift/", "coupons/picture/", "ui/stack-help/", "items/currency/", "items/reward/", "ui/raid-grade/", "bosses/skill-icon/", "enemies/icon/", "recruitment/pickup/", "user/card-pictures/")

function Invoke-Native([string]$Exe, [string[]]$Arguments) {
    $output = & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe $($Arguments[0]) $($Arguments[1]) failed with exit code $LASTEXITCODE" }
    return $output
}

function Get-TerraformOutput([string]$Name) {
    $dir = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) "infra\terraform\prod"
    $value = & terraform "-chdir=$dir" output -raw $Name
    if ($LASTEXITCODE -ne 0 -or -not $value) {
        throw "terraform output $Name failed. Run terraform init in infra\terraform\prod, or pass it as a parameter."
    }
    return ([string]$value).Trim()
}

# Every version and delete marker under the prefix, as objects with Key and VersionId.
# list-object-versions pages through everything itself; --prefix is a plain string match.
function Get-Versions {
    $arguments = @("s3api", "list-object-versions", "--bucket", $Bucket, "--output", "json")
    # No --prefix for every asset; an empty-string argument would not reach aws anyway.
    if ($Prefix) { $arguments += @("--prefix", $Prefix) }
    $json = (Invoke-Native "aws" $arguments) -join "`n"
    $versions = @()
    $markers = @()
    if ($json.Trim()) {
        $listing = $json | ConvertFrom-Json
        if ($listing.Versions) { $versions = @($listing.Versions) }
        if ($listing.DeleteMarkers) { $markers = @($listing.DeleteMarkers) }
    }
    $keep = { -not $_.Key.StartsWith($keptPrefix) }
    return [pscustomobject]@{
        Versions = @($versions | Where-Object $keep | ForEach-Object { [pscustomobject]@{ Key = $_.Key; VersionId = $_.VersionId } })
        Markers  = @($markers | Where-Object $keep | ForEach-Object { [pscustomobject]@{ Key = $_.Key; VersionId = $_.VersionId } })
    }
}

# --- Check the input ---------------------------------------------------------------------------
if ($AllAssets -and $Prefix) { throw "Give -Prefix or -AllAssets, not both." }
if (-not $AllAssets -and -not $Prefix) { throw "Give -Prefix <key prefix>, such as students/icon/, or -AllAssets." }
# Keys follow AssetKeys in the server code: lowercase letters, digits and / _ . -
if ($Prefix -and ($Prefix -cnotmatch '^[a-z0-9][a-z0-9/_.-]*$' -or $Prefix.Contains("//") -or $Prefix.Contains(".."))) {
    throw "Prefix `"$Prefix`" is not a key prefix such as students/icon/ (lowercase letters, digits, / _ . -)."
}
if ($Prefix.StartsWith($keptPrefix)) {
    throw "$keptPrefix holds the CDN's own 404 body and is not taken down."
}
if ($AwsProfile) { $env:AWS_PROFILE = $AwsProfile }
if (-not $env:AWS_PROFILE) { Write-Warning "No AWS profile given and AWS_PROFILE is not set; the AWS CLI uses its default." }
# Read file:// as UTF-8 whatever the Windows code page (the keys are ASCII anyway).
$env:AWS_CLI_FILE_ENCODING = "UTF-8"

if (-not $Bucket) { $Bucket = Get-TerraformOutput "assets_bucket" }
# Who answers at the asset address. An older state has no such output: then CloudFront.
if ($NoCdn) { $servedBy = "server" }
else {
    try { $servedBy = Get-TerraformOutput "assets_served_by" }
    catch { $servedBy = "cloudfront" }
}
if ($servedBy -ne "server" -and $servedBy -ne "cloudfront") { throw "assets_served_by is $servedBy, not server or cloudfront." }
# Null (no distribution) while the instance alone serves; then terraform output -raw fails.
if (-not $DistributionId) {
    try { $DistributionId = Get-TerraformOutput "assets_distribution_id" }
    catch { $DistributionId = "" }
}
if ($servedBy -eq "cloudfront" -and -not $DistributionId) {
    throw "CloudFront serves the assets but there is no distribution ID. Pass -DistributionId, or -NoCdn if the instance serves them."
}
if (-not $BaseUrl) {
    try { $BaseUrl = Get-TerraformOutput "assets_base_url" }
    catch { Write-Warning "No -BaseUrl and no terraform output: the 404 check at the end is skipped." }
}
if ($BaseUrl -and -not $BaseUrl.EndsWith("/")) { $BaseUrl += "/" }

$invalidationPath = "/" + $Prefix + "*"
if ($Prefix) { $scope = $Prefix } else { $scope = "(every asset but $keptPrefix)" }

# --- Count -------------------------------------------------------------------------------------
$found = Get-Versions
$keys = @($found.Versions + $found.Markers | ForEach-Object { $_.Key } | Sort-Object -CaseSensitive -Unique)
# Keys the CDN may have served come first, for the examples and the 404 check at the end: those
# under a served prefix ($servedPrefixes). The sort above would otherwise mix in keys under a
# prefix that is not served, and put _ names first. A name that starts with _ is a write probe
# (S3AssetStore.checkWritable: <prefix>_probe-<hex>), left only as an old version and never served.
# A 404 for a key the CDN never served proves nothing.
$servedKeys = @($keys | Where-Object {
        $key = $_
        -not (($key -split "/")[-1].StartsWith("_")) -and @($servedPrefixes | Where-Object { $key.StartsWith($_) }).Count -gt 0
    })
$otherKeys = @($keys | Where-Object { $servedKeys -cnotcontains $_ })
$keys = @($servedKeys + $otherKeys)
Write-Host "Bucket:           $Bucket"
Write-Host "Served by:        $servedBy"
if ($DistributionId) { Write-Host "Distribution:     $DistributionId" } else { Write-Host "Distribution:     (none, nothing to invalidate)" }
Write-Host "Prefix:           $scope"
Write-Host ("Object versions:  {0} ({1} keys)" -f $found.Versions.Count, $keys.Count)
Write-Host "Delete markers:   $($found.Markers.Count)"
if ($DistributionId) { Write-Host "Invalidation:     $invalidationPath" }
foreach ($key in ($keys | Select-Object -First 5)) { Write-Host "  e.g. $key" }

if (-not $Apply) {
    Write-Host "Dry run: nothing was changed. Run again with -Apply to delete these and invalidate."
    exit 0
}

# --- Delete every version and delete marker ----------------------------------------------------
# All of them, not only the current objects: "aws s3 rm" on a versioned bucket only adds a delete
# marker and keeps the picture as an old version.
$all = @($found.Versions + $found.Markers)
$work = Join-Path ([IO.Path]::GetTempPath()) ("mollu-takedown-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Path $work | Out-Null
$utf8NoBom = New-Object Text.UTF8Encoding $false
try {
    for ($start = 0; $start -lt $all.Count; $start += $batchSize) {
        $end = [Math]::Min($start + $batchSize, $all.Count) - 1
        $batch = @($all[$start..$end])
        $json = @{ Objects = $batch; Quiet = $true } | ConvertTo-Json -Depth 5 -Compress
        $file = Join-Path $work ("delete-{0}.json" -f $start)
        [IO.File]::WriteAllText($file, $json, $utf8NoBom)
        $result = (Invoke-Native "aws" @("s3api", "delete-objects", "--bucket", $Bucket, "--delete", "file://$file", "--output", "json")) -join "`n"
        if ($result.Trim()) {
            $errors = @(($result | ConvertFrom-Json).Errors | Where-Object { $_ })
            if ($errors.Count -gt 0) {
                $first = $errors[0]
                throw "delete-objects refused $($errors.Count) of $($batch.Count), e.g. $($first.Key) $($first.VersionId): $($first.Code) $($first.Message)"
            }
        }
        Write-Host "Deleted $($batch.Count) versions and delete markers."
    }
}
finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}

$left = Get-Versions
if ($left.Versions.Count -ne 0 -or $left.Markers.Count -ne 0) {
    throw "Still $($left.Versions.Count) versions and $($left.Markers.Count) delete markers under the prefix. Is a copy still writing? Check the flag and the unit mask, then run this again."
}
Write-Host "No versions or delete markers are left under the prefix."

# --- Invalidate --------------------------------------------------------------------------------
# After the delete, not before: otherwise an edge could fetch the object again in between. Also
# when nothing was left to delete, so that a run cut short after the delete is finished here.
# Only when a distribution exists (also while the instance still answers, var.assets_origin both).
if ($DistributionId) {
    $invalidationId = (Invoke-Native "aws" @("cloudfront", "create-invalidation", "--distribution-id", $DistributionId,
            "--paths", $invalidationPath, "--query", "Invalidation.Id", "--output", "text") | Out-String).Trim()
    Write-Host "Invalidation $invalidationId sent for $invalidationPath. Waiting until it completes (checks every 20 s)..."
    & aws cloudfront wait invalidation-completed --distribution-id $DistributionId --id $invalidationId
    if ($LASTEXITCODE -ne 0) {
        throw "The invalidation did not complete in the waiter's time. Run: aws cloudfront wait invalidation-completed --distribution-id $DistributionId --id $invalidationId"
    }
    Write-Host "Invalidation completed."
}

# --- A removed key answers 404 -----------------------------------------------------------------
# $keys[0] is a key the CDN may have served when there is one (see Count above).
# curl.exe, not curl: in Windows PowerShell 5.1 curl is Invoke-WebRequest.
# While the instance serves, the file goes when the mirror next runs (every ten minutes), so ask
# again every 30 seconds for up to 15 minutes.
if ($BaseUrl -and $keys.Count -gt 0) {
    $url = $BaseUrl + $keys[0]
    if ($servedBy -eq "server") { $tries = 30 } else { $tries = 1 }
    for ($try = 1; $try -le $tries; $try++) {
        $code = (& curl.exe --silent --head --max-time 20 --output NUL --write-out "%{http_code}" $url | Out-String).Trim()
        if ($code -eq "404") { break }
        if ($try -lt $tries) {
            Write-Host "$url answered $code; waiting for the mirror (try $try of $tries)..."
            Start-Sleep -Seconds 30
        }
    }
    if ($code -ne "404") {
        if ($servedBy -eq "server") {
            throw ("$url answered $code, not 404, after 15 minutes. In Session Manager on the instance, run " +
                "'sudo systemctl start mollu-assets-mirror' and read /var/log/mollu-mirror/mirror.log. If the file is " +
                "still there, delete it under /var/lib/mollu-assets/ as root.")
        }
        throw "$url answered $code, not 404."
    }
    Write-Host "$url answers 404."
    if ($servedKeys.Count -eq 0) {
        Write-Host "The CDN never served these keys, so this 404 shows nothing about the delete; the empty listing above does."
    }
}
Write-Host "Done. Record the takedown (date and prefix) in the private operations guide."
