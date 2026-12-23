@echo off
setlocal
REM LUNA Windows installer bootstrapper (double-click friendly)
REM Runs the PowerShell installer. Pass through any arguments.

set "SCRIPT_DIR=%~dp0"
set "PS1=%SCRIPT_DIR%install-windows.ps1"

where powershell >nul 2>nul
if errorlevel 1 (
  echo [luna-install] ERROR: PowerShell non trovato.
  exit /b 1
)

if exist "%PS1%" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%" %*
  exit /b %errorlevel%
)

REM Fallback: download and run the installer from GitHub
echo [luna-install] Download installer PowerShell...
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/HardDisk011/LUNA/main/scripts/install-windows.ps1 | iex"
exit /b %errorlevel%
