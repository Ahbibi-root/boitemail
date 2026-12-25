param(
    [Parameter(Mandatory = $true)][string]$ServerIp,
    [string]$User = 'ubuntu',
    [Parameter(Mandatory = $true)][string]$KeyPath,
    [string]$Domain = '',
    [switch]$MigrateData,
    [switch]$StopLocal
)

$ErrorActionPreference = 'Stop'

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$project = (Resolve-Path (Join-Path $here '..\..')).Path
if (-not (Test-Path -LiteralPath $KeyPath)) { throw "SSH key not found: $KeyPath" }
$keySource = (Resolve-Path -LiteralPath $KeyPath).Path

if (-not $Domain) {
    $Domain = 'boitemail.' + ($ServerIp -replace '\.', '-') + '.sslip.io'
}
if ($Domain -notmatch '^[a-zA-Z0-9.-]+$') { throw "Invalid domain: $Domain" }

foreach ($tool in @('ssh', 'scp', 'tar.exe')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "Required command not found: $tool" }
}

$required = @(
    (Join-Path $project 'Dockerfile'),
    (Join-Path $project '.dockerignore'),
    (Join-Path $here 'docker-compose.yml'),
    (Join-Path $here 'Caddyfile'),
    (Join-Path $here 'bootstrap-vm.sh'),
    (Join-Path $here 'backup.sh')
)
foreach ($f in $required) {
    if (-not (Test-Path -LiteralPath $f)) { throw "Missing required file: $f" }
}

$listener = Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($MigrateData -and $listener -and -not $StopLocal) {
    throw 'The local app is running on port 8787. Re-run with -StopLocal (or stop it first) so the data snapshot is consistent.'
}

$stage = Join-Path $env:TEMP ('boitemail-deploy-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null

try {
    # Copy the SSH key into the temp folder with restricted permissions (Windows OpenSSH requirement).
    $key = Join-Path $stage 'deploy-key.pem'
    Copy-Item -LiteralPath $keySource -Destination $key -Force
    & icacls.exe $key /inheritance:r /grant:r "$($env:USERNAME):R" | Out-Null

    if ($StopLocal) {
        if ($listener) {
            Stop-Process -Id $listener.OwningProcess -Force -ErrorAction SilentlyContinue
            Write-Host 'Stopped local app server on port 8787.'
        }
        $cf = Join-Path $project 'tools\cloudflared.exe'
        try {
            Get-CimInstance Win32_Process -Filter "Name = 'cloudflared.exe'" -ErrorAction SilentlyContinue |
                Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ieq $cf) } |
                ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
        } catch { }
        Start-Sleep -Milliseconds 900
    }

    # 1) Package application source (never includes secrets/data).
    $appTar = Join-Path $stage 'app.tar.gz'
    Push-Location $project
    try {
        & tar.exe -czf $appTar `
            --exclude=server/data --exclude=server/data/* `
            --exclude=server/ai.js.bak --exclude=server/_api_test.mjs `
            --exclude=*.tsbuildinfo `
            Dockerfile .dockerignore package.json package-lock.json index.html vite.config.ts `
            tsconfig.json tsconfig.app.json tsconfig.node.json src public server
        if ($LASTEXITCODE -ne 0) { throw 'Failed to package application source.' }
    } finally {
        Pop-Location
    }

    # 2) Optional: package local settings/database/attachments/WhatsApp session for migration.
    $dataTar = $null
    if ($MigrateData) {
        $dataSrc = Join-Path $project 'server\data'
        if (-not (Test-Path -LiteralPath $dataSrc)) { throw "Local data folder not found: $dataSrc" }
        $dataStage = Join-Path $stage 'data'
        New-Item -ItemType Directory -Path $dataStage | Out-Null
        foreach ($name in @('db.json', 'config.json', '.session-secret', 'password.txt')) {
            $src = Join-Path $dataSrc $name
            if (Test-Path -LiteralPath $src) {
                Copy-Item -LiteralPath $src -Destination (Join-Path $dataStage $name) -Force
            }
        }
        foreach ($dir in @('attachments', 'whatsapp-linked')) {
            $src = Join-Path $dataSrc $dir
            if (Test-Path -LiteralPath $src) {
                Copy-Item -LiteralPath $src -Destination (Join-Path $dataStage $dir) -Recurse -Force
            }
        }
        $dataTar = Join-Path $stage 'data.tar.gz'
        & tar.exe -czf $dataTar -C $dataStage .
        if ($LASTEXITCODE -ne 0) { throw 'Failed to package local data.' }
    }

    $remote = '/tmp/boitemail-deploy'
    $target = "$User@$ServerIp"
    $sshArgs = @('-i', $key, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=8')
    $scpArgs = @('-i', $key, '-o', 'StrictHostKeyChecking=accept-new')

    Write-Host "Preparing remote folder on $target ..."
    & ssh @sshArgs $target "rm -rf $remote && mkdir -p $remote"
    if ($LASTEXITCODE -ne 0) { throw 'SSH connection failed. Check the IP, user name and private key.' }

    Write-Host 'Uploading application and deployment files ...'
    $uploadFiles = @(
        $appTar,
        (Join-Path $here 'docker-compose.yml'),
        (Join-Path $here 'Caddyfile'),
        (Join-Path $here 'bootstrap-vm.sh'),
        (Join-Path $here 'backup.sh')
    )
    if ($dataTar) { $uploadFiles += $dataTar }
    & scp @scpArgs @uploadFiles "${target}:$remote/"
    if ($LASTEXITCODE -ne 0) { throw 'Upload failed.' }

    $remoteScript = @"
set -euo pipefail
chmod +x $remote/bootstrap-vm.sh $remote/backup.sh
sudo bash $remote/bootstrap-vm.sh
sudo mkdir -p /opt/boitemail/app
sudo find /opt/boitemail/app -mindepth 1 -maxdepth 1 -exec rm -rf {} +
sudo tar -xzf $remote/app.tar.gz -C /opt/boitemail/app
sudo cp $remote/docker-compose.yml /opt/boitemail/docker-compose.yml
sudo cp $remote/Caddyfile /opt/boitemail/Caddyfile
sudo cp $remote/backup.sh /opt/boitemail/backup.sh
sudo chmod +x /opt/boitemail/backup.sh
echo "BOITEMEIL_DOMAIN=$Domain" | sudo tee /opt/boitemail/.env > /dev/null
echo '15 3 * * * root /opt/boitemail/backup.sh >/dev/null 2>&1' | sudo tee /etc/cron.d/boitemail-backup > /dev/null
sudo chmod 644 /etc/cron.d/boitemail-backup
"@
    if ($dataTar) {
        $remoteScript += @"
sudo mkdir -p /opt/boitemail/data
sudo tar -xzf $remote/data.tar.gz -C /opt/boitemail/data
"@
    }
    $remoteScript += @"
sudo mkdir -p /opt/boitemail/data
if [ ! -s /opt/boitemail/data/password.txt ]; then
  openssl rand -hex 12 | tr -d '\n' | sudo tee /opt/boitemail/data/password.txt > /dev/null
fi
sudo chmod 600 /opt/boitemail/data/password.txt
sudo chown -R 1000:1000 /opt/boitemail/data
cd /opt/boitemail
sudo docker compose up -d --build
sudo docker compose ps
"@
    $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($remoteScript.Replace("`r`n", "`n")))

    Write-Host 'Building and starting containers on the VM (may take a few minutes) ...'
    & ssh @sshArgs $target "echo $b64 | base64 -d | bash"
    if ($LASTEXITCODE -ne 0) { throw 'Remote deployment command failed. Review the output above.' }

    $url = "https://$Domain"
    Write-Host "Waiting for $url to become reachable (TLS certificate issuance can take a minute) ..."
    $healthy = $false
    $deadline = (Get-Date).AddMinutes(5)
    while ((Get-Date) -lt $deadline) {
        try {
            $resp = Invoke-WebRequest -Uri "$url/api/health" -UseBasicParsing -TimeoutSec 15
            if ($resp.StatusCode -eq 200 -and $resp.Content -match 'mizan-legal-mail') { $healthy = $true; break }
        } catch { }
        Start-Sleep -Seconds 5
    }

    if (-not $healthy) {
        Write-Host ''
        Write-Host 'The app containers are deployed, but the public URL is not answering yet.' -ForegroundColor Yellow
        Write-Host 'Most likely the Oracle VCN Security List is missing ingress rules for TCP 80 and 443.' -ForegroundColor Yellow
        Write-Host 'Add them in Oracle Cloud: VCN -> Subnet -> Security List -> Add Ingress Rules (0.0.0.0/0, TCP, destination port 80 and 443).' -ForegroundColor Yellow
        Write-Host "Then check logs with: ssh -i `"$keySource`" $target `"sudo docker compose -f /opt/boitemail/docker-compose.yml logs --tail=80`""
        exit 2
    }

    Write-Host ''
    Write-Host '============================================================'
    Write-Host "  ONLINE URL : $url"
    $remotePw = ''
    try {
        $remotePw = ((& ssh @sshArgs $target 'cat /opt/boitemail/data/password.txt' 2>$null) -join '').Trim()
    } catch { }
    if (-not $remotePw -and $MigrateData -and (Test-Path -LiteralPath (Join-Path $project 'server\data\password.txt'))) {
        $remotePw = (Get-Content -LiteralPath (Join-Path $project 'server\data\password.txt') -Raw).Trim()
    }
    if ($remotePw) { Write-Host "  PASSWORD   : $remotePw" }
    Write-Host '  Data folder on VM (persistent): /opt/boitemail/data'
    Write-Host '  Daily backups   on VM         : /opt/boitemail/backups'
    Write-Host '============================================================'
    Write-Host ''
} finally {
    Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
}
