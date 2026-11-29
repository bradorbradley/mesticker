# Start the Chrome print-admin watchdog at log-on (current user, no admin rights), with no window.
#   powershell -ExecutionPolicy Bypass -File hardware\station\windows\install-admin-watchdog.ps1
#   Stop:   Stop-ScheduledTask -TaskName 'MeSticker Admin Watchdog'
#   Remove: Unregister-ScheduledTask -TaskName 'MeSticker Admin Watchdog' -Confirm:$false
# This does NOT start the old StixCut station ('MeSticker Station').
$script = Join-Path $PSScriptRoot 'admin-watchdog.ps1'
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$script`""
# at log-on, plus every minute: if the watchdog itself ever stops it's back within a minute
# (IgnoreNew: a running watchdog is never doubled)
$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$again = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'MeSticker Admin Watchdog' -Action $action -Trigger @($logon, $again) -Settings $settings -Principal $principal -Force | Out-Null
"Registered 'MeSticker Admin Watchdog'. Log: $HOME\MeSticker Orders\admin-watchdog.log"
