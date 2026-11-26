@echo off
rem Builds dist\Michiamp-<version>-win-x64.zip for a GitHub release (maintainers only).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-release.ps1"
echo.
pause
