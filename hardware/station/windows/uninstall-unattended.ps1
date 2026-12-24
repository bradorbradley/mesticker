# Stop and remove the unattended station and the booth screen. Orders, logs and settings stay.
#   powershell -ExecutionPolicy Bypass -File hardware\station\windows\uninstall-unattended.ps1
param([switch]$Quiet)
$dir = Join-Path $HOME 'MeSticker Orders\station'
if (-not $Quiet) {
  try {
    $st = Invoke-RestMethod 'http://127.0.0.1:4747/status' -TimeoutSec 2
    if ($st.current) { Write-Host 'A sheet is printing. It will finish, but let it come out before you print anything else.' -ForegroundColor Yellow }
  } catch {}
}
foreach ($t in 'MeSticker Station', 'MeSticker Booth Screen') {
  if (Get-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $t -Confirm:$false
  }
}
# stopping a task can leave the program it started: end those too, and only if the number is still really ours
foreach ($f in @(@('runner.pid', 'run-station.ps1'), @('station.pid', 'box\\main.mjs'), @('kiosk.pid', 'kiosk.ps1'), @('browser.pid', 'MeSticker Booth'))) {
  $p = Join-Path $dir $f[0]
  if (-not (Test-Path $p)) { continue }
  $id = (Get-Content $p | Select-Object -First 1) -as [int]
  if ($id) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue
    if ($proc -and $proc.CommandLine -match $f[1]) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
  }
  Remove-Item $p -Force -ErrorAction SilentlyContinue
}
if (-not $Quiet) {
  $desktop = [Environment]::GetFolderPath('Desktop')
  Remove-Item (Join-Path $desktop 'MeSticker print station.url'), (Join-Path $desktop 'Open the booth.lnk') -Force -ErrorAction SilentlyContinue
  Write-Host "Removed. Orders and logs are still in $dir"
}
