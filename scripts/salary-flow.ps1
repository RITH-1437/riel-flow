<#
.SYNOPSIS
  One command to manage Salary Flow on Windows.

.EXAMPLE
  .\scripts\salary-flow.ps1            # status (default)
  .\scripts\salary-flow.ps1 up         # start (waits for Docker + health)
  .\scripts\salary-flow.ps1 restart    # restart containers
  .\scripts\salary-flow.ps1 rebuild    # rebuild images after pulling new code
  .\scripts\salary-flow.ps1 logs       # follow logs (Ctrl+C to stop)
  .\scripts\salary-flow.ps1 stop       # stop (stays stopped until 'up')
#>
param([ValidateSet('status', 'up', 'restart', 'rebuild', 'logs', 'stop')][string]$Command = 'status')

$root = Split-Path -Parent $PSScriptRoot
# APP_PORT from the environment, else from the repo's .env (as docker compose reads it), else 8080.
$port = $env:APP_PORT
$envFile = Join-Path $root '.env'
if (-not $port -and (Test-Path $envFile)) {
  $m = Select-String -Path $envFile -Pattern '^\s*APP_PORT\s*=\s*["'']?(\d+)' | Select-Object -Last 1
  if ($m) { $port = $m.Matches[0].Groups[1].Value }
}
if (-not $port) { $port = 8080 }
Push-Location $root
try {
  switch ($Command) {
    'up'      { & (Join-Path $PSScriptRoot 'start-on-login.ps1') }
    'restart' { docker compose restart }
    'rebuild' { docker compose up -d --build --remove-orphans }
    'logs'    { docker compose logs -f --tail 100 }
    'stop'    { docker compose stop }
  }
  if ($Command -in 'status', 'restart', 'rebuild') {
    Write-Host "`n== Containers"
    docker compose ps --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'
    Write-Host "`n== Health"
    try { Write-Host ("http://127.0.0.1:$port/api/health -> " + (Invoke-WebRequest "http://127.0.0.1:$port/api/health" -UseBasicParsing -TimeoutSec 5).Content) }
    catch { Write-Host "NOT reachable on :$port ($($_.Exception.Message))" -ForegroundColor Red }
    Write-Host "`n== Tailscale"
    $ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
    if (Test-Path $ts) {
      $self = (& $ts status --json | ConvertFrom-Json).Self
      Write-Host ("Phone URL: http://{0}:{1}   or   http://{2}:{1}" -f $self.DNSName.Split('.')[0], $port, $self.TailscaleIPs[0])
    } else { Write-Host 'Tailscale not installed (see docs/TAILSCALE.md)' }
    Write-Host "`n== Autostart"
    $t = Get-ScheduledTask -TaskName 'Salary Flow autostart' -ErrorAction SilentlyContinue
    $lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Salary Flow autostart.lnk'
    if ($t) { Write-Host "Task Scheduler '$($t.TaskName)': $($t.State)" }
    elseif (Test-Path $lnk) { Write-Host "Startup folder shortcut: $lnk" }
    else { Write-Host 'No sign-in task. Run: powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1' }
    $log = Join-Path $env:LOCALAPPDATA 'SalaryFlow\autostart.log'
    if (Test-Path $log) { Write-Host "Last run: $((Get-Content $log -Tail 1))" }
  }
} finally { Pop-Location }
