<#
.SYNOPSIS
    Checks (and optionally installs) M4 Windows/Android packaging toolchains.

.DESCRIPTION
    Safe Windows PowerShell 5.1 helper script for Stronghold Protocol M4 builds.
    Runs in read-only check mode by default (-CheckOnly) and NEVER modifies the
    system unless the user explicitly passes -InstallRust or -InstallAndroidSdk.

.PARAMETER CheckOnly
    Explicitly run read-only environment inspection (default behavior when no
    -Install* switch is specified).

.PARAMETER InstallRust
    Opt-in switch to install Rustup (rustc + cargo) via winget when missing.

.PARAMETER InstallAndroidSdk
    Opt-in switch to install Android Studio / SDK tools via winget when missing.
#>

[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [switch]$InstallRust,
    [switch]$InstallAndroidSdk
)

$ErrorActionPreference = "Stop"

# Default to strict check-only mode unless an explicit -Install* switch is set
if ($CheckOnly -or (-not $InstallRust -and -not $InstallAndroidSdk)) {
    $isCheckOnly = $true
} else {
    $isCheckOnly = $false
}

function Find-Executable {
    param(
        [string]$CommandName,
        [string[]]$FallbackPaths = @()
    )
    $cmd = Get-Command $CommandName -ErrorAction SilentlyContinue
    if ($null -ne $cmd) {
        return $cmd.Source
    }
    foreach ($candidate in $FallbackPaths) {
        if (-not [string]::IsNullOrWhiteSpace($candidate) -and (Test-Path -LiteralPath $candidate)) {
            return $candidate
        }
    }
    return $null
}

function Get-ToolVersionLine {
    param(
        [string]$ExePath,
        [string[]]$Arguments
    )
    try {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        $output = & $ExePath @Arguments 2>&1 | Select-Object -First 1
        $ErrorActionPreference = $prevPref
        return ([string]$output).Trim()
    } catch {
        return "detected"
    }
}

function Check-WebView2 {
    $regPaths = @(
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
        "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
        "HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    )
    foreach ($path in $regPaths) {
        if (Test-Path $path) {
            try {
                $props = Get-ItemProperty -Path $path -ErrorAction SilentlyContinue
                if ($null -ne $props -and -not [string]::IsNullOrWhiteSpace([string]$props.pv)) {
                    return [string]$props.pv
                }
            } catch {
                # continue searching
            }
        }
    }
    return $null
}

function Check-MsvcBuildTools {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio\Installer\vswhere.exe"
    if (Test-Path -LiteralPath $vswhere) {
        try {
            $installPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
            if (-not [string]::IsNullOrWhiteSpace([string]$installPath)) {
                $displayName = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property displayName 2>$null
                return "$displayName ($installPath)"
            }
        } catch {
            # fall back to cl.exe check
        }
    }
    $clPath = Find-Executable -CommandName "cl.exe"
    if ($null -ne $clPath) {
        return "cl.exe ($clPath)"
    }
    return $null
}

function Check-AndroidSdk {
    $candidates = @()
    if (-not [string]::IsNullOrWhiteSpace($env:ANDROID_HOME)) {
        $candidates += $env:ANDROID_HOME
    }
    if (-not [string]::IsNullOrWhiteSpace($env:ANDROID_SDK_ROOT)) {
        $candidates += $env:ANDROID_SDK_ROOT
    }
    if (-not [string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
        $candidates += (Join-Path $env:LOCALAPPDATA "Android\Sdk")
    }
    foreach ($dir in $candidates) {
        if (Test-Path -LiteralPath $dir) {
            $hasPlatforms = Test-Path -LiteralPath (Join-Path $dir "platforms")
            $hasPlatformTools = Test-Path -LiteralPath (Join-Path $dir "platform-tools")
            if ($hasPlatforms -or $hasPlatformTools) {
                return $dir
            }
        }
    }
    return $null
}

$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
$rustcPath = Find-Executable -CommandName "rustc" -FallbackPaths @((Join-Path $cargoBin "rustc.exe"))
$cargoPath = Find-Executable -CommandName "cargo" -FallbackPaths @((Join-Path $cargoBin "cargo.exe"))
$javaPath = Find-Executable -CommandName "java" -FallbackPaths @(
    $(if (-not [string]::IsNullOrWhiteSpace($env:JAVA_HOME)) { Join-Path $env:JAVA_HOME "bin\java.exe" } else { "" })
)
$androidSdkPath = Check-AndroidSdk
$webview2Version = Check-WebView2
$msvcInfo = Check-MsvcBuildTools

$results = @(
    [PSCustomObject]@{
        Tool    = "rustc"
        Target  = "Desktop (.exe)"
        Present = ($null -ne $rustcPath)
        Detail  = $(if ($null -ne $rustcPath) { Get-ToolVersionLine -ExePath $rustcPath -Arguments @("--version") } else { "Not found" })
    },
    [PSCustomObject]@{
        Tool    = "cargo"
        Target  = "Desktop (.exe)"
        Present = ($null -ne $cargoPath)
        Detail  = $(if ($null -ne $cargoPath) { Get-ToolVersionLine -ExePath $cargoPath -Arguments @("--version") } else { "Not found" })
    },
    [PSCustomObject]@{
        Tool    = "WebView2"
        Target  = "Desktop (.exe)"
        Present = ($null -ne $webview2Version)
        Detail  = $(if ($null -ne $webview2Version) { "Runtime $webview2Version" } else { "Not found in registry" })
    },
    [PSCustomObject]@{
        Tool    = "MSVC Build Tools"
        Target  = "Desktop (.exe)"
        Present = ($null -ne $msvcInfo)
        Detail  = $(if ($null -ne $msvcInfo) { $msvcInfo } else { "VC++ x86/x64 Build Tools not found" })
    },
    [PSCustomObject]@{
        Tool    = "java (JDK 17+)"
        Target  = "Android (.apk)"
        Present = ($null -ne $javaPath)
        Detail  = $(if ($null -ne $javaPath) { Get-ToolVersionLine -ExePath $javaPath -Arguments @("-version") } else { "Not found" })
    },
    [PSCustomObject]@{
        Tool    = "ANDROID_HOME"
        Target  = "Android (.apk)"
        Present = ($null -ne $androidSdkPath)
        Detail  = $(if ($null -ne $androidSdkPath) { $androidSdkPath } else { "ANDROID_HOME / LocalAppData\Android\Sdk not found" })
    }
)

Write-Host ""
Write-Host "================ M4 Dual-Platform Toolchain Check ================" -ForegroundColor Cyan
foreach ($row in $results) {
    $badge = if ($row.Present) { "[OK]     " } else { "[MISSING]" }
    $color = if ($row.Present) { "Green" } else { "Yellow" }
    Write-Host ("  {0} {1,-18} ({2,-14}) : {3}" -f $badge, $row.Tool, $row.Target, $row.Detail) -ForegroundColor $color
}
Write-Host "==================================================================" -ForegroundColor Cyan

$desktopReady = ($null -ne $rustcPath) -and ($null -ne $cargoPath) -and ($null -ne $webview2Version) -and ($null -ne $msvcInfo)
$androidReady = ($null -ne $javaPath) -and ($null -ne $androidSdkPath)

Write-Host ("  Local Windows Tauri .exe build ready : {0}" -f $(if ($desktopReady) { "YES" } else { "NO (use GitHub Actions or install missing tools below)" }))
Write-Host ("  Local Android Capacitor .apk ready   : {0}" -f $(if ($androidReady) { "YES" } else { "NO (use GitHub Actions or install missing tools below)" }))
Write-Host ""

if ($isCheckOnly) {
    if (-not $desktopReady -or -not $androidReady) {
        Write-Host "Install hints (CheckOnly mode: no changes were made):" -ForegroundColor Cyan
        if ($null -eq $rustcPath -or $null -eq $cargoPath) {
            Write-Host "  - Rust (rustc + cargo):"
            Write-Host "      winget install --id Rustlang.Rustup -e"
            Write-Host "      # or re-run: powershell -ExecutionPolicy Bypass -File scripts\install-m4-toolchains.ps1 -InstallRust"
        }
        if ($null -eq $msvcInfo) {
            Write-Host "  - MSVC C++ Build Tools:"
            Write-Host "      winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override `"--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended`""
        }
        if ($null -eq $webview2Version) {
            Write-Host "  - WebView2 Runtime:"
            Write-Host "      winget install --id Microsoft.EdgeWebView2Runtime -e"
        }
        if ($null -eq $javaPath) {
            Write-Host "  - JDK 17:"
            Write-Host "      winget install --id Microsoft.OpenJDK.17 -e"
        }
        if ($null -eq $androidSdkPath) {
            Write-Host "  - Android SDK (API 35):"
            Write-Host "      winget install --id Google.AndroidStudio -e"
            Write-Host "      # Then install Android SDK Platform 35 & Build-Tools 35.0.0 and set ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
            Write-Host "      # or re-run: powershell -ExecutionPolicy Bypass -File scripts\install-m4-toolchains.ps1 -InstallAndroidSdk"
        }
        Write-Host ""
        Write-Host "Tip: Zero-install cloud builds are available via GitHub Actions (.github/workflows/build-release.yml)." -ForegroundColor DarkGray
    }
    exit 0
}

$wingetPath = Find-Executable -CommandName "winget"
if ($null -eq $wingetPath) {
    Write-Error "winget is not available on this machine. Please install missing toolchains manually."
    exit 1
}

if ($InstallRust) {
    if ($null -ne $rustcPath -and $null -ne $cargoPath) {
        Write-Host "Rust (rustc + cargo) is already installed. Skipping." -ForegroundColor Green
    } else {
        Write-Host "Installing Rustup via winget..." -ForegroundColor Cyan
        & $wingetPath install --id Rustlang.Rustup -e --accept-source-agreements --accept-package-agreements
        if ($LASTEXITCODE -ne 0) {
            Write-Error "winget failed to install Rustlang.Rustup (exit code $LASTEXITCODE)."
            exit $LASTEXITCODE
        }
        Write-Host "Rustup installed. Restart your shell so %USERPROFILE%\.cargo\bin is on PATH." -ForegroundColor Green
    }
}

if ($InstallAndroidSdk) {
    if ($null -eq $javaPath) {
        Write-Host "Installing Microsoft OpenJDK 17 via winget..." -ForegroundColor Cyan
        & $wingetPath install --id Microsoft.OpenJDK.17 -e --accept-source-agreements --accept-package-agreements
        if ($LASTEXITCODE -ne 0) {
            Write-Error "winget failed to install Microsoft.OpenJDK.17 (exit code $LASTEXITCODE)."
            exit $LASTEXITCODE
        }
    }
    if ($null -ne $androidSdkPath) {
        Write-Host "Android SDK already detected at $androidSdkPath. Skipping Android Studio install." -ForegroundColor Green
    } else {
        Write-Host "Installing Android Studio (includes Android SDK Manager) via winget..." -ForegroundColor Cyan
        & $wingetPath install --id Google.AndroidStudio -e --accept-source-agreements --accept-package-agreements
        if ($LASTEXITCODE -ne 0) {
            Write-Error "winget failed to install Google.AndroidStudio (exit code $LASTEXITCODE)."
            exit $LASTEXITCODE
        }
        Write-Host "Android Studio installed. Launch it once to download SDK Platform 35, then set ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk." -ForegroundColor Green
    }
}

exit 0
