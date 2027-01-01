Unicode true
RequestExecutionLevel user
ManifestDPIAware true
!include "MUI2.nsh"
!include "x64.nsh"
!include "nsDialogs.nsh"
!include "WordFunc.nsh"
!include "FileFunc.nsh"
Var Stage
Var AutoPID
Var TrayStart
Var NoRestart
AllowSkipFiles off
Var Existing
Var OldVersion
Var Upgrade
Var RemoveApp
!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Orbita"
Name "ЭкоВодПроект"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Orbita"
!ifdef COMPACT
  SetCompressor /SOLID lzma
  SetCompressorDictSize 16
!else
  SetCompressor zlib
!endif
VIProductVersion "${VER}.0"
VIAddVersionKey /LANG=1049 "ProductName" "ЭкоВодПроект"
VIAddVersionKey /LANG=1049 "FileDescription" "Установка ЭкоВодПроект"
VIAddVersionKey /LANG=1049 "FileVersion" "${VER}"
VIAddVersionKey /LANG=1049 "LegalCopyright" "ЭкоВодПроект"
!define MUI_ICON "${ICO}"
!define MUI_UNICON "${ICO}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEFINISHPAGE_BITMAP "${PANEL}"
!define MUI_WELCOMEPAGE_TITLE "Установка ЭкоВодПроект"
!define MUI_WELCOMEPAGE_TEXT "ЭкоВодПроект объединяет задачи, отделы, отчёты и видеовстречи в офисе и удалённо.$\r$\n$\r$\nПрограмма установится для текущего пользователя Windows. При первом запуске выберите основной или второстепенный компьютер.$\r$\n$\r$\nЕсли вы обновляете программу, сначала закройте её. На основном компьютере выйдите через значок в области уведомлений."
Page custom Maintenance MaintenanceLeave
!define MUI_PAGE_CUSTOMFUNCTION_PRE FreshOnly
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_PRE FreshOnly
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Orbita.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Запустить ЭкоВодПроект"
!define MUI_FINISHPAGE_TITLE "Установка завершена"
!define MUI_FINISHPAGE_TEXT "Для запуска используйте ярлык на рабочем столе или в меню «Пуск». Для работы из другого города на основном ПК откройте «Настройки» → «Доступ через интернет». На ПК сотрудника откройте приглашение."
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"

Function FreshOnly
  ${If} $Existing != ""
    Abort
  ${EndIf}
FunctionEnd

!macro RequireClosed
  checkClosed:
    IfFileExists "$INSTDIR\Orbita.exe" 0 appClosed
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\Orbita.exe", i 0x40000000, i 0, p 0, i 3, i 0, p 0) p.r1'
    ${If} $1 == -1
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Закройте приложение через значок в трее → «Выйти». Проверьте доступ к файлам и нажмите «Повторить»." /SD IDCANCEL IDRETRY checkClosed
      Abort
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p r1)'
  appClosed:
!macroend

Function Maintenance
  ${If} $Existing == ""
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "ЭкоВодПроект уже установлен" "Установленная версия  $OldVersion     •     Версия установщика  ${VER}"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 2u 100% 20u "Папка программы  $Existing"
  Pop $0
  ${NSD_CreateRadioButton} 0 28u 100% 14u "Обновить"
  Pop $Upgrade
  ${NSD_Check} $Upgrade
  ${NSD_CreateLabel} 12u 46u 94% 28u "Сохранить данные и подключения. Перед открытием базы в новой версии программа создаст резервную копию."
  Pop $0
  ${NSD_CreateRadioButton} 0 80u 100% 14u "Удалить"
  Pop $RemoveApp
  ${NSD_CreateLabel} 12u 98u 94% 24u "Удалить только программу и ярлыки. База, вложения и настройки останутся на компьютере."
  Pop $0
  ${NSD_CreateLabel} 0 130u 100% 18u "Сначала выйдите из приложения через значок в трее."
  Pop $0
  nsDialogs::Show
FunctionEnd

Function MaintenanceLeave
  ${NSD_GetState} $RemoveApp $0
  ${If} $0 == ${BST_CHECKED}
    IfFileExists "$Existing\Удалить.exe" +3
    MessageBox MB_ICONSTOP "Файл удаления не найден. Сначала восстановите программу через «Обновить»."
    Abort
    !insertmacro RequireClosed
    ClearErrors
    Exec '"$Existing\Удалить.exe"'
    IfErrors 0 +3
    MessageBox MB_ICONSTOP "Не удалось запустить удаление."
    Abort
    Quit
  ${EndIf}
FunctionEnd

Function .onInit
  ReadRegStr $0 HKCU "${APPKEY}" "InstallLocation"
  StrCpy $Existing ""
  ${If} $0 != ""
    StrCpy $INSTDIR "$0"
  ${EndIf}
  IfFileExists "$INSTDIR\Orbita.exe" 0 noInstall
    StrCpy $Existing "$INSTDIR"
    ReadRegStr $OldVersion HKCU "${APPKEY}" "DisplayVersion"
  noInstall:
  StrCpy $AutoPID ""
  StrCpy $TrayStart ""
  StrCpy $NoRestart ""
  IfSilent 0 normalStart
  ${GetParameters} $2
  ClearErrors
  ${GetOptions} $2 "/ECOAUTO=" $AutoPID
  IfErrors normalStart
  ${If} $Existing == ""
    SetErrorLevel 2
    Abort
  ${EndIf}
  ClearErrors
  ${GetOptions} $2 "/ECOTRAY" $3
  IfErrors +2
  StrCpy $TrayStart "--eco-tray"
  ClearErrors
  ${GetOptions} $2 "/ECOEXIT" $3
  IfErrors +2
  StrCpy $NoRestart "1"
  System::Call 'kernel32::OpenProcess(i 0x100000, i 0, i $AutoPID) p.r1'
  ${If} $1 != 0
    System::Call 'kernel32::WaitForSingleObject(p r1,i 45000)i.r2'
    System::Call 'kernel32::CloseHandle(p r1)'
    ${If} $2 != 0
      SetErrorLevel 3
      Abort
    ${EndIf}
  ${EndIf}
  normalStart:
  ClearErrors
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Нужна 64-разрядная версия Windows 10 или Windows 11."
    Abort
  ${EndIf}
FunctionEnd

Function un.onInit
  !insertmacro RequireClosed
  MessageBox MB_OKCANCEL|MB_ICONINFORMATION "Закройте ЭкоВодПроект перед удалением. Данные и настройки останутся на диске." IDOK +2
  Abort
FunctionEnd

Section "ЭкоВодПроект"
  SetShellVarContext current
  ${If} $Existing != ""
    StrCpy $INSTDIR "$Existing"
    ${VersionCompare} "$OldVersion" "${VER}" $0
    ${If} $0 == 1
      MessageBox MB_ICONSTOP "Уже установлена более новая версия. Установка предыдущей версии отменена." /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}
  !insertmacro RequireClosed
  ; Stage on the installation volume. Never swap a directory containing user data.
  ClearErrors
  CreateDirectory "$INSTDIR"
  GetTempFileName $Stage "$INSTDIR"
  IfErrors stageFailed
  Delete "$Stage"
  CreateDirectory "$Stage"
  IfErrors stageFailed
  SetOutPath "$Stage"
  File /r "${STAGE}/*"
  IfErrors stageFailed
  CreateDirectory "$Stage\resources\distribution"
  System::Call 'kernel32::CopyFileW(w "$EXEPATH", w "$Stage\resources\distribution\EcoUpdate.exe", i 1)i.r0'
  StrCmp $0 0 stageFailed
  IfFileExists "$EXEDIR\release.json" 0 manualInstall
    System::Call 'kernel32::CopyFileW(w "$EXEDIR\release.json", w "$Stage\resources\distribution\release.json", i 1)i.r0'
    StrCmp $0 0 stageFailed packageReady
  manualInstall:
    StrCmp $AutoPID "" 0 stageFailed
    ClearErrors
    FileOpen $1 "$Stage\resources\distribution\release.json" w
    IfErrors stageFailed
    FileWrite $1 "{}"
    FileClose $1
    IfErrors stageFailed
  packageReady:
  SetOutPath "$INSTDIR"
  !include "${SWAP}"
  Goto filesReady
  stageFailed:
    MessageBox MB_ICONSTOP "Не удалось подготовить обновление. Проверьте свободное место и права на папку программы. Данные не удалены." /SD IDOK
    SetErrorLevel 4
    Abort
  filesReady:
  WriteRegStr HKCU "Software\Classes\orbita" "" "URL:ЭкоВодПроект"
  WriteRegStr HKCU "Software\Classes\orbita\DefaultIcon" "" "$INSTDIR\resources\EcoVodProekt.ico,0"
  WriteRegStr HKCU "Software\Classes\orbita" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\orbita\shell\open\command" "" '"$INSTDIR\Orbita.exe" -- "%1"'
  ; Set the default once. Preserve later changes made in app settings.
  ReadRegStr $0 HKCU "${APPKEY}" "StartupConfigured"
  StrCmp $0 "1" 0 +2
  IfFileExists "$SMSTARTUP\Orbita.lnk" 0 +2
  CreateShortcut "$SMSTARTUP\Orbita.lnk" "$INSTDIR\Orbita.exe" "--eco-autostart" "$INSTDIR\resources\EcoVodProekt.ico" 0
  Delete "$DESKTOP\Орбита.lnk"
  Delete "$SMPROGRAMS\Орбита.lnk"
  WriteUninstaller "$INSTDIR\Удалить.exe"
  CreateShortcut "$DESKTOP\ЭкоВодПроект.lnk" "$INSTDIR\Orbita.exe" "" "$INSTDIR\resources\EcoVodProekt.ico" 0
  CreateShortcut "$SMPROGRAMS\ЭкоВодПроект.lnk" "$INSTDIR\Orbita.exe" "" "$INSTDIR\resources\EcoVodProekt.ico" 0
  WriteRegStr HKCU "${APPKEY}" "StartupConfigured" "1"
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "ЭкоВодПроект"
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\resources\EcoVodProekt.ico,0"
  WriteRegStr HKCU "${APPKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '"$INSTDIR\Удалить.exe"'
  WriteRegDWORD HKCU "${APPKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${APPKEY}" "NoModify" 1
  ${If} $AutoPID != ""
  ${AndIf} $NoRestart == ""
    Exec '"$INSTDIR\Orbita.exe" $TrayStart'
  ${EndIf}
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\ЭкоВодПроект.lnk"
  Delete "$SMPROGRAMS\ЭкоВодПроект.lnk"
  Delete "$SMSTARTUP\Orbita.lnk"
  DeleteRegKey HKCU "Software\Classes\orbita"
  DeleteRegKey HKCU "${APPKEY}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Orbita"
  !include "${MANIFEST}"
  Delete "$INSTDIR\Удалить.exe"
  RMDir "$INSTDIR"
SectionEnd
