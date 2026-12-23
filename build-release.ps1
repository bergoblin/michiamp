# Michiamp - builds the release package for GitHub (maintainers only).
#   Usage: double-click build-release.cmd
#   Output: dist\Michiamp-<version>-setup.exe (installer, needs Inno Setup) and
#           dist\Michiamp-<version>-win-x64.zip (portable), each with a .sha256 file
#           dist\Michiamp-update.txt (signed; without it in the release, the installed versions do not find the update)
# The app is published as a self-contained single-file exe, so users do not need .NET installed.
param([string]$TestVersion, [switch]$Sign)   # only for tools\test-update.ps1
$ErrorActionPreference = 'Stop'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_NOLOGO = '1'

$Root    = $PSScriptRoot
$Project = Join-Path $Root 'src\Michiamp.csproj'
[xml]$proj = Get-Content $Project
$Version = ($proj.Project.PropertyGroup | Where-Object { $_.Version } | Select-Object -First 1).Version
if ($TestVersion) { $Version = $TestVersion }
if (-not $Version) { throw "Cannot read <Version> from src\Michiamp.csproj." }

$Name  = "Michiamp-$Version-win-x64"
$Stage = Join-Path $Root "dist\$Name"
$Zip   = Join-Path $Root "dist\$Name.zip"
if (Test-Path $Stage) { Remove-Item $Stage -Recurse -Force }
if (Test-Path $Zip)   { Remove-Item $Zip -Force }
New-Item -ItemType Directory -Force -Path $Stage | Out-Null

Write-Host "Building Michiamp $Version..." -ForegroundColor Cyan
& dotnet publish $Project -c Release -r win-x64 --self-contained true `
    -p:Version=$Version -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true `
    -p:EnableCompressionInSingleFile=true -p:PublishReadyToRun=true `
    -p:DebugType=None -p:DebugSymbols=false -o (Join-Path $Stage 'app')
if ($LASTEXITCODE -ne 0) { throw "The build failed. Check the messages above." }
Remove-Item (Join-Path $Stage 'app\Microsoft.Web.WebView2.*.xml') -Force -ErrorAction SilentlyContinue   # documentation

# Installer, licenses and a short read-me next to the app
Copy-Item (Join-Path $Root 'install.ps1') $Stage
Copy-Item (Join-Path $Root 'install.cmd') (Join-Path $Stage 'Install.cmd')
Copy-Item (Join-Path $Root 'LICENSE') $Stage
Copy-Item (Join-Path $Root 'THIRD-PARTY-NOTICES.md') $Stage
@"
Michiamp $Version - lightweight YouTube Music player for Windows
https://github.com/bergoblin/michiamp

INSTALL:  double-click Install.cmd (no administrator rights needed).
          It installs to %LOCALAPPDATA%\Programs\Michiamp and adds Start menu and Desktop shortcuts.
PORTABLE: you can also run app\Michiamp.exe directly without installing.
UNINSTALL: Windows Settings > Apps > Michiamp > Uninstall.

Official downloads only come from https://github.com/bergoblin/michiamp/releases
Michiamp is an unofficial app, not affiliated with Google. YouTube Music is a trademark of Google LLC.
"@ | Set-Content -Path (Join-Path $Stage 'README.txt') -Encoding UTF8

Compress-Archive -Path (Join-Path $Stage '*') -DestinationPath $Zip

function Write-Hash($file) {
    $h = (Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
    "$h  $(Split-Path $file -Leaf)" | Set-Content -Path "$file.sha256" -Encoding ASCII
    return $h
}
$zipHash = Write-Hash $Zip

# Installer (Michiamp-<version>-setup.exe) with Inno Setup, if it is installed
$Setup = Join-Path $Root "dist\Michiamp-$Version-setup.exe"
if (Test-Path $Setup) { Remove-Item $Setup -Force }
$iscc = @(
    (Get-Command iscc.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
    "${env:ProgramFiles(x86)}\Inno Setup 7\ISCC.exe", "$env:ProgramFiles\Inno Setup 7\ISCC.exe",
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 7\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
$setupHash = $null
if ($iscc) {
    Write-Host "Building the installer..." -ForegroundColor Cyan
    & $iscc /Q "/DAppVersion=$Version" "/DStageDir=$Stage" "/O$(Join-Path $Root 'dist')" (Join-Path $Root 'installer\michiamp.iss')
    if ($LASTEXITCODE -ne 0) { throw "The installer build failed. Check the messages above." }
    $setupHash = Write-Hash $Setup
} else {
    Write-Host ""
    Write-Host "Inno Setup was not found, so only the portable zip was built." -ForegroundColor Yellow
    Write-Host "To also build Michiamp-$Version-setup.exe, install it once with:  winget install JRSoftware.InnoSetup"
}

# File that tells the installed versions about this one, signed with the key of the updates
$KeySource = Join-Path $Root 'src\UpdateKey.cs'
$Update = Join-Path $Root 'dist\Michiamp-update.txt'
if (Test-Path $Update) { Remove-Item $Update -Force }
if ($setupHash -and ((Get-Content $KeySource -Raw) -match 'Public = "[^"]')) {
    Write-Host ""
    if ($Sign -or (Read-Host "Sign the update now? Only needed to publish it (y/N)") -match '^(y|s)') {
        for ($i = 0; $i -lt 3 -and -not (Test-Path $Update); $i++) {
            & dotnet run (Join-Path $Root 'tools\update-keys.cs') -- sign $Setup $Version $KeySource
        }
        if (-not (Test-Path $Update)) { Write-Host "The update was not signed." -ForegroundColor Yellow }
    }
}

Write-Host ""
Write-Host "Release files ready in dist:" -ForegroundColor Green
if ($setupHash) { Write-Host "  Michiamp-$Version-setup.exe   SHA-256: $setupHash" }
Write-Host "  $Name.zip   SHA-256: $zipHash"
if (Test-Path $Update) { Write-Host "  Michiamp-update.txt" }
Start-Process explorer.exe "/select,`"$(if ($setupHash) { $Setup } else { $Zip })`""
