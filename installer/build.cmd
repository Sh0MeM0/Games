@echo off
setlocal
cd /d "%~dp0"
if not exist assets mkdir assets
copy /y "..\patches\*.bps" "assets\" >nul || exit /b 1
copy /y "..\patches\index.json" "assets\" >nul || exit /b 1
set GOOS=windows
set GOARCH=amd64
go test -count=1 . || exit /b 1
go build -trimpath -buildvcs=false -ldflags="-s -w -H windowsgui" -o ".\Mana-Luminous-Arc-RU-0.3.1.exe" .
