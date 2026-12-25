param(
    [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'

$project = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 8787
$url = "http://127.0.0.1:$port"
$healthUrl = "$url/api/health"
$outLog = Join-Path $project 'server.log'
$errLog = Join-Path $project 'server-error.log'

function Show-Message([string]$text, [string]$icon = 'Information') {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show($text, 'Gestion Boîte Mail', 'OK', $icon) | Out-Null
    } catch {
        Write-Host $text
    }
}

function Test-AppReady {
    try {
        $req = [System.Net.HttpWebRequest]::Create($healthUrl)
        $req.Method = 'GET'
        $req.Timeout = 1500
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

# 1) Already running? Open the page right away.
if (Test-AppReady) {
    if (-not $NoOpen) { Start-Process $url }
    exit 0
}

# 2) Port taken by something else?
if (Test-PortListening) {
    Show-Message ("Le port $port est déjà utilisé par un autre programme.`n" +
        "Fermez ce programme puis relancez ce raccourci.`n`n" +
        "المنفذ $port مستعمل من طرف برنامج آخر. أغلقه ثم أعد المحاولة.") 'Warning'
    exit 1
}

# 3) Start the server hidden and wait until it really answers.
$node = Find-Node
if (-not $node) {
    Show-Message ("Node.js est introuvable. Installez Node.js puis relancez ce raccourci.`n`n" +
        "لم يتم العثور على Node.js. ثبّته ثم أعد المحاولة.") 'Error'
    exit 1
}

$serverScript = Join-Path $project 'server\index.js'
if (-not (Test-Path -LiteralPath $serverScript)) {
    Show-Message ("Fichier introuvable : $serverScript`n`n" +
        "الملف غير موجود: $serverScript") 'Error'
    exit 1
}

try {
    $proc = Start-Process -FilePath $node -ArgumentList 'server/index.js' `
        -WorkingDirectory $project -WindowStyle Hidden `
        -RedirectStandardOutput $outLog -RedirectStandardError $errLog -PassThru
} catch {
    Show-Message ("Impossible de démarrer le serveur :`n$($_.Exception.Message)") 'Error'
    exit 1
}

$deadline = (Get-Date).AddSeconds(45)
$ready = $false
while ((Get-Date) -lt $deadline) {
    if (Test-AppReady) { $ready = $true; break }
    if ($proc.HasExited) { break }
    Start-Sleep -Milliseconds 300
}

if (-not $ready) {
    $details = ''
    if (Test-Path -LiteralPath $errLog) {
        $tail = (Get-Content -LiteralPath $errLog -ErrorAction SilentlyContinue | Select-Object -Last 12) -join "`n"
        if ($tail.Trim()) { $details = "`n`n$tail" }
    }
    Show-Message ("Le serveur n'a pas démarré. Consultez server-error.log.`n`n" +
        "تعذّر تشغيل الخادم. راجع الملف server-error.log`n`n$($details)") 'Error'
    exit 1
}

if (-not $NoOpen) { Start-Process $url }
exit 0
