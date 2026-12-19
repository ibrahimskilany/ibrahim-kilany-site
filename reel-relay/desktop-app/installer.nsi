; ReelRelay for Windows: per-user install, no admin rights needed.
Unicode true
!include "MUI2.nsh"

!define APP "ReelRelay"
!define VERSION "1.2"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ReelRelay"
!define STOP_APP "powershell -NoProfile -ExecutionPolicy Bypass -Command $\"Get-Process pythonw -ErrorAction SilentlyContinue | Where-Object { $$_.Path -like '$INSTDIR\*' } | Stop-Process -Force$\""

Name "${APP}"
OutFile "build\ReelRelay-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\ReelRelay"
InstallDirRegKey HKCU "Software\ReelRelay" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${APP} ${VERSION}"
VIProductVersion "1.2.0.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "${APP} installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "ReelRelay"

!define MUI_ICON "build\reelrelay.ico"
!define MUI_UNICON "build\reelrelay.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "ReelRelay watches your Telegram groups and reposts their new videos to YouTube, Instagram and TikTok.$\r$\n$\r$\nIt runs on this computer. After installing, it opens a window that walks you through setup."
!define MUI_FINISHPAGE_RUN "$INSTDIR\ReelRelay.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open ReelRelay now"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "ReelRelay" SecMain
  SectionIn RO
  nsExec::Exec '${STOP_APP}'
  Sleep 500
  RMDir /r "$INSTDIR\runtime"
  RMDir /r "$INSTDIR\app"
  SetOutPath "$INSTDIR"
  File "build\ReelRelay.exe"
  File /r "build\dist\runtime"
  File /r "build\dist\app"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\ReelRelay.lnk" "$INSTDIR\ReelRelay.exe"
  WriteRegStr HKCU "Software\ReelRelay" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${APP}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\ReelRelay.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" "$\"$INSTDIR\Uninstall.exe$\""
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
SectionEnd

Section "Desktop shortcut" SecDesktop
  CreateShortCut "$DESKTOP\ReelRelay.lnk" "$INSTDIR\ReelRelay.exe"
SectionEnd

Section "Start with Windows (keeps posting after a restart)" SecStartup
  CreateShortCut "$SMSTARTUP\ReelRelay.lnk" "$INSTDIR\ReelRelay.exe" "--background"
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecMain} "The app itself."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "An icon on your desktop."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecStartup} "Starts quietly in the background when you sign in to Windows, so new videos keep getting posted."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  nsExec::Exec '${STOP_APP}'
  Sleep 500
  Delete "$SMPROGRAMS\ReelRelay.lnk"
  Delete "$DESKTOP\ReelRelay.lnk"
  Delete "$SMSTARTUP\ReelRelay.lnk"
  RMDir /r "$INSTDIR\runtime"
  RMDir /r "$INSTDIR\app"
  Delete "$INSTDIR\ReelRelay.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\ReelRelay"
  MessageBox MB_YESNO|MB_DEFBUTTON2 "Also delete your ReelRelay settings, logins and queued videos?$\r$\n(Choose No to keep them for a later reinstall.)" IDNO keep
    RMDir /r "$LOCALAPPDATA\ReelRelay"
  keep:
SectionEnd
