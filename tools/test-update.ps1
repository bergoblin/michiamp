# Michiamp - tries an update without publishing it (maintainers only). Double-click test-update.cmd
$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot
$App  = Join-Path $env:LOCALAPPDATA 'Programs\Michiamp\Michiamp.exe'
if (-not (Test-Path $App)) { throw "Install Michiamp first (dist\Michiamp-<version>-setup.exe)." }
$Now  = (Get-Item $App).VersionInfo.FileVersion           # 0.9.5.0
$v    = [version]$Now
$Test = "$($v.Major).$($v.Minor).$($v.Build).$($v.Revision + 1)"
Write-Host "Installed: $Now. Building $Test to update to it..." -ForegroundColor Cyan
& (Join-Path $Root 'build-release.ps1') -TestVersion $Test -Sign
$Dist = Join-Path $Root 'dist'
if (-not (Test-Path (Join-Path $Dist 'Michiamp-update.txt'))) { throw "There is no signed update." }
Write-Host ""
Read-Host "Quit Michiamp (also from the tray) and press Enter"
Start-Process $App "`"--update-from=$Dist`""
Write-Host "Michiamp was opened. The notice appears after a few seconds." -ForegroundColor Green
