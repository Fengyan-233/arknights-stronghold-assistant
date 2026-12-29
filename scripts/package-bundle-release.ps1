<#
.SYNOPSIS
    Validates data/dist static bundle artifacts and stages a portable release folder.

.DESCRIPTION
    Windows PowerShell 5.1 script that validates data/dist/bundle.json and
    data/dist/manifest.json, verifies SHA-256 via Get-FileHash, generates
    data_version.txt, and outputs a clean portable directory at
    release-out/bundle-latest/ ready for GitHub Release upload or direct
    WeChat/QQ offline sharing.

.PARAMETER DistDir
    Source directory containing bundle.json and manifest.json (default: <repo>/data/dist).

.PARAMETER OutDir
    Destination staging directory (default: <repo>/release-out/bundle-latest).

.PARAMETER BundleUrl
    Optional static download URL to inject as bundleUrl into staged manifest.json.
#>

[CmdletBinding()]
param(
    [string]$DistDir = "",
    [string]$OutDir = "",
    [string]$BundleUrl = ""
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($DistDir)) {
    $DistDir = Join-Path $repoRoot "data\dist"
}
if ([string]::IsNullOrWhiteSpace($OutDir)) {
    $OutDir = Join-Path $repoRoot "release-out\bundle-latest"
}

$bundleSrc = Join-Path $DistDir "bundle.json"
$manifestSrc = Join-Path $DistDir "manifest.json"

if (-not (Test-Path -LiteralPath $bundleSrc)) {
    Write-Error "Missing bundle file: $bundleSrc. Run 'python -m weishu_pipeline build' first."
    exit 1
}
if (-not (Test-Path -LiteralPath $manifestSrc)) {
    Write-Error "Missing manifest file: $manifestSrc. Run 'python -m weishu_pipeline build' first."
    exit 1
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

Write-Host "[1/4] Reading and validating manifest.json & bundle.json..." -ForegroundColor Cyan
$manifestText = [System.IO.File]::ReadAllText($manifestSrc, [System.Text.Encoding]::UTF8)
$bundleText = [System.IO.File]::ReadAllText($bundleSrc, [System.Text.Encoding]::UTF8)

$manifest = $manifestText | ConvertFrom-Json
$bundle = $bundleText | ConvertFrom-Json

$requiredFields = @(
    "schemaVersion",
    "bundleVersion",
    "gameDataVersion",
    "seasonId",
    "patchVersion",
    "sha256"
)
foreach ($field in $requiredFields) {
    $val = $manifest.$field
    if ([string]::IsNullOrWhiteSpace([string]$val)) {
        Write-Error "manifest.json is missing required field '$field'."
        exit 1
    }
}

if ($null -eq $bundle.manifest) {
    Write-Error "bundle.json is missing top-level 'manifest' object."
    exit 1
}
if ([string]$bundle.manifest.bundleVersion -ne [string]$manifest.bundleVersion) {
    Write-Error "Version mismatch: manifest.json=$($manifest.bundleVersion), bundle.json=$($bundle.manifest.bundleVersion)."
    exit 1
}
if ([string]$bundle.manifest.patchVersion -ne [string]$manifest.patchVersion) {
    Write-Error "Patch mismatch: manifest.json=$($manifest.patchVersion), bundle.json=$($bundle.manifest.patchVersion)."
    exit 1
}

Write-Host "[2/4] Verifying SHA-256 checksum via Get-FileHash..." -ForegroundColor Cyan
$actualHash = (Get-FileHash -LiteralPath $bundleSrc -Algorithm SHA256).Hash.ToLowerInvariant()
$expectedHash = ([string]$manifest.sha256).Trim().ToLowerInvariant()

if ($actualHash -ne $expectedHash) {
    Write-Error "SHA-256 verification FAILED! Expected=$expectedHash Actual=$actualHash"
    exit 1
}
Write-Host "      SHA-256 OK: $actualHash" -ForegroundColor Green

Write-Host "[3/4] Staging portable release folder: $OutDir" -ForegroundColor Cyan
if (Test-Path -LiteralPath $OutDir) {
    Remove-Item -LiteralPath $OutDir -Recurse -Force
}
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null

$bundleDst = Join-Path $OutDir "bundle.json"
$manifestDst = Join-Path $OutDir "manifest.json"
$versionDst = Join-Path $OutDir "data_version.txt"

Copy-Item -LiteralPath $bundleSrc -Destination $bundleDst -Force

if (-not [string]::IsNullOrWhiteSpace($BundleUrl)) {
    if ($manifest.PSObject.Properties.Name -contains "bundleUrl") {
        $manifest.bundleUrl = $BundleUrl
    } else {
        $manifest | Add-Member -NotePropertyName "bundleUrl" -NotePropertyValue $BundleUrl
    }
    $updatedManifestJson = $manifest | ConvertTo-Json -Depth 10
    [System.IO.File]::WriteAllText($manifestDst, $updatedManifestJson + "`n", $utf8NoBom)
} else {
    Copy-Item -LiteralPath $manifestSrc -Destination $manifestDst -Force
}

$stagedHash = (Get-FileHash -LiteralPath $bundleDst -Algorithm SHA256).Hash.ToLowerInvariant()
if ($stagedHash -ne $expectedHash) {
    Write-Error "Staged bundle SHA-256 verification failed! Expected=$expectedHash Actual=$stagedHash"
    exit 1
}

$versionLines = @(
    "bundleVersion=$($manifest.bundleVersion)",
    "patchVersion=$($manifest.patchVersion)",
    "gameDataVersion=$($manifest.gameDataVersion)",
    "seasonId=$($manifest.seasonId)",
    "schemaVersion=$($manifest.schemaVersion)",
    "sha256=$stagedHash"
)
[System.IO.File]::WriteAllText($versionDst, ($versionLines -join "`n") + "`n", $utf8NoBom)

Write-Host "[4/4] Release bundle staged successfully!" -ForegroundColor Green

$bundleSizeKb = [Math]::Round((Get-Item -LiteralPath $bundleDst).Length / 1KB, 1)
$archetypeCount = 0
if ($null -ne $bundle.archetypes) {
    $archetypeCount = @($bundle.archetypes).Count
}
$unitCount = 0
if ($null -ne $bundle.units) {
    $unitCount = @($bundle.units).Count
}
$bondCount = 0
if ($null -ne $bundle.bonds) {
    $bondCount = @($bundle.bonds).Count
}

Write-Host ""
Write-Host "================ Bundle Release Summary ================" -ForegroundColor Yellow
Write-Host "  Output Dir    : $OutDir"
Write-Host "  Bundle Ver    : $($manifest.bundleVersion) (Patch $($manifest.patchVersion))"
Write-Host "  Game Data Ver : $($manifest.gameDataVersion)"
Write-Host "  Schema Ver    : $($manifest.schemaVersion)"
Write-Host "  Contents      : $bondCount bonds / $unitCount units / $archetypeCount archetypes ($bundleSizeKb KB)"
Write-Host "  SHA-256       : $stagedHash"
Write-Host "  Files Ready   : bundle.json, manifest.json, data_version.txt"
Write-Host "========================================================" -ForegroundColor Yellow
Write-Host "Next steps:"
Write-Host "  - Online hot-update: upload all 3 files to GitHub Release or static hosting."
Write-Host "  - Offline sharing  : send bundle.json directly via WeChat/QQ for manual import."
exit 0
