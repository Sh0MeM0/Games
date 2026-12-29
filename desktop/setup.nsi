Unicode true
RequestExecutionLevel user
ManifestDPIAware true
!include "MUI2.nsh"
!include "x64.nsh"
!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Orbita"
Name "Орбита"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Orbita"
!ifdef COMPACT
  SetCompressor /SOLID lzma
  SetCompressorDictSize 16
!else
  SetCompressor /SOLID zlib
!endif
VIProductVersion "${VER}.0"
VIAddVersionKey /LANG=1049 "ProductName" "Орбита"
VIAddVersionKey /LANG=1049 "FileDescription" "Установка Орбиты"
VIAddVersionKey /LANG=1049 "FileVersion" "${VER}"
VIAddVersionKey /LANG=1049 "LegalCopyright" "Орбита"
!define MUI_ICON "${ICO}"
!define MUI_UNICON "${ICO}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEFINISHPAGE_BITMAP "${PANEL}"
!define MUI_WELCOMEPAGE_TITLE "Установка Орбиты"
!define MUI_WELCOMEPAGE_TEXT "Орбита объединяет задачи, отделы, отчёты и видеовстречи в офисе и удалённо.$\r$\n$\r$\nПрограмма установится для текущего пользователя Windows. При первом запуске выберите основной или второстепенный компьютер.$\r$\n$\r$\nЕсли вы обновляете программу, сначала закройте её. На основном компьютере выйдите через значок в области уведомлений."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Orbita.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Запустить Орбиту"
!define MUI_FINISHPAGE_TITLE "Орбита установлена"
!define MUI_FINISHPAGE_TEXT "Для запуска используйте ярлык на рабочем столе или в меню «Пуск». Для работы из другого города на основном ПК откройте «Настройки» → «Доступ через интернет». На ПК сотрудника откройте приглашение."
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"

Function .onInit
  ReadRegStr $0 HKCU "${APPKEY}" "InstallLocation"
  StrCmp $0 "" +2
  StrCpy $INSTDIR "$0"
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Нужна 64-разрядная версия Windows 10 или Windows 11."
    Abort
  ${EndIf}
FunctionEnd

Function un.onInit
  MessageBox MB_OKCANCEL|MB_ICONINFORMATION "Закройте Орбиту перед удалением. Данные и настройки останутся на диске." IDOK +2
  Abort
FunctionEnd

Section "Орбита"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "${STAGE}/*"
  WriteRegStr HKCU "Software\Classes\orbita" "" "URL:Orbita"
  WriteRegStr HKCU "Software\Classes\orbita" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\orbita\shell\open\command" "" '"$INSTDIR\Orbita.exe" -- "%1"'
  IfFileExists "$SMSTARTUP\Orbita.lnk" 0 +2
  CreateShortcut "$SMSTARTUP\Orbita.lnk" "$INSTDIR\Orbita.exe"
  WriteUninstaller "$INSTDIR\Удалить.exe"
  CreateShortcut "$DESKTOP\Орбита.lnk" "$INSTDIR\Orbita.exe"
  CreateShortcut "$SMPROGRAMS\Орбита.lnk" "$INSTDIR\Orbita.exe"
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "Орбита"
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\Orbita.exe"
  WriteRegStr HKCU "${APPKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '"$INSTDIR\Удалить.exe"'
  WriteRegDWORD HKCU "${APPKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${APPKEY}" "NoModify" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\Орбита.lnk"
  Delete "$SMPROGRAMS\Орбита.lnk"
  Delete "$SMSTARTUP\Orbita.lnk"
  DeleteRegKey HKCU "Software\Classes\orbita"
  DeleteRegKey HKCU "${APPKEY}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Orbita"
  !include "${MANIFEST}"
  Delete "$INSTDIR\Удалить.exe"
  RMDir "$INSTDIR"
SectionEnd
