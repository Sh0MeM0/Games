Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SilentInstall normal
Var Mode
AutoCloseWindow true
SetCompress off
Name "ЭкоВодПроект"
OutFile "${OUT}"
Icon "${ICO}"
VIProductVersion "${VER}.0"
VIAddVersionKey /LANG=1049 "ProductName" "ЭкоВодПроект"
VIAddVersionKey /LANG=1049 "FileDescription" "Установка ЭкоВодПроект"
VIAddVersionKey /LANG=1049 "FileVersion" "${VER}"
VIAddVersionKey /LANG=1049 "LegalCopyright" "ЭкоВодПроект"
Function .onInit
  StrCpy $Mode ""
  IfSilent 0 +2
  StrCpy $Mode "/S"
  SetSilent silent
FunctionEnd
Section
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File /oname=EcoUpdate.exe "${INNER}"
  File /oname=release.json "${META}"
  ClearErrors
  ExecWait '"$PLUGINSDIR\EcoUpdate.exe" $Mode' $2
  IfErrors failed
  SetErrorLevel $2
  Quit
  failed:
  SetErrorLevel 1
SectionEnd
