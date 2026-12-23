@echo off
rem Keys that sign the updates: create them, put them in this project or change a password (maintainers only).
dotnet run "%~dp0update-keys.cs" -- menu "%~dp0..\src\UpdateKey.cs"
echo.
pause
