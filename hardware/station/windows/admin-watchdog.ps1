# Watchdog for the Chrome print admin (https://mesticker.fun/booth/admin, which prints over WebUSB).
# Replaces the old StixCut station. Started at log-on by install-admin-watchdog.ps1.
#
#  - At start: if the admin isn't healthy and has no window, open it in its own Chrome window,
#    normal profile (keeps the USB permission and station key), with background throttling off.
#  - Every minute: GET /api/booth/queue?station=1 with the station key. If station.secondsAgo > 90,
#    or station.connected is false 3 checks in a row, close that window and open a new one
#    (then wait 3 minutes before judging again, so it has time to reconnect).
#  - Keeps the laptop (and screen) awake while it's plugged in.
#  - Logs to ~\MeSticker Orders\admin-watchdog.log
param([int]$IntervalSeconds = 60, [int]$StaleSeconds = 90, [int]$FalseChecks = 3, [int]$CooldownSeconds = 180)

$ErrorActionPreference = 'Continue'
$Url = 'https://mesticker.fun/booth/admin'
$Api = 'https://mesticker.fun/api/booth/queue?station=1'
$Title = 'MeSticker Booth Admin'
$Flags = @('--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding')
$LogDir = Join-Path $HOME 'MeSticker Orders'
New-Item -ItemType Directory -Force $LogDir | Out-Null
$Log = Join-Path $LogDir 'admin-watchdog.log'
function Log([string]$m) { Add-Content -Path $Log -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $m" -Encoding utf8 }

Add-Type -Namespace WD -Name N -MemberDefinition @'
public delegate bool EnumProc(System.IntPtr h, System.IntPtr l);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, System.IntPtr l);
[System.Runtime.InteropServices.DllImport("user32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)] public static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int n);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindow(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint pid);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);
[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);
'@

# the station key: same as the old station's (MCP_SECRET in ~\.mesticker-station\env); never logged
function Get-Key {
  $line = Get-Content (Join-Path $HOME '.mesticker-station\env') -ErrorAction SilentlyContinue | ForEach-Object { $_.Trim([char]0xFEFF, ' ') } | Where-Object { $_ -match '^MCP_SECRET=' } | Select-Object -First 1
  if ($line) { ($line -replace '^MCP_SECRET=', '').Trim().Trim('"', "'") } else { $null }
}

function Get-Chrome {
  @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
}

# visible Chrome windows whose title is the admin page (a window of its own always shows its title)
function Get-AdminWindows {
  $ids = @{}; Get-Process chrome -ErrorAction SilentlyContinue | ForEach-Object { $ids[[uint32]$_.Id] = 1 }
  $out = New-Object System.Collections.Generic.List[System.IntPtr]
  $cb = [WD.N+EnumProc]{
    param($h, $l)
    if ([WD.N]::IsWindowVisible($h)) {
      $p = [uint32]0; [void][WD.N]::GetWindowThreadProcessId($h, [ref]$p)
      if ($ids.ContainsKey($p)) {
        $sb = New-Object System.Text.StringBuilder 512; [void][WD.N]::GetWindowText($h, $sb, 512)
        if ($sb.ToString() -like "$Title*") { $out.Add($h) }
      }
    }
    return $true
  }
  [void][WD.N]::EnumWindows($cb, [IntPtr]::Zero)
  , $out
}

function Open-Admin([string]$why) {
  $chrome = Get-Chrome
  if (-not $chrome) { Log "ERROR can't find chrome.exe ($why)"; return }
  $running = [bool](Get-Process chrome -ErrorAction SilentlyContinue)
  Start-Process -FilePath $chrome -ArgumentList (@('--new-window') + $Flags + @($Url))
  Log "opened the admin in a new Chrome window ($why)$(if ($running) { '; Chrome was already running, so its flags apply from its next fresh start' } else { ' with background throttling off' })"
}

function Restart-Admin([string]$why) {
  $wins = Get-AdminWindows
  if ($wins.Count) {
    foreach ($h in $wins) { [void][WD.N]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) } # WM_CLOSE: that window only
    for ($i = 0; $i -lt 20 -and @($wins | Where-Object { [WD.N]::IsWindow($_) }).Count; $i++) { Start-Sleep -Milliseconds 500 }
    Log "closed $($wins.Count) admin window(s) ($why)"
  } else {
    Log "WARNING no admin window of its own to close ($why): it may be a background tab in another window; opening a fresh one (close the old tab if you see it)"
  }
  Start-Sleep -Seconds 2
  Open-Admin "restart: $why"
  # restarts that don't help get further apart: 3, 6, 12, 24, then every 30 minutes
  $script:restarts++
  $wait = [Math]::Min(1800, $CooldownSeconds * [Math]::Pow(2, [Math]::Min(6, $script:restarts - 1)))
  $script:cooldownUntil = (Get-Date).AddSeconds($wait)
  $script:falseCount = 0
}

function Set-Awake {
  $ac = [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus -eq 'Online'
  # ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED while plugged in; normal power rules on battery
  [void][WD.N]::SetThreadExecutionState($(if ($ac) { [uint32]2147483651 } else { [uint32]2147483648 }))
  if ($ac -ne $script:wasAc) { Log $(if ($ac) { 'plugged in: keeping the laptop and screen awake' } else { 'on battery: normal sleep rules' }); $script:wasAc = $ac }
}
Add-Type -AssemblyName System.Windows.Forms

$script:falseCount = 0
$script:lastFalseAt = $null
$script:restarts = 0
$script:noRecordLogged = $false
$script:cooldownUntil = Get-Date
$script:wasAc = $null
$lastOk = Get-Date 0
Log "watchdog started (checks every $IntervalSeconds s; restart if secondsAgo > $StaleSeconds or connected=false $FalseChecks checks in a row)"

$first = $true
while ($true) {
  Set-Awake
  $key = Get-Key
  $st = $null; $err = $null
  if (-not $key) { $err = 'no station key (MCP_SECRET in ~\.mesticker-station\env)' }
  else {
    try { $st = (Invoke-RestMethod -Uri $Api -Headers @{ Authorization = "Bearer $key" } -TimeoutSec 20).station }
    catch { $err = $_.Exception.Message }
  }

  if ($err) {
    # can't see the station: don't touch Chrome on a guess (unless there's no admin at all at start-up),
    # and start the "not connected" count again: only checks in a row count
    Log "check failed: $err"
    $script:falseCount = 0
    if ($first -and -not (Get-AdminWindows).Count) { Open-Admin 'start-up, status unknown' }
  } else {
    $age = if ($st -and $null -ne $st.secondsAgo) { [double]$st.secondsAgo } else { [double]::PositiveInfinity }
    $conn = if ($st) { [bool]$st.connected } else { $false }
    $healthy = $age -le $StaleSeconds -and $conn
    # a sheet is being sent or printed: never close the admin under it (that aborts the job)
    $busy = ($st -and $st.current) -or ($st -and "$($st.printer)" -match 'busy|print|sending|decod|cut')
    # the printer itself reports a fault (paper, ribbon, cover, error code): a person has to fix it,
    # and reopening Chrome wouldn't help
    $fault = $st -and $age -le $StaleSeconds -and "$($st.printer)" -match 'error|attention|paper|ribbon|cover|jam|\b\d{4}\b'
    if ($busy -and -not $healthy -and $age -le $StaleSeconds) {
      Log "not restarting: a job is in progress ($($st.current.text); printer $($st.printer))"
      $script:falseCount = 0
    } elseif (-not $conn -and $age -le $StaleSeconds -and -not (Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -match 'VID_302C&PID_3101' })) {
      # printer off or unplugged: the admin reconnects by itself when it's back, reopening Chrome won't help
      if (-not $script:offLogged) { Log 'PRINTER OFF OR UNPLUGGED (not on USB): waiting for it, not restarting the admin'; $script:offLogged = $true }
      $script:falseCount = 0
    } elseif ($fault) {
      if ("$($st.printer)" -ne $script:lastFault) { Log "PRINTER NEEDS ATTENTION: $($st.printer) (not restarting the admin: fix it at the printer)"; $script:lastFault = "$($st.printer)" }
      $script:falseCount = 0
    } elseif ($first -and -not $healthy -and -not (Get-AdminWindows).Count) {
      Open-Admin 'start-up: admin not running'
      $script:cooldownUntil = (Get-Date).AddSeconds($CooldownSeconds)
    } elseif ((Get-Date) -lt $script:cooldownUntil) {
      if (-not $healthy) { Log "waiting for the admin to reconnect (secondsAgo=$age connected=$conn)" }
    } elseif ([double]::IsInfinity($age)) {
      # the site has no station record at all: its database is down, or the admin isn't signed in.
      # Reopening Chrome can't fix either (it once looped 1,775 times on this): just keep one window open.
      if (-not (Get-AdminWindows).Count) { Open-Admin 'no admin window'; $script:cooldownUntil = (Get-Date).AddSeconds($CooldownSeconds) }
      if (-not $script:noRecordLogged) { Log 'NO STATION RECORD from the site (database down, or the admin needs its key): leaving the admin open, not restarting it'; $script:noRecordLogged = $true }
    } elseif ($age -gt $StaleSeconds) {
      Restart-Admin "no check-in for $(if ([double]::IsInfinity($age)) { 'ever' } else { "$age s" })"
    } elseif (-not $conn) {
      # only consecutive minutes count: a gap (laptop asleep, check missed) starts over
      if ($script:lastFalseAt -and ((Get-Date) - $script:lastFalseAt).TotalSeconds -gt 2.5 * $IntervalSeconds) { $script:falseCount = 0 }
      $script:lastFalseAt = Get-Date
      $script:falseCount++
      Log "admin reports printer not connected ($($script:falseCount)/$FalseChecks)"
      if ($script:falseCount -ge $FalseChecks) { Restart-Admin "printer not connected for $FalseChecks checks" }
    } else {
      if ($script:falseCount -or $script:offLogged -or $script:lastFault) { Log 'printer connected again' }
      $script:falseCount = 0; $script:offLogged = $false; $script:lastFault = $null
    }
    if ($healthy) { $script:restarts = 0; $script:noRecordLogged = $false }
    if ($healthy -and ((Get-Date) - $lastOk).TotalMinutes -ge 15) {
      Log "ok: admin checked in ${age}s ago, printer $($st.printer) via $($st.kind), $($st.waiting) waiting"
      $lastOk = Get-Date
    }
  }
  $first = $false
  Start-Sleep -Seconds $IntervalSeconds
}
