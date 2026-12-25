# Copies the current local data (Gmail settings, AI keys, WhatsApp session,
# database, attachments and login password) to the installed desktop app's
# persistent data folder: %APPDATA%\BoiteMail\data
param(
    [string]$Source = (Join-Path (Split-Path -Parent $PSScriptRoot) 'server\data')
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $Source)) {
    throw "Source data folder not found: $Source"
}

$running = Get-Process -Name 'Boite Mail' -ErrorAction SilentlyContinue
if ($running) {
    throw "Close the Boite Mail app first, then run this script again."
}

$appDataDir = Join-Path $env:APPDATA 'BoiteMail'
$target = Join-Path $appDataDir 'data'
New-Item -ItemType Directory -Force -Path $target | Out-Null

if (Test-Path -LiteralPath (Join-Path $target 'db.json')) {
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $backup = Join-Path $appDataDir "data-backup-$stamp"
    Copy-Item -LiteralPath $target -Destination $backup -Recurse -Force
    Write-Host "Existing app data backed up to: $backup"
}

$copied = 0
Get-ChildItem -LiteralPath $Source -Force | Where-Object {
    $_.Name -notin @('public-url.txt', 'tunnel.pid') -and $_.Name -notlike '*.tmp'
} | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $target $_.Name) -Recurse -Force
    $copied += 1
}

Write-Host "Copied $copied item(s) to: $target"
Write-Host "You can start Boite Mail now; Gmail, AI and WhatsApp settings are already there."
