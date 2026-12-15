<#
.SYNOPSIS
  Brings Salary Flow up after Windows sign-in.

.DESCRIPTION
  Starts Docker Desktop if it isn't running, waits until the Docker engine answers
  (`docker info`), runs `docker compose up -d --remove-orphans` in the project folder,
  then waits until the app answers on http://127.0.0.1:<APP_PORT>/api/health.

  Idempotent: safe to run any number of times; a running stack is left as it is.
  Log: %LOCALAPPDATA%\SalaryFlow\autostart.log

  Registered to run at sign-in by scripts\install-autostart.ps1.
#>
[CmdletBinding()]
param(
  [int]$DockerTimeoutSec = 300,
  [int]$HealthTimeoutSec = 120
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
# APP_PORT from the environment, else from the repo's .env (as docker compose reads it), else 8080.
$port = $env:APP_PORT
$envFile = Join-Path $root '.env'
if (-not $port -and (Test-Path $envFile)) {
  $m = Select-String -Path $envFile -Pattern '^\s*APP_PORT\s*=\s*["'']?(\d+)' | Select-Object -Last 1
  if ($m) { $port = $m.Matches[0].Groups[1].Value }
}
if (-not $port) { $port = 8080 }

$logDir = Join-Path $env:LOCALAPPDATA 'SalaryFlow'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'autostart.log'
if ((Test-Path $log) -and (Get-Item $log).Length -gt 1MB) { Move-Item $log "$log.old" -Force }

function Write-Log([string]$msg) {
  $line = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $msg
  Add-Content -Path $log -Value $line
  Write-Host $line
}

Write-Log "---- Salary Flow autostart ($root)"

# 1. Docker Desktop
$dockerDesktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
if (-not (Get-Process -Name 'Docker Desktop' -ErrorAction SilentlyContinue)) {
  if (Test-Path $dockerDesktop) {
    Write-Log 'Docker Desktop not running: starting it'
    Start-Process -FilePath $dockerDesktop
  } else {
    Write-Log "Docker Desktop not found at $dockerDesktop (continuing; the engine may run elsewhere)"
  }
}

# 2. Wait for the engine
$deadline = (Get-Date).AddSeconds($DockerTimeoutSec)
while ($true) {
  docker info --format '{{.ServerVersion}}' *> $null
  if ($LASTEXITCODE -eq 0) { break }
  if ((Get-Date) -gt $deadline) { Write-Log "Docker engine not ready after $DockerTimeoutSec s: giving up"; exit 1 }
  Start-Sleep -Seconds 3
}
Write-Log ('Docker engine ready (' + (docker info --format '{{.ServerVersion}}' 2>$null) + ')')

# 3. Start the stack
Push-Location $root
try {
  docker compose up -d --remove-orphans 2>&1 | ForEach-Object { Write-Log "  $_" }
  if ($LASTEXITCODE -ne 0) { Write-Log "docker compose up failed (exit $LASTEXITCODE)"; exit 1 }
} finally { Pop-Location }

# 4. Wait until the app answers through nginx -> backend
$url = "http://127.0.0.1:$port/api/health"
$deadline = (Get-Date).AddSeconds($HealthTimeoutSec)
while ($true) {
  try {
    $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5
    if ($r.StatusCode -eq 200) { Write-Log "Healthy: $url -> $($r.Content)"; break }
  } catch { }
  if ((Get-Date) -gt $deadline) { Write-Log "App not healthy after $HealthTimeoutSec s ($url)"; exit 1 }
  Start-Sleep -Seconds 2
}

# 5. Where to open it on the phone
$ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
if (Test-Path $ts) {
  try {
    $self = (& $ts status --json | ConvertFrom-Json).Self
    $name = $self.DNSName.Split('.')[0]
    Write-Log "Phone: http://${name}:$port  (or http://$($self.TailscaleIPs[0]):$port)"
  } catch { Write-Log 'Tailscale installed but not reachable (is it signed in?)' }
}
exit 0
