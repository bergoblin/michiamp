# Michiamp - installs for the current user (no administrator rights needed).
#   Release package: copies the ready-made app from the "app" folder next to this script.
#   Source checkout: builds the app from "src" first (installs the .NET 8 SDK if needed).
#   Install / update:  Install.cmd
#   Uninstall:         Settings > Apps > Michiamp > Uninstall
#                      (or: install.cmd -Uninstall)
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$AppName    = 'Michiamp'
$InstallDir = Join-Path $env:LOCALAPPDATA "Programs\$AppName"
$Shortcut   = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\$AppName.lnk"
$DeskLnk    = Join-Path ([Environment]::GetFolderPath('Desktop')) "$AppName.lnk"
$UninstKey  = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$AppName"
$RunKey     = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'

function Stop-App {
    Get-Process -Name $AppName -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Milliseconds 700
}

if ($Uninstall) {
    Stop-App
    Remove-ItemProperty -Path $RunKey -Name $AppName -ErrorAction SilentlyContinue
    Remove-Item $Shortcut -Force -ErrorAction SilentlyContinue
    Remove-Item $DeskLnk -Force -ErrorAction SilentlyContinue
    Remove-Item $UninstKey -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $InstallDir -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "Michiamp uninstalled."
    Write-Host "Your session and settings remain in $env:LOCALAPPDATA\Michiamp and $env:APPDATA\Michiamp (you can delete them)."
    return
}

$Prebuilt = Join-Path $PSScriptRoot 'app'
$Src      = Join-Path $PSScriptRoot 'src'
$UsePrebuilt = Test-Path (Join-Path $Prebuilt "$AppName.exe")
if (-not $UsePrebuilt -and -not (Test-Path (Join-Path $Src 'Michiamp.csproj'))) {
    throw "Cannot find the app (app\$AppName.exe) or its source code (src\Michiamp.csproj) next to this script."
}

$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_NOLOGO = '1'

if ($UsePrebuilt) {
    $Out = $Prebuilt
} else {
    # 1) .NET SDK (8 or later)
    $hasSdk = $false
    try {
        $sdks = & dotnet --list-sdks 2>$null
        if ($sdks | Where-Object { $_ -match '^(8|9|1\d)\.' }) { $hasSdk = $true }
    } catch { }
    if (-not $hasSdk) {
        Write-Host "Installing the .NET 8 SDK with winget (first time only)..." -ForegroundColor Cyan
        winget install --id Microsoft.DotNet.SDK.8 -e --accept-source-agreements --accept-package-agreements
        $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    }

    # 2) Build
    Write-Host "Building Michiamp..." -ForegroundColor Cyan
    $Out = Join-Path $PSScriptRoot 'publish'
    if (Test-Path $Out) { Remove-Item $Out -Recurse -Force }
    & dotnet publish (Join-Path $Src 'Michiamp.csproj') -c Release -r win-x64 --self-contained false `
        -p:PublishReadyToRun=true -o $Out
    if ($LASTEXITCODE -ne 0) { throw "The build failed. Check the messages above." }
}

# 3) Copy to %LOCALAPPDATA%\Programs\Michiamp
Stop-App
# Start clean so files from an older version never mix with the new ones (user data lives elsewhere)
if (Test-Path $InstallDir) { Remove-Item (Join-Path $InstallDir '*') -Recurse -Force -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Copy-Item -Path (Join-Path $Out '*') -Destination $InstallDir -Recurse -Force
Copy-Item -Path $PSCommandPath -Destination (Join-Path $InstallDir 'install.ps1') -Force
# The user chose to install: remove the "downloaded from the internet" mark so Windows does not warn again on every start
Get-ChildItem -Path $InstallDir -Recurse -File | Unblock-File -ErrorAction SilentlyContinue
$Exe = Join-Path $InstallDir "$AppName.exe"
$Version = ((Get-Item $Exe).VersionInfo.ProductVersion -split '\+')[0]

# 4) Shortcuts: Start menu and Desktop
$ws  = New-Object -ComObject WScript.Shell
foreach ($path in @($Shortcut, $DeskLnk)) {
    $lnk = $ws.CreateShortcut($path)
    $lnk.TargetPath       = $Exe
    $lnk.WorkingDirectory = $InstallDir
    $lnk.IconLocation     = "$Exe,0"
    $lnk.Description      = 'Minimal YouTube Music player'
    $lnk.Save()
}

# 5) "Installed apps" entry (to uninstall from Settings)
New-Item -Path $UninstKey -Force | Out-Null
$props = @{
    DisplayName     = $AppName
    DisplayVersion  = $Version
    Publisher       = 'Bergoblin'
    DisplayIcon     = $Exe
    InstallLocation = $InstallDir
    UninstallString = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$InstallDir\install.ps1`" -Uninstall"
}
foreach ($k in $props.Keys) { Set-ItemProperty -Path $UninstKey -Name $k -Value $props[$k] }
Set-ItemProperty -Path $UninstKey -Name NoModify -Value 1 -Type DWord
Set-ItemProperty -Path $UninstKey -Name NoRepair -Value 1 -Type DWord

# 6) Refresh the Windows icon cache (so the new icon shows up)
try { Start-Process -FilePath "$env:WINDIR\System32\ie4uinit.exe" -ArgumentList '-show' -WindowStyle Hidden -Wait } catch { }

Write-Host ""
Write-Host "Done. Michiamp is installed in $InstallDir" -ForegroundColor Green
Write-Host "You will find it in the Start menu and on the Desktop as 'Michiamp'."
Start-Process $Exe
