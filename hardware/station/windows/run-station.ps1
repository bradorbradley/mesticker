# MeSticker print station runner (Windows).
# Keeps the station running forever: restarts it if it exits or crashes, logs to
# ~\MeSticker Orders\station.log, and keeps the PC awake while it runs (no settings changed).
#   powershell -ExecutionPolicy Bypass -File hardware\station\windows\run-station.ps1 [-IncludeUnverified]
# -Unattended runs box\main.mjs, the station with no browser and no StixCut (see WINDOWS.md); without it, autopilot.mjs.
param([switch]$IncludeUnverified, [switch]$Direct, [switch]$Unattended)

$ErrorActionPreference = 'Continue'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..\..')
$orders = Join-Path $HOME 'MeSticker Orders'
New-Item -ItemType Directory -Force $orders | Out-Null
$log = Join-Path $orders 'station.log'

# keep the system (not just the screen) awake while this runs
Add-Type -Namespace Win32 -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
# (unattended: the screen too, it's the booth)
[void][Win32.Power]::SetThreadExecutionState($(if ($Unattended) { [uint32]"0x80000003" } else { [uint32]"0x80000001" })) # ES_CONTINUOUS | ES_SYSTEM_REQUIRED [| ES_DISPLAY_REQUIRED]

# find node: PATH first, then the portable install
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node -and (Test-Path "$HOME\tools\node\node.exe")) { $node = "$HOME\tools\node\node.exe" }
if (-not $node) { $node = Get-ChildItem "$env:LOCALAPPDATA\node-portable\*\node.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName }
if (-not $node) { Add-Content $log "$(Get-Date -Format o) RUNNER cannot find node.exe"; exit 1 }

# default: StixCut + print-win.mjs presses Print & Cut. -Direct: USB straight to the printer (StixCut must be closed).
$nodeArgs = @((Join-Path $repo 'hardware\station\autopilot.mjs'))
if ($Direct) { $nodeArgs += '--direct' }
if ($IncludeUnverified) { $nodeArgs += '--include-unverified' }
$name = 'autopilot'
if ($Unattended) {
  $nodeArgs = @((Join-Path $repo 'hardware\station\box\main.mjs'), 'run')
  $name = 'the unattended station'
  New-Item -ItemType Directory -Force (Join-Path $orders 'station') | Out-Null
  $log = Join-Path $orders 'station\runner.log'
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 1MB) { Move-Item -Force $log "$log.1" }
  Set-Content (Join-Path $orders 'station\runner.pid') $PID
}

$fast = 0
while ($true) {
  $t0 = Get-Date
  Add-Content $log "$(Get-Date -Format o) RUNNER starting $name ($node)"
  $last = ''
  & $node @nodeArgs 2>&1 | ForEach-Object { $last = $_.ToString() }   # it writes station.log itself
  $code = $LASTEXITCODE
  if ($code -ne 0 -and $last) { Add-Content $log "$(Get-Date -Format o) RUNNER last words: $last" }
  Add-Content $log "$(Get-Date -Format o) RUNNER $name exited with code $code, restarting"
  # back off if it keeps dying straight away
  if (((Get-Date) - $t0).TotalSeconds -lt 30) { $fast++ } else { $fast = 0 }
  Start-Sleep -Seconds ([Math]::Min(60, 3 * [Math]::Max(1, $fast)))
}
