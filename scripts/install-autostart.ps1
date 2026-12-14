<#
.SYNOPSIS
  Registers (or removes) the Salary Flow sign-in task.

.DESCRIPTION
  Creates a Task Scheduler task "Salary Flow autostart" that runs
  scripts\start-on-login.ps1 hidden, 30 s after you sign in. Also switches on
  Docker Desktop's "Start when you sign in".
  If Task Scheduler refuses (some policies need admin), falls back to a shortcut in
  your Startup folder. Re-running replaces the existing task: idempotent.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
  powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1 -Uninstall
#>
[CmdletBinding()]
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$taskName = 'Salary Flow autostart'
$script = Join-Path $PSScriptRoot 'start-on-login.ps1'
$startup = [Environment]::GetFolderPath('Startup')
$lnk = Join-Path $startup 'Salary Flow autostart.lnk'
$psArgs = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item $lnk -ErrorAction SilentlyContinue
  Write-Host "Removed '$taskName' (task and Startup shortcut, if present)."
  return
}

# Docker Desktop: start on sign-in
$settings = Join-Path $env:APPDATA 'Docker\settings-store.json'
if (Test-Path $settings) {
  $raw = Get-Content $settings -Raw
  if ($raw -match '"AutoStart"\s*:\s*false') {
    Copy-Item $settings "$settings.bak" -Force
    $raw = $raw -replace '"AutoStart"\s*:\s*false', '"AutoStart": true'
    [IO.File]::WriteAllText($settings, $raw, (New-Object Text.UTF8Encoding $false))
    Write-Host 'Docker Desktop: "Start when you sign in" switched on.'
  } else {
    Write-Host 'Docker Desktop: start on sign-in already on.'
  }
}

$user = "$env:USERDOMAIN\$env:USERNAME"
try {
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $psArgs -WorkingDirectory (Split-Path -Parent $PSScriptRoot)
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
  $trigger.Delay = 'PT30S'
  $settingsTask = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settingsTask `
    -Principal $principal -Description 'Waits for Docker, then starts the Salary Flow stack (docker compose up -d).' -Force | Out-Null
  Remove-Item $lnk -ErrorAction SilentlyContinue
  Write-Host "Task Scheduler: '$taskName' registered (runs 30 s after sign-in as $user)."
} catch {
  Write-Host "Task Scheduler refused ($($_.Exception.Message.Trim())); using the Startup folder instead."
  $shell = New-Object -ComObject WScript.Shell
  $s = $shell.CreateShortcut($lnk)
  $s.TargetPath = 'powershell.exe'
  $s.Arguments = $psArgs
  $s.WorkingDirectory = Split-Path -Parent $PSScriptRoot
  $s.WindowStyle = 7
  $s.Save()
  Write-Host "Startup folder: $lnk"
}

Write-Host "Done. Test it now with:  powershell -ExecutionPolicy Bypass -File `"$script`""
