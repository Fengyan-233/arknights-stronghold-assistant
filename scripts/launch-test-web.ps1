param(
    [int]$Port = 5173,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
try { $Host.UI.RawUI.WindowTitle = '卫戍协议助手 - 本地测试版' } catch {}

function Test-LocalPortOpen {
    param([int]$TargetPort, [int]$TimeoutMs = 300)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect('127.0.0.1', $TargetPort, $null, $null)
        $connected = $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)
        if ($connected -and $client.Connected) {
            $client.EndConnect($iar)
            return $true
        }
        return $false
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Get-LanIPv4Address {
    try {
        $candidates = @()
        $nics = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()
        foreach ($nic in $nics) {
            if ($nic.OperationalStatus -ne [System.Net.NetworkInformation.OperationalStatus]::Up) { continue }
            if ($nic.NetworkInterfaceType -eq [System.Net.NetworkInformation.NetworkInterfaceType]::Loopback) { continue }
            $desc = ($nic.Name + ' ' + $nic.Description).ToLowerInvariant()
            if ($desc -match 'vethernet|virtual|vmware|vbox|hyper-v|wsl|docker|tap|tun|tailscale|zerotier|bluetooth') { continue }
            $ipProps = $nic.GetIPProperties()
            foreach ($uni in $ipProps.UnicastAddresses) {
                if ($uni.Address.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { continue }
                $ip = $uni.Address.IPAddressToString
                if ($ip -like '127.*' -or $ip -like '169.254.*') { continue }
                $priority = if ($ip -like '192.168.*') { 1 } elseif ($ip -like '10.*') { 2 } else { 3 }
                $candidates += [PSCustomObject]@{ IP = $ip; Priority = $priority }
            }
        }
        if ($candidates.Count -gt 0) {
            return ($candidates | Sort-Object Priority | Select-Object -First 1).IP
        }
    } catch {}
    return $null
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
$LocalUrl = "http://localhost:$Port"
$LanIp = Get-LanIPv4Address
$LanUrl = if ($LanIp) { "http://${LanIp}:$Port" } else { $null }

if (Test-LocalPortOpen -TargetPort $Port) {
    Write-Host ''
    Write-Host '============================================================' -ForegroundColor Cyan
    Write-Host '  《卫戍协议》助手本地测试服务已在运行中！' -ForegroundColor Green
    Write-Host "  PC 端地址      : $LocalUrl" -ForegroundColor White
    if ($LanUrl) {
        Write-Host "  手机同 Wi-Fi   : $LanUrl" -ForegroundColor White
    }
    Write-Host '============================================================' -ForegroundColor Cyan
    if (-not $NoBrowser) {
        Write-Host '正在为您打开默认浏览器...' -ForegroundColor Yellow
        Start-Process $LocalUrl
    }
    Start-Sleep -Seconds 2
    exit 0
}

Set-Location $RepoRoot

$pnpmCmd = Get-Command pnpm.cmd -ErrorAction SilentlyContinue
if (-not $pnpmCmd) {
    Write-Host '[错误] 未检测到 pnpm.cmd，请确认 Node.js 与 pnpm 已安装并在 PATH 中。' -ForegroundColor Red
    exit 1
}

Write-Host ''
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  《卫戍协议》助手 - 一键本地测试版 (Vite Dev Server)' -ForegroundColor Green
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host "  工作目录       : $RepoRoot" -ForegroundColor Gray
Write-Host "  PC 端地址      : $LocalUrl" -ForegroundColor White
if ($LanUrl) {
    Write-Host "  手机同 Wi-Fi   : $LanUrl" -ForegroundColor White
} else {
    Write-Host '  手机同 Wi-Fi   : 未检测到局域网 IPv4（仅限本机访问）' -ForegroundColor DarkGray
}
Write-Host ''
Write-Host '  提示：服务就绪后将自动打开浏览器；关闭此窗口即可停止测试服务。' -ForegroundColor Yellow
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ''

$openBrowserJob = $null
if (-not $NoBrowser) {
    $openBrowserJob = Start-Job -ArgumentList $Port, $LocalUrl -ScriptBlock {
        param([int]$p, [string]$url)
        for ($i = 0; $i -lt 50; $i++) {
            $c = New-Object System.Net.Sockets.TcpClient
            try {
                $iar = $c.BeginConnect('127.0.0.1', $p, $null, $null)
                if ($iar.AsyncWaitHandle.WaitOne(250, $false) -and $c.Connected) {
                    $c.EndConnect($iar)
                    $c.Close()
                    Start-Process $url
                    return
                }
            } catch {
            } finally {
                $c.Close()
            }
            Start-Sleep -Milliseconds 300
        }
    }
}

$exitCode = 0
try {
    & pnpm.cmd --filter @weishu/web dev --host 0.0.0.0 --port $Port
    $exitCode = $LASTEXITCODE
} finally {
    if ($openBrowserJob) {
        try { Stop-Job -Job $openBrowserJob -ErrorAction SilentlyContinue } catch {}
        try { Remove-Job -Job $openBrowserJob -Force -ErrorAction SilentlyContinue } catch {}
    }
}

exit $exitCode
