# Michiamp - installs for the current user (no administrator rights needed).
#   Release package: copies the ready-made app from the "app" folder next to this script.
#   Source checkout: builds the app from "src" first (installs the .NET 10 SDK if needed).
#   Install / update:  Install.cmd
#   Uninstall:         Settings > Apps > Michiamp > Uninstall
#                      (or: install.cmd -Uninstall; add -DeleteData to delete your data without asking)
param([switch]$Uninstall, [switch]$DeleteData)

$ErrorActionPreference = 'Stop'
$AppName    = 'Michiamp'
$InstallDir = Join-Path $env:LOCALAPPDATA "Programs\$AppName"
$Shortcut   = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\$AppName.lnk"
$DeskLnk    = Join-Path ([Environment]::GetFolderPath('Desktop')) "$AppName.lnk"
$UninstKey  = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$AppName"
$RunKey     = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'

function Stop-App {
    # /T: with the web views it opened
    if (Get-Process -Name $AppName -ErrorAction SilentlyContinue) { & "$env:WINDIR\System32\taskkill.exe" /IM "$AppName.exe" /T /F | Out-Null }
    Start-Sleep -Milliseconds 700
}

# Deletes a folder; the web views may need a few seconds to let go of their files after they close
function Remove-Folder($path) {
    for ($i = 0; $i -lt 20 -and (Test-Path $path); $i++) {
        Remove-Item $path -Recurse -Force -ErrorAction SilentlyContinue
        if (Test-Path $path) { Start-Sleep -Milliseconds 500 }
    }
}

if ($Uninstall) {
    if (-not $DeleteData) {
        Write-Host "Do you also want to delete your Michiamp data on this PC?"
        Write-Host "(Google session and cookies, cache, last song, settings, equalizers, local lists and themes)"
        try { $DeleteData = (Read-Host "Type Y to delete everything, or press Enter to keep it") -match '^\s*y' } catch { }
    }
    Stop-App
    Remove-ItemProperty -Path $RunKey -Name $AppName -ErrorAction SilentlyContinue
    Remove-ItemProperty -Path $RunKey.Replace('\Run', '\Explorer\StartupApproved\Run') -Name $AppName -ErrorAction SilentlyContinue
    Remove-Item $Shortcut -Force -ErrorAction SilentlyContinue
    Remove-Item $DeskLnk -Force -ErrorAction SilentlyContinue
    Remove-Item $UninstKey -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Folder $InstallDir
    Remove-Folder (Join-Path $env:TEMP ".net\$AppName")
    Write-Host "Michiamp uninstalled."
    if ($DeleteData) {
        Remove-Folder (Join-Path $env:LOCALAPPDATA $AppName)
        Remove-Folder (Join-Path $env:APPDATA $AppName)
        Remove-Item (Join-Path ([Environment]::GetFolderPath('Desktop')) "$AppName-diagnostics.txt") -Force -ErrorAction SilentlyContinue
        Write-Host "Your data was deleted."
    } else {
        Write-Host "Your data remains in $env:LOCALAPPDATA\Michiamp and $env:APPDATA\Michiamp (you can delete it)."
    }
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
    # 1) .NET SDK (10 or later)
    $hasSdk = $false
    try {
        $sdks = & dotnet --list-sdks 2>$null
        if ($sdks | Where-Object { $_ -match '^[1-9]\d\.' }) { $hasSdk = $true }
    } catch { }
    if (-not $hasSdk) {
        Write-Host "Installing the .NET 10 SDK with winget (first time only)..." -ForegroundColor Cyan
        winget install --id Microsoft.DotNet.SDK.10 -e --accept-source-agreements --accept-package-agreements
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
