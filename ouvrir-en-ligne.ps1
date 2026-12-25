param(
    [switch]$NoOpen,
    [switch]$Silent
)

$ErrorActionPreference = 'Stop'

$project = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 8787
$localUrl = "http://127.0.0.1:$port"
$healthUrl = "$localUrl/api/health"
$dataDir = Join-Path $project 'server\data'
$passFile = Join-Path $dataDir 'password.txt'
$urlFile = Join-Path $dataDir 'public-url.txt'
$pidFile = Join-Path $dataDir 'tunnel.pid'
$cloudflared = Join-Path $project 'tools\cloudflared.exe'
$outLog = Join-Path $project 'server.log'
$errLog = Join-Path $project 'server-error.log'
$tunnelOut = Join-Path $project 'tunnel.log'
$tunnelErr = Join-Path $project 'tunnel-error.log'

function Show-Message([string]$text, [string]$icon = 'Information') {
    if ($Silent) { return }
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show($text, 'Boite Mail - Online', 'OK', $icon) | Out-Null
    } catch {
        Write-Host $text
    }
}

function Test-AppReady {
    try {
        $req = [System.Net.HttpWebRequest]::Create($healthUrl)
        $req.Method = 'GET'
        $req.Timeout = 2000
        $req.Proxy = $null
        $resp = $req.GetResponse()
        try {
            $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
            $body = $reader.ReadToEnd()
            $reader.Close()
            $json = $body | ConvertFrom-Json
            return ($json.ok -eq $true -and $json.name -eq 'mizan-legal-mail')
        } finally {
            $resp.Close()
        }
    } catch {
        return $false
    }
}

function Test-PortListening {
    try {
        $c = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
        return [bool]$c
    } catch {
        return $false
    }
}

function Test-LoginOk([string]$password) {
    try {
        $body = @{ password = $password } | ConvertTo-Json -Compress
        $resp = Invoke-WebRequest -Uri "$localUrl/api/auth/login" -Method Post -ContentType 'application/json' -Body $body -UseBasicParsing -TimeoutSec 10
        return ($resp.StatusCode -eq 200)
    } catch {
        return $false
    }
}

function Find-Node {
    $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = @(
        (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
    )
    foreach ($p in $candidates) {
        if ($p -and (Test-Path -LiteralPath $p)) { return $p }
    }
    return $null
}

function Get-OrCreatePassword {
    if (Test-Path -LiteralPath $passFile) {
        $existing = (Get-Content -LiteralPath $passFile -Raw -ErrorAction SilentlyContinue)
        if ($existing) { $existing = $existing.Trim() }
        if ($existing -and $existing.Length -ge 8) { return $existing }
    }
    $bytes = New-Object byte[] 12
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    $generated = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
    New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
    Set-Content -LiteralPath $passFile -Value $generated -Encoding Ascii -NoNewline
    return $generated
}

function Get-PublicHealth([string]$publicUrl) {
    try {
        $resp = Invoke-WebRequest -Uri "$publicUrl/api/health" -UseBasicParsing -TimeoutSec 12
        if ($resp.StatusCode -ne 200) { return $false }
        $json = $resp.Content | ConvertFrom-Json
        return ($json.ok -eq $true -and $json.name -eq 'mizan-legal-mail')
    } catch {
        return $false
    }
}

$password = Get-OrCreatePassword

# 1) Ensure the app server is running with the current password.
if (Test-AppReady) {
    if (-not (Test-LoginOk $password)) {
        $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($conn) {
            Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
            Start-Sleep -Milliseconds 900
        }
    }
}

if (-not (Test-AppReady)) {
    if (Test-PortListening) {
        Show-Message ("Port $port is used by another program. Close it and try again.`n`n" +
            "المنفذ $port مستعمل من طرف برنامج آخر. أغلقه ثم أعد المحاولة.") 'Warning'
        exit 1
    }
    $node = Find-Node
    if (-not $node) {
        Show-Message ("Node.js not found. Install Node.js then retry.`n`n" +
            "لم يتم العثور على Node.js. ثبّته ثم أعد المحاولة.") 'Error'
        exit 1
    }
    try {
        Start-Process -FilePath $node -ArgumentList 'server/index.js' `
            -WorkingDirectory $project -WindowStyle Hidden `
            -RedirectStandardOutput $outLog -RedirectStandardError $errLog | Out-Null
    } catch {
        Show-Message ("Cannot start server: $($_.Exception.Message)") 'Error'
        exit 1
    }
    $deadline = (Get-Date).AddSeconds(45)
    $ready = $false
    while ((Get-Date) -lt $deadline) {
        if (Test-AppReady) { $ready = $true; break }
        Start-Sleep -Milliseconds 300
    }
    if (-not $ready) {
        $details = ''
        if (Test-Path -LiteralPath $errLog) {
            $tail = (Get-Content -LiteralPath $errLog -ErrorAction SilentlyContinue | Select-Object -Last 10) -join "`n"
            if ($tail.Trim()) { $details = "`n`n$tail" }
        }
        Show-Message ("Server did not start. Check server-error.log.`n`n$details") 'Error'
        exit 1
    }
    if (-not (Test-LoginOk $password)) {
        Show-Message "Server started but the password file was not accepted." 'Error'
        exit 1
    }
}

# 2) Ensure the Cloudflare quick tunnel is running (reuse it while it is healthy).
$publicUrl = $null
if (Test-Path -LiteralPath $urlFile) {
    $existingUrl = (Get-Content -LiteralPath $urlFile -Raw -ErrorAction SilentlyContinue)
    if ($existingUrl) { $existingUrl = $existingUrl.Trim() }
    if ($existingUrl -match '^https://[a-z0-9-]+\.trycloudflare\.com$') {
        $alive = $false
        if (Test-Path -LiteralPath $pidFile) {
            $oldPidText = (Get-Content -LiteralPath $pidFile -Raw -ErrorAction SilentlyContinue)
            $oldPid = 0
            if ($oldPidText -and [int]::TryParse($oldPidText.Trim(), [ref]$oldPid)) {
                $oldProc = Get-Process -Id $oldPid -ErrorAction SilentlyContinue
                if ($oldProc -and $oldProc.ProcessName -match '^cloudflared$') { $alive = $true }
            }
        }
        if ($alive -and (Get-PublicHealth $existingUrl)) { $publicUrl = $existingUrl }
    }
}

if (-not $publicUrl) {
    if (-not (Test-Path -LiteralPath $cloudflared)) {
        Show-Message ("Cloudflared is missing at: $cloudflared`n`n" +
            "ملف cloudflared.exe غير موجود في مجلد tools.") 'Error'
        exit 1
    }
    # Stop stale cloudflared instances started from this project folder.
    try {
        Get-CimInstance Win32_Process -Filter "Name = 'cloudflared.exe'" -ErrorAction SilentlyContinue |
            Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ieq $cloudflared) } |
            ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    } catch { }
    Remove-Item -LiteralPath $tunnelOut, $tunnelErr -Force -ErrorAction SilentlyContinue

    $tunnelProc = Start-Process -FilePath $cloudflared `
        -ArgumentList @('tunnel', '--url', $localUrl, '--no-autoupdate') `
        -WorkingDirectory $project -WindowStyle Hidden `
        -RedirectStandardOutput $tunnelOut -RedirectStandardError $tunnelErr -PassThru
    Set-Content -LiteralPath $pidFile -Value $tunnelProc.Id -Encoding Ascii -NoNewline

    $deadline = (Get-Date).AddSeconds(45)
    while ((Get-Date) -lt $deadline) {
        foreach ($f in @($tunnelErr, $tunnelOut)) {
            if (Test-Path -LiteralPath $f) {
                try {
                    $raw = Get-Content -LiteralPath $f -Raw -ErrorAction SilentlyContinue
                    if ($raw) {
                        $m = [regex]::Match($raw, 'https://[a-z0-9-]+\.trycloudflare\.com')
                        if ($m.Success) { $publicUrl = $m.Value; break }
                    }
                } catch { }
            }
        }
        if ($publicUrl) { break }
        if ($tunnelProc.HasExited) { break }
        Start-Sleep -Milliseconds 400
    }
    if (-not $publicUrl) {
        $tail = ''
        if (Test-Path -LiteralPath $tunnelErr) {
            $tail = (Get-Content -LiteralPath $tunnelErr -ErrorAction SilentlyContinue | Select-Object -Last 12) -join "`n"
        }
        Show-Message ("Could not obtain a public Cloudflare URL.`n`n$tail") 'Error'
        exit 1
    }

    # Wait until the public URL answers through Cloudflare (first-time DNS can take up to a minute).
    $publicDeadline = (Get-Date).AddSeconds(90)
    $publicHealthy = $false
    while ((Get-Date) -lt $publicDeadline) {
        if (Get-PublicHealth $publicUrl) { $publicHealthy = $true; break }
        Start-Sleep -Milliseconds 900
    }
    Set-Content -LiteralPath $urlFile -Value $publicUrl -Encoding Ascii -NoNewline
    if (-not $publicHealthy) {
        Write-Host 'Note: the link is still being published; wait a minute then refresh the page.' -ForegroundColor Yellow
    }
}

$summary = @"
Application is online:
$publicUrl

Login password:
$password

Keep this PC on and keep this window/process running for the link to stay active.
The quick-tunnel link changes if the tunnel is restarted.
"@

Write-Host ''
Write-Host '============================================================'
Write-Host "  ONLINE URL : $publicUrl"
Write-Host "  PASSWORD   : $password"
Write-Host '  Keep this PC on. The URL changes if the tunnel restarts.'
Write-Host '============================================================'
Write-Host ''

if (-not $NoOpen -and -not $Silent) {
    try { Start-Process $publicUrl } catch { }
}
if (-not $Silent) {
    Show-Message $summary
}
exit 0
