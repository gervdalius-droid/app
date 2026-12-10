; Dėdės Baldai — Windows installer (built on Linux with makensis, no Wine)
; Installs for the current user only (no administrator rights): %LOCALAPPDATA%\Programs\Dedes Baldai
; Start menu + desktop shortcuts, an uninstaller in "Apps & features".
Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"

!define NAME "Dėdės Baldai"
!define EXE "DedesBaldai.exe"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\lt.dedesbaldai.hub"
!ifndef VERSION
  !define VERSION "1.0.0"
!endif
!ifndef SRC
  !define SRC "dist/win-unpacked"
!endif
!ifndef OUT
  !define OUT "dist/Dedes-Baldai-${VERSION}-Windows.exe"
!endif

Name "${NAME}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Dedes Baldai"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${NAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1063 "ProductName" "${NAME}"
VIAddVersionKey /LANG=1063 "FileDescription" "${NAME} — diegimas"
VIAddVersionKey /LANG=1063 "CompanyName" "Ričardo Gervinsko įmonė"
VIAddVersionKey /LANG=1063 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1063 "LegalCopyright" "© 2026 Dėdės Baldai"

!define MUI_ICON "build/icon.ico"
!define MUI_UNICON "build/icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Paleisti ${NAME}"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Lithuanian"

Section "Install"
  ; close a running copy first, so its files can be replaced (an update installs over the old one)
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Sleep 500
  SetOutPath "$INSTDIR"
  File /r "${SRC}/*"
  WriteUninstaller "$INSTDIR\Pašalinti.exe"
  CreateShortCut "$SMPROGRAMS\${NAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  CreateShortCut "$DESKTOP\${NAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "Publisher" "Ričardo Gervinsko įmonė"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Pašalinti.exe"'
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${REGKEY}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM "${EXE}"'
  Sleep 500
  Delete "$SMPROGRAMS\${NAME}.lnk"
  Delete "$DESKTOP\${NAME}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${REGKEY}"
SectionEnd
