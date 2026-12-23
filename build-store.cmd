@echo off
rem Builds dist\Michiamp-<version>-store.msix for the Microsoft Store (maintainers only).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-store.ps1"
echo.
pause
