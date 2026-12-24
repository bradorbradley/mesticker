; Before an update or removal: ask the background keeper and the print station to stop.
; They get up to 20 seconds. A sheet in the printer still comes out, and its notes stay on disk.
!macro customInit
  ${If} ${FileExists} "$LOCALAPPDATA\Programs\mesticker-booth\MeSticker Booth.exe"
    ExecWait '"$LOCALAPPDATA\Programs\mesticker-booth\MeSticker Booth.exe" --stop-all'
  ${EndIf}
!macroend
!macro customUnInit
  ${If} ${FileExists} "$INSTDIR\MeSticker Booth.exe"
    ExecWait '"$INSTDIR\MeSticker Booth.exe" --stop-all'
  ${EndIf}
!macroend
!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MeSticker Booth"
!macroend
