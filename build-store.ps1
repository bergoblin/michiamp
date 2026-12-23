# Michiamp - builds the package for the Microsoft Store (maintainers only).
#   Usage: double-click build-store.cmd
#   Output: dist\Michiamp-<version>-store.msix, to upload to Partner Center (the Store signs it).
#           dist\Michiamp-<version>-store-test.zip, the same files to install and test on a PC with Developer Mode
$ErrorActionPreference = 'Stop'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_NOLOGO = '1'

$Root    = $PSScriptRoot
$Project = Join-Path $Root 'src\Michiamp.csproj'
[xml]$proj = Get-Content $Project
$Version = ($proj.Project.PropertyGroup | Where-Object { $_.Version } | Select-Object -First 1).Version
if (-not $Version) { throw "Cannot read <Version> from src\Michiamp.csproj." }

# The Store does not accept versions that start with 0 and keeps the last number for itself:
# 0.9.5 is packed as 1.9.5.0, and 1.0.0 will be 2.0.0.0. The app itself shows the real version.
$v = [version]$Version
$PackageVersion = "$($v.Major + 1).$($v.Minor).$($v.Build).0"

$Work   = Join-Path $Root 'dist\store'
$Layout = Join-Path $Work 'package'
$Msix   = Join-Path $Root "dist\Michiamp-$Version-store.msix"
$Installed = Get-AppxPackage -Name 'Bergoblin.Michiamp'
if ($Installed -and $Installed.IsDevelopmentMode) {
    # A test install runs from this same folder: remove it before replacing the files
    Write-Host "Removing the previous test install..."
    $Installed | Remove-AppxPackage
}
if (Test-Path $Work) { Remove-Item $Work -Recurse -Force }
if (Test-Path $Msix) { Remove-Item $Msix -Force }
New-Item -ItemType Directory -Force -Path $Layout | Out-Null

# --- Packaging tools of the Windows SDK: the installed ones, or Microsoft's NuGet package (downloaded once) ---
function Find-Tool($name) {
    $kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
    if (-not (Test-Path $kits)) { return $null }
    Get-ChildItem $kits -Directory -Filter '10.*' | Sort-Object { [version]$_.Name } -Descending |
        ForEach-Object { Join-Path $_.FullName "x64\$name" } | Where-Object { Test-Path $_ } | Select-Object -First 1
}
$MakeAppx = Find-Tool 'makeappx.exe'
$MakePri  = Find-Tool 'makepri.exe'
if (-not $MakeAppx -or -not $MakePri) {
    $Tools = Join-Path $env:LOCALAPPDATA 'MichiampBuild\sdk-tools'
    if (-not (Test-Path $Tools)) {
        Write-Host "Downloading Microsoft's packaging tools (only the first time)..." -ForegroundColor Cyan
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $ProgressPreference = 'SilentlyContinue'
        $pkg = Join-Path $Work 'sdk-tools.zip'
        Invoke-WebRequest 'https://www.nuget.org/api/v2/package/Microsoft.Windows.SDK.BuildTools' -OutFile $pkg -UseBasicParsing
        Expand-Archive $pkg $Tools -Force
        Remove-Item $pkg -Force
    }
    $found = { param($n) Get-ChildItem $Tools -Recurse -Filter $n | Where-Object { $_.Directory.Name -eq 'x64' } | Select-Object -First 1 -ExpandProperty FullName }
    $MakeAppx = & $found 'makeappx.exe'
    $MakePri  = & $found 'makepri.exe'
    if (-not $MakeAppx -or -not $MakePri) { throw "The packaging tools were not found in $Tools. Delete that folder and try again." }
}

# --- App ---
Write-Host "Building Michiamp $Version for the Store..." -ForegroundColor Cyan
& dotnet publish $Project -c Release -r win-x64 --self-contained true `
    -p:PublishSingleFile=false -p:PublishReadyToRun=true `
    -p:DebugType=None -p:DebugSymbols=false -o (Join-Path $Layout 'app')
if ($LASTEXITCODE -ne 0) { throw "The build failed. Check the messages above." }
Remove-Item (Join-Path $Layout 'app\Microsoft.Web.WebView2.*.xml') -Force -ErrorAction SilentlyContinue   # documentation

# --- Manifest and pictures ---
$manifest = [IO.File]::ReadAllText((Join-Path $Root 'store\AppxManifest.xml')).Replace('{VERSION}', $PackageVersion)
[IO.File]::WriteAllText((Join-Path $Layout 'AppxManifest.xml'), $manifest, (New-Object Text.UTF8Encoding $false))
Copy-Item (Join-Path $Root 'store\Assets') $Layout -Recurse
Copy-Item (Join-Path $Root 'LICENSE') $Layout
Copy-Item (Join-Path $Root 'THIRD-PARTY-NOTICES.md') $Layout

# Index of the pictures by size. It is made in a folder with only them, so files of the app are not taken as resources.
$Pri = Join-Path $Work 'pri'
New-Item -ItemType Directory -Force -Path $Pri | Out-Null
Copy-Item (Join-Path $Layout 'AppxManifest.xml') $Pri
Copy-Item (Join-Path $Layout 'Assets') $Pri -Recurse
$PriConfig = Join-Path $Work 'priconfig.xml'
& $MakePri createconfig /cf $PriConfig /dq en-US /o | Out-Null
if ($LASTEXITCODE -ne 0) { throw "makepri could not create its configuration." }
[xml]$cfg = Get-Content $PriConfig
$split = $cfg.SelectSingleNode('/resources/packaging')
if ($split) { [void]$split.ParentNode.RemoveChild($split); $cfg.Save($PriConfig) }   # one file with all the sizes
& $MakePri new /pr $Pri /cf $PriConfig /mn (Join-Path $Pri 'AppxManifest.xml') /of (Join-Path $Layout 'resources.pri') /o | Out-Null
if ($LASTEXITCODE -ne 0) { throw "makepri could not index the pictures." }

# --- Package ---
& $MakeAppx pack /d $Layout /p $Msix /o | Out-Null
if ($LASTEXITCODE -ne 0) {
    & $MakeAppx pack /d $Layout /p $Msix /o   # again, showing the reason
    throw "makeappx could not create the package. Check the messages above."
}
$mb = [math]::Round((Get-Item $Msix).Length / 1MB, 1)
Write-Host ""
Write-Host "Store package ready: dist\Michiamp-$Version-store.msix ($mb MB, package version $PackageVersion)" -ForegroundColor Green

# --- Test: a folder that can be copied to any PC with Developer Mode ---
$testCmd = @'
@echo off
rem Installs this copy of Michiamp to test it, as the Microsoft Store would. Needs Developer Mode.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-test.ps1"
echo.
pause
'@
$testPs = @'
$dev = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock' -ErrorAction SilentlyContinue).AllowDevelopmentWithoutDevLicense
if ($dev -ne 1) {
    Write-Host "Turn on Developer Mode first (Windows Settings, search for 'Developer'), then run this again." -ForegroundColor Yellow
    Start-Process 'ms-settings:developers'
    return
}
try {
    Get-ChildItem $PSScriptRoot -Recurse -File | Unblock-File
    Get-AppxPackage -Name 'Bergoblin.Michiamp' | Where-Object { $_.IsDevelopmentMode } | Remove-AppxPackage -ErrorAction Stop
    Add-AppxPackage -Register (Join-Path $PSScriptRoot 'package\AppxManifest.xml') -ErrorAction Stop
    Write-Host "Installed. Open Michiamp from the Start menu. Do not move or delete this folder while you test it." -ForegroundColor Green
    Write-Host "To remove it: Windows Settings > Apps > Michiamp > Uninstall."
} catch {
    Write-Host "It could not be installed:" -ForegroundColor Red
    Write-Host $_.Exception.Message
}
'@
Set-Content (Join-Path $Work 'Install-test.cmd') $testCmd -Encoding ASCII
Set-Content (Join-Path $Work 'Install-test.ps1') $testPs -Encoding ASCII
Remove-Item $Pri -Recurse -Force
Remove-Item $PriConfig -Force
$TestZip = Join-Path $Root "dist\Michiamp-$Version-store-test.zip"
if (Test-Path $TestZip) { Remove-Item $TestZip -Force }
Compress-Archive -Path (Join-Path $Work '*') -DestinationPath $TestZip
Write-Host "To test it: extract dist\Michiamp-$Version-store-test.zip on a PC with Developer Mode and run Install-test.cmd."
Start-Process explorer.exe "/select,`"$TestZip`""
