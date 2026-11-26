@echo off
rem Double-click to install (or update) Michiamp for the current user. To uninstall: install.cmd -Uninstall
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
echo.
pause
