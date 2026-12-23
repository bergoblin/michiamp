@echo off
rem Tries an update without publishing it: builds a version with one more number and lets the installed one find it.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0test-update.ps1"
echo.
pause
