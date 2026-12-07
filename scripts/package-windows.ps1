param(
    [Parameter(Mandatory=$true)][string]$NodeLicense,
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '..\..\output\app')
)
$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$nodeExecutable = (Get-Command node -ErrorAction Stop).Source
$nodeVersion = & $nodeExecutable -p 'process.version'
$nodeArch = & $nodeExecutable -p 'process.arch'
if ($nodeArch -ne 'x64' -and $nodeArch -ne 'arm64') { throw 'Only Windows x64 and arm64 runtimes can be packaged.' }
if (-not (Test-Path -LiteralPath $NodeLicense -PathType Leaf)) { throw 'Provide the LICENSE file for the exact Node.js runtime version being bundled.' }
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$resolvedOutput = (Resolve-Path -LiteralPath $OutputDirectory).Path
$version = (Get-Content -Raw -LiteralPath (Join-Path $projectRoot "package.json") | ConvertFrom-Json).version
$packageName = "InboxPilot-$version-windows-$nodeArch"
$packageDirectory = Join-Path $resolvedOutput $packageName
if (Test-Path -LiteralPath $packageDirectory) { throw "Package directory already exists: $packageDirectory. Use a new output directory to avoid overwriting an existing release." }
New-Item -ItemType Directory -Path $packageDirectory | Out-Null
foreach ($entry in @('src','public','README.md','package.json','package-lock.json','node_modules','Start InboxPilot.cmd')) {
    Copy-Item -LiteralPath (Join-Path $projectRoot $entry) -Destination $packageDirectory -Recurse
}
# Ship the brand and design notes the README links to; internal roadmap documents stay out of the release.
$docsDirectory = Join-Path $packageDirectory 'docs'
New-Item -ItemType Directory -Path $docsDirectory | Out-Null
foreach ($doc in @('brand.md','design.md')) { Copy-Item -LiteralPath (Join-Path $projectRoot "docs\$doc") -Destination $docsDirectory }
# The app icon, used by the installer's Start menu and desktop shortcuts.
$installerSource = Join-Path $projectRoot 'scripts\installer'
Copy-Item -LiteralPath (Join-Path $installerSource 'InboxPilot.ico') -Destination (Join-Path $packageDirectory 'InboxPilot.ico')
$runtimeDirectory = Join-Path $packageDirectory 'runtime'
New-Item -ItemType Directory -Path $runtimeDirectory | Out-Null
Copy-Item -LiteralPath $nodeExecutable -Destination (Join-Path $runtimeDirectory 'node.exe')
Copy-Item -LiteralPath $NodeLicense -Destination (Join-Path $runtimeDirectory 'LICENSE.txt')
"Bundled Node.js $nodeVersion ($nodeArch). See runtime/LICENSE.txt for Node.js and bundled third-party notices. Ollama and model weights are not included. Install/download them from their official sources; their own licenses apply." | Set-Content -LiteralPath (Join-Path $packageDirectory 'THIRD-PARTY-NOTICES.txt') -Encoding utf8
$archive = Join-Path $resolvedOutput "$packageName.zip"
if (Test-Path -LiteralPath $archive) { throw "Archive already exists: $archive" }
# Windows' bundled tar writes standard ZIP paths (forward slashes); Compress-Archive in Windows PowerShell 5.1 writes backslashes that some extractors mishandle.
$tar = Join-Path $env:SystemRoot 'System32\tar.exe'
if (Test-Path -LiteralPath $tar) {
    & $tar -a -c -f $archive -C $resolvedOutput $packageName
    if ($LASTEXITCODE -ne 0) { throw "tar could not create $archive" }
} else {
    Compress-Archive -LiteralPath $packageDirectory -DestinationPath $archive -CompressionLevel Optimal
}
$hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $packageName.zip" | Set-Content -LiteralPath (Join-Path $resolvedOutput "$packageName.zip.sha256") -Encoding ascii

# Windows setup (.exe): a per-user installer that carries the ZIP above. It is compiled with the C# compiler that
# ships with Windows (.NET Framework 4.x), so no build tools need to be installed. See scripts\installer\Setup.cs.
$csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { $csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path -LiteralPath $csc)) { throw 'The .NET Framework 4 C# compiler (csc.exe) was not found, so the installer cannot be built.' }
$frameworkDirectory = Split-Path -Parent $csc
$buildDirectory = Join-Path $resolvedOutput "$packageName-installer-build"
New-Item -ItemType Directory -Path $buildDirectory | Out-Null
$icon = Join-Path $installerSource 'InboxPilot.ico'
$manifest = Join-Path $installerSource 'app.manifest'
$source = Join-Path $installerSource 'Setup.cs'
$fileVersion = (($version -split '[.+-]')[0..2] | ForEach-Object { [int]$_ }) -join '.'
function Write-AssemblyInfo([string]$Path, [string]$Title) {
    @(
        'using System.Reflection;'
        "[assembly: AssemblyTitle(`"$Title`")]"
        '[assembly: AssemblyProduct("InboxPilot")]'
        "[assembly: AssemblyVersion(`"$fileVersion.0`")]"
        "[assembly: AssemblyFileVersion(`"$fileVersion.0`")]"
        "[assembly: AssemblyInformationalVersion(`"$version`")]"
    ) | Set-Content -LiteralPath $Path -Encoding utf8
}
$compilerOptions = @(
    '/nologo', '/target:winexe', '/optimize+', '/platform:anycpu', "/win32icon:$icon", "/win32manifest:$manifest", "/resource:$icon,app.ico",
    "/lib:$frameworkDirectory", '/reference:System.dll', '/reference:System.Core.dll', '/reference:Microsoft.CSharp.dll', '/reference:System.Drawing.dll',
    '/reference:System.Windows.Forms.dll', '/reference:System.Management.dll', '/reference:System.IO.Compression.dll', '/reference:System.IO.Compression.FileSystem.dll'
)
$uninstallerInfo = Join-Path $buildDirectory 'UninstallerInfo.cs'
Write-AssemblyInfo $uninstallerInfo 'InboxPilot Uninstaller'
$uninstaller = Join-Path $buildDirectory 'Uninstall InboxPilot.exe'
& $csc @compilerOptions "/out:$uninstaller" $source $uninstallerInfo
if ($LASTEXITCODE -ne 0) { throw 'The uninstaller could not be compiled.' }
$setupInfo = Join-Path $buildDirectory 'SetupInfo.cs'
Write-AssemblyInfo $setupInfo 'InboxPilot Setup'
$setup = Join-Path $resolvedOutput "$packageName-setup.exe"
if (Test-Path -LiteralPath $setup) { throw "Installer already exists: $setup" }
& $csc @compilerOptions "/resource:$archive,payload.zip" "/resource:$uninstaller,uninstall.exe" "/out:$setup" $source $setupInfo
if ($LASTEXITCODE -ne 0) { throw 'The installer could not be compiled.' }
$setupHash = (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash.ToLowerInvariant()
"$setupHash  $packageName-setup.exe" | Set-Content -LiteralPath (Join-Path $resolvedOutput "$packageName-setup.exe.sha256") -Encoding ascii
Get-Item -LiteralPath $setup, $archive | Select-Object FullName,Length
