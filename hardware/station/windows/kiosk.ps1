# The booth, full screen on this laptop, opened again if it closes or crashes. Printing doesn't depend on it.
#   kiosk.ps1 -Url https://mesticker.fun/booth?kiosk=1     (started by the 'MeSticker Booth Screen' task)
#   kiosk.ps1 -Reopen                                      bring it back after "Close the booth screen"
param([string]$Url, [switch]$Reopen)
$dir = Join-Path $HOME 'MeSticker Orders\station'
New-Item -ItemType Directory -Force $dir | Out-Null
$closed = Join-Path $dir 'booth-closed'   # written by "Close the booth screen" on the station's page
if ($Reopen) {
  Remove-Item $closed -Force -ErrorAction SilentlyContinue
  Start-ScheduledTask -TaskName 'MeSticker Booth Screen'
  exit
}
Set-Content (Join-Path $dir 'kiosk.pid') $PID
Remove-Item $closed -Force -ErrorAction SilentlyContinue

# Chrome first: it remembers "allow camera" for the booth. Edge's kiosk mode always starts private and asks again each time.
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
# its own profile, so it's a separate browser from the owner's (and the only one we ever close)
$browserProfile = Join-Path $env:LOCALAPPDATA 'MeSticker Booth'
$common = "--user-data-dir=`"$browserProfile`" --no-first-run --no-default-browser-check --disable-session-crashed-bubble --overscroll-history-navigation=0 --disable-pinch"
if ($chrome) { $exe = $chrome; $arguments = "--kiosk $common `"$Url`"" }
elseif ($edge) { $exe = $edge; $arguments = "--kiosk `"$Url`" --edge-kiosk-type=fullscreen --kiosk-idle-timeout-minutes=0 $common" }
else { Add-Content (Join-Path $dir 'runner.log') "$(Get-Date -Format o) KIOSK no Chrome or Edge found"; exit 1 }

while ($true) {
  if (Test-Path $closed) { Start-Sleep -Seconds 2; continue }
  $t0 = Get-Date
  $p = Start-Process -FilePath $exe -ArgumentList $arguments -PassThru
  Set-Content (Join-Path $dir 'browser.pid') $p.Id
  while (-not $p.HasExited) {
    Start-Sleep -Seconds 1
    if (Test-Path $closed) {
      [void]$p.CloseMainWindow()
      if (-not $p.WaitForExit(4000)) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
    }
  }
  # don't spin if it can't stay open
  if (((Get-Date) - $t0).TotalSeconds -lt 10) { Start-Sleep -Seconds 10 } else { Start-Sleep -Seconds 1 }
}
