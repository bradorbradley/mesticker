# One command to set this laptop up as the booth: the print station in the background and the booth on the screen.
# Both start at log-on and come back by themselves. Current user, no admin. Safe to run again (also to update).
#   powershell -ExecutionPolicy Bypass -File hardware\station\windows\install-unattended.ps1 [-BoothUrl https://mesticker.fun/booth] [-NoBooth]
# Undo it with uninstall-unattended.ps1.
param([string]$BoothUrl = 'https://mesticker.fun/booth', [switch]$NoBooth)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path

function Fail($text) { Write-Host "STOP: $text" -ForegroundColor Red; exit 1 }

# ---- what has to be there first
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { Fail 'Node.js is missing. Install it from https://nodejs.org, open a new PowerShell and run this again.' }
$major = [int]((& $node -v).TrimStart('v').Split('.')[0])
if ($major -lt 22) { Fail "Node.js $major is too old. Install version 22 or newer from https://nodejs.org." }
if (-not (Test-Path (Join-Path $repo 'node_modules\usb'))) { Fail "Run 'npm install' in $repo first." }
$envFile = Join-Path $HOME '.mesticker-station\env'
if (-not (Test-Path $envFile)) { Fail "The settings file is missing: $envFile (see WINDOWS.md)." }
if (-not (Select-String -Path $envFile -Pattern '^\s*MCP_SECRET\s*=\s*\S' -Quiet)) { Fail "MCP_SECRET is missing from $envFile." }
if ($BoothUrl -notmatch '^https?://[^\s"]+$') { Fail 'BoothUrl must be a web address.' }

# ---- stop whatever was there (an older station, or this one before an update)
& (Join-Path $PSScriptRoot 'uninstall-unattended.ps1') -Quiet

$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
# at log-on, and looked at every minute: whichever is gone is back within a minute, a running one is never doubled
function Register-Forever($name, $script, $more) {
  $a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot $script)`" $more"
  $t = @((New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME), (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)))
  Register-ScheduledTask -TaskName $name -Action $a -Trigger $t -Settings $settings -Principal $principal -Force | Out-Null
  Start-ScheduledTask -TaskName $name
}
Register-Forever 'MeSticker Station' 'run-station.ps1' '-Unattended'
if (-not $NoBooth) {
  $sep = if ($BoothUrl.Contains('?')) { '&' } else { '?' }
  Register-Forever 'MeSticker Booth Screen' 'kiosk.ps1' "-Url `"$BoothUrl${sep}kiosk=1`""
}

# ---- desktop shortcuts for a finger
$shell = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$s = $shell.CreateShortcut((Join-Path $desktop 'MeSticker print station.url')); $s.TargetPath = 'http://127.0.0.1:4747/'; $s.Save()
if (-not $NoBooth) {
  $s = $shell.CreateShortcut((Join-Path $desktop 'Open the booth.lnk'))
  $s.TargetPath = 'powershell.exe'
  $s.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot 'kiosk.ps1')`" -Reopen"
  $s.Save()
}

# ---- is it up?
$ok = $false
for ($i = 0; $i -lt 30 -and -not $ok; $i++) {
  Start-Sleep -Seconds 1
  try { $st = Invoke-RestMethod 'http://127.0.0.1:4747/status' -TimeoutSec 2; $ok = $true } catch {}
}
if (-not $ok) { Fail "The station didn't start. Look at the end of: $HOME\MeSticker Orders\station\runner.log" }
Write-Host "Installed and running. Paper $($st.paper), ribbon $($st.ribbon). Printer: $($st.printer)" -ForegroundColor Green
Write-Host 'Its page: http://127.0.0.1:4747 (on this laptop only)'
