@echo off
setlocal
for %%I in ("%~dp0.") do set "APP_DIR=%%~fI"
set "ELECTRON_EXE=%APP_DIR%\..\node_modules\electron\dist\electron.exe"
if defined KADR_ELECTRON set "ELECTRON_EXE=%KADR_ELECTRON%"
if not exist "%ELECTRON_EXE%" if exist "%APP_DIR%\node_modules\electron\dist\electron.exe" set "ELECTRON_EXE=%APP_DIR%\node_modules\electron\dist\electron.exe"

if exist "%ELECTRON_EXE%" (
  start "" "%ELECTRON_EXE%" "%APP_DIR%"
  exit /b 0
)

echo Electron not found at "%ELECTRON_EXE%".
echo Install it with: npm.cmd install electron
echo Or simply open "%APP_DIR%\renderer\index.html" in your browser.
pause
