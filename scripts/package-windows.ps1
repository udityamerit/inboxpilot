param(
    [Parameter(Mandatory=$true)][string]$NodeLicense,
    # Where the files are written. The default is output\app next to the project folder.
    [string]$OutputDirectory,
    # The Microsoft.Web.WebView2 NuGet package (.nupkg) for the desktop app's window. Downloaded from nuget.org when omitted.
    [string]$WebView2Package,
    # A folder with the voice engine downloads listed below. Downloaded there when missing.
    [string]$VoiceCache,
    # Leaves the files unsigned (for a local test build). Installed copies refuse unsigned files as updates.
    [switch]$SkipSigning
)
$ErrorActionPreference = 'Stop'
# Windows PowerShell 5.1 can leave $PSScriptRoot empty in a parameter's default, so the folders are worked out here.
$scriptDirectory = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $OutputDirectory) { $OutputDirectory = Join-Path $scriptDirectory '..\..\output\app' }
# The WebView2 SDK version the desktop app is built with, and the SHA-256 of its NuGet package.
$webView2Version = '1.0.4370.26'
$webView2Sha256 = '1C0DACAC84B70109B3FD42F90C53A0BA942ABC3A87590D7A4E0CCD86E4A06CF4'
# The voice engine: whisper.cpp's own Windows build, and the small model that tells speech from silence. The speech model
# itself is downloaded by the app when voice is set up.
$whisperBuild = 'b5907'
$whisperSha256 = 'ECCA07B277D943E9B9F4712856A144B857271A6B333104E511E1988E80DB582B'
# The engine's part for graphics chips (Intel, AMD and NVIDIA, through Vulkan). whisper.cpp publishes no Windows build of
# it, so it comes from the llama.cpp release whose engine source (ggml/src and ggml/include) is the same, file for file, as
# in the whisper.cpp build above. Both numbers change together.
$graphicsBuild = 'b12359'
$graphicsSha256 = 'E8D18C6E4210CCA87E7307C2EA78363AC8D158E4E1397358EC96AB70B53A0D5E'
$graphicsFile = 'ggml-vulkan.dll'
$silenceModel = 'ggml-silero-v6.2.0.bin'
$silenceRevision = '9ffd54a1e1ee413ddf265af9913beaf518d1639b'
$silenceSha256 = '2AA269B785EEB53A82983A20501DDF7C1D9C48E33AB63A41391AC6C9F7FB6987'
$projectRoot = (Resolve-Path (Join-Path $scriptDirectory '..')).Path
$nodeExecutable = (Get-Command node -ErrorAction Stop).Source
$nodeVersion = & $nodeExecutable -p 'process.version'
$nodeArch = & $nodeExecutable -p 'process.arch'
if ($nodeArch -ne 'x64' -and $nodeArch -ne 'arm64') { throw 'Only Windows x64 and arm64 runtimes can be packaged.' }
if (-not (Test-Path -LiteralPath $NodeLicense -PathType Leaf)) { throw 'Provide the LICENSE file for the exact Node.js runtime version being bundled.' }
# The desktop app, setup and uninstaller are compiled with the C# compiler that ships with Windows (.NET Framework 4.x),
# so no build tools need to be installed.
$csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { $csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path -LiteralPath $csc)) { throw 'The .NET Framework 4 C# compiler (csc.exe) was not found, so the app cannot be built.' }
$frameworkDirectory = Split-Path -Parent $csc
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$resolvedOutput = (Resolve-Path -LiteralPath $OutputDirectory).Path
$version = (Get-Content -Raw -LiteralPath (Join-Path $projectRoot "package.json") | ConvertFrom-Json).version
$packageName = "InboxPilot-$version-windows-$nodeArch"
$packageDirectory = Join-Path $resolvedOutput $packageName
if (Test-Path -LiteralPath $packageDirectory) { throw "Package directory already exists: $packageDirectory. Use a new output directory to avoid overwriting an existing release." }
$buildDirectory = Join-Path $resolvedOutput "$packageName-build"
if (Test-Path -LiteralPath $buildDirectory) { throw "Build directory already exists: $buildDirectory. Use a new output directory." }
New-Item -ItemType Directory -Path $buildDirectory | Out-Null

# WebView2 SDK: the pinned package, checked against its hash, with Microsoft-signed binaries only.
if (-not $WebView2Package) {
    $cacheDirectory = Join-Path (Split-Path -Parent $resolvedOutput) 'cache'
    New-Item -ItemType Directory -Path $cacheDirectory -Force | Out-Null
    $WebView2Package = Join-Path $cacheDirectory "microsoft.web.webview2.$webView2Version.nupkg"
    if (-not (Test-Path -LiteralPath $WebView2Package)) {
        Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$webView2Version/microsoft.web.webview2.$webView2Version.nupkg" -OutFile $WebView2Package
    }
}
$packageHash = (Get-FileHash -LiteralPath $WebView2Package -Algorithm SHA256).Hash
if ($packageHash -ne $webView2Sha256) { throw "The WebView2 package $WebView2Package is not version $webView2Version (SHA-256 $packageHash). Delete it and run again." }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$webView2Directory = Join-Path $buildDirectory 'webview2'
[IO.Compression.ZipFile]::ExtractToDirectory($WebView2Package, $webView2Directory)
$webView2Files = @{
    'Microsoft.Web.WebView2.Core.dll' = 'lib\net462\Microsoft.Web.WebView2.Core.dll'
    'Microsoft.Web.WebView2.WinForms.dll' = 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'
    'x64\WebView2Loader.dll' = 'runtimes\win-x64\native\WebView2Loader.dll'
    'arm64\WebView2Loader.dll' = 'runtimes\win-arm64\native\WebView2Loader.dll'
}
foreach ($source in $webView2Files.Values) {
    $signature = Get-AuthenticodeSignature -LiteralPath (Join-Path $webView2Directory $source)
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') { throw "$source in the WebView2 package is not signed by Microsoft." }
}

# Voice files, each checked against its hash. whisper.cpp publishes no Windows build for arm64; there, voice uses Groq.
$voiceFiles = @()
if ($nodeArch -eq 'x64') {
    if (-not $VoiceCache) { $VoiceCache = Join-Path (Split-Path -Parent $resolvedOutput) 'cache\voice' }
    New-Item -ItemType Directory -Path $VoiceCache -Force | Out-Null
    $whisperArchive = Join-Path $VoiceCache "whisper-$whisperBuild-x64.zip"
    $silenceFile = Join-Path $VoiceCache $silenceModel
    $graphicsArchive = Join-Path $VoiceCache "llama-$graphicsBuild-bin-win-vulkan-x64.zip"
    foreach ($item in @(
        @{ Path = $whisperArchive; Sha256 = $whisperSha256; Url = "https://github.com/ggml-org/whisper.cpp/releases/download/$whisperBuild/whisper-bin-x64.zip" },
        @{ Path = $graphicsArchive; Sha256 = $graphicsSha256; Url = "https://github.com/ggml-org/llama.cpp/releases/download/$graphicsBuild/llama-$graphicsBuild-bin-win-vulkan-x64.zip" },
        @{ Path = $silenceFile; Sha256 = $silenceSha256; Url = "https://huggingface.co/ggml-org/whisper-vad/resolve/$silenceRevision/$silenceModel" })) {
        if (-not (Test-Path -LiteralPath $item.Path)) { Invoke-WebRequest -UseBasicParsing -Uri $item.Url -OutFile $item.Path }
        $actual = (Get-FileHash -LiteralPath $item.Path -Algorithm SHA256).Hash
        if ($actual -ne $item.Sha256) { throw "$($item.Path) is not the expected file (SHA-256 $actual). Delete it and run again." }
    }
    $whisperDirectory = Join-Path $buildDirectory 'whisper'
    [IO.Compression.ZipFile]::ExtractToDirectory($whisperArchive, $whisperDirectory)
    # Only the engine itself: none of the archive's other programs is shipped.
    $voiceFiles = @(Get-ChildItem -LiteralPath (Join-Path $whisperDirectory 'Release') -File | Where-Object { $_.Name -eq 'whisper-server.exe' -or $_.Name -eq 'whisper.dll' -or $_.Name -match '^ggml(-base|-cpu-[a-z0-9]+)?\.dll$' } | ForEach-Object FullName)
    if ($voiceFiles.Count -lt 5) { throw 'The voice engine archive does not hold the expected files.' }
    $voiceFiles += $silenceFile
    # From this archive only the graphics part is taken.
    $graphicsPart = Join-Path $buildDirectory $graphicsFile
    $graphicsZip = [IO.Compression.ZipFile]::OpenRead($graphicsArchive)
    try {
        $entry = @($graphicsZip.Entries | Where-Object { $_.Name -eq $graphicsFile })
        if ($entry.Count -ne 1) { throw 'The graphics archive does not hold the expected file.' }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry[0], $graphicsPart)
    }
    finally { $graphicsZip.Dispose() }
    $voiceFiles += $graphicsPart
    # The Visual C++ runtime the engine needs, for PCs that do not have it: Microsoft's redistributable files from the
    # Visual Studio on the build computer.
    $runtimeNames = @('msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll','vcomp140.dll')
    $redist = Get-ChildItem -Path "$env:ProgramFiles\Microsoft Visual Studio\*\*\VC\Redist\MSVC\*\x64\Microsoft.VC*.CRT\msvcp140.dll", "${env:ProgramFiles(x86)}\Microsoft Visual Studio\*\*\VC\Redist\MSVC\*\x64\Microsoft.VC*.CRT\msvcp140.dll" -ErrorAction SilentlyContinue | Sort-Object { $_.VersionInfo.FileVersionRaw } | Select-Object -Last 1
    if ($redist) {
        $redistRoot = Split-Path -Parent $redist.DirectoryName
        foreach ($name in $runtimeNames) {
            $file = Get-ChildItem -Path (Join-Path $redistRoot "Microsoft.VC*\$name") | Where-Object { $_.DirectoryName -notmatch 'Debug' } | Select-Object -First 1
            if (-not $file) { throw "$name was not found next to $($redist.FullName)." }
            $signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
            if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { throw "$($file.FullName) is not signed by Microsoft." }
            $voiceFiles += $file.FullName
        }
    }
    elseif ($env:CI) { throw 'The Visual C++ runtime files were not found, so voice would not start on every PC.' }
    else { Write-Warning 'The Visual C++ runtime files were not found (Visual Studio is not installed). Voice in this build starts only on PCs that already have them.' }
}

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
$icon = Join-Path $installerSource 'InboxPilot.ico'
Copy-Item -LiteralPath $icon -Destination (Join-Path $packageDirectory 'InboxPilot.ico')
$runtimeDirectory = Join-Path $packageDirectory 'runtime'
New-Item -ItemType Directory -Path $runtimeDirectory | Out-Null
Copy-Item -LiteralPath $nodeExecutable -Destination (Join-Path $runtimeDirectory 'node.exe')
Copy-Item -LiteralPath $NodeLicense -Destination (Join-Path $runtimeDirectory 'LICENSE.txt')
$sdkDirectory = Join-Path $runtimeDirectory 'webview2'
foreach ($target in $webView2Files.Keys) {
    $destination = Join-Path $sdkDirectory $target
    New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $webView2Directory $webView2Files[$target]) -Destination $destination
}
Copy-Item -LiteralPath (Join-Path $webView2Directory 'LICENSE.txt') -Destination (Join-Path $sdkDirectory 'LICENSE.txt')
if ($voiceFiles.Count) {
    # Next to node.exe, where src\voice.mjs looks for it.
    $voiceDirectory = Join-Path $runtimeDirectory 'voice'
    New-Item -ItemType Directory -Path $voiceDirectory | Out-Null
    foreach ($file in $voiceFiles) { Copy-Item -LiteralPath $file -Destination $voiceDirectory }
    Copy-Item -LiteralPath (Join-Path $projectRoot 'scripts\voice\LICENSES.txt') -Destination $voiceDirectory
}
@(
    "Bundled Node.js $nodeVersion ($nodeArch). See runtime/LICENSE.txt for Node.js and bundled third-party notices."
    "Bundled Microsoft Edge WebView2 SDK $webView2Version files (runtime/webview2). See runtime/webview2/LICENSE.txt. The WebView2 Runtime itself is part of Windows 11 and most Windows 10 PCs, and is available from Microsoft."
    if ($voiceFiles.Count) { "Bundled whisper.cpp $whisperBuild and the Silero voice activity model (runtime/voice), both under the MIT License, with Microsoft Visual C++ runtime files. See runtime/voice/LICENSES.txt." }
    'Ollama and model weights are not included. Install/download them from their official sources; their own licenses apply.'
) | Set-Content -LiteralPath (Join-Path $packageDirectory 'THIRD-PARTY-NOTICES.txt') -Encoding utf8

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
$commonOptions = @('/nologo', '/target:winexe', '/optimize+', '/platform:anycpu', "/win32icon:$icon", "/resource:$icon,app.ico", "/lib:$frameworkDirectory",
    '/reference:System.dll', '/reference:System.Core.dll', '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll')

# The message window the desktop app and setup share.
$messageWindow = Join-Path $projectRoot 'scripts\desktop\MessageWindow.cs'
# The desktop app (InboxPilot.exe): InboxPilot in its own window. See scripts\desktop\InboxPilot.cs.
$desktopInfo = Join-Path $buildDirectory 'DesktopInfo.cs'
Write-AssemblyInfo $desktopInfo 'InboxPilot'
& $csc @commonOptions "/win32manifest:$(Join-Path $projectRoot 'scripts\desktop\app.manifest')" `
    "/reference:$(Join-Path $sdkDirectory 'Microsoft.Web.WebView2.Core.dll')" "/reference:$(Join-Path $sdkDirectory 'Microsoft.Web.WebView2.WinForms.dll')" `
    "/out:$(Join-Path $packageDirectory 'InboxPilot.exe')" (Join-Path $projectRoot 'scripts\desktop\InboxPilot.cs') (Join-Path $projectRoot 'scripts\desktop\NoticeWindow.cs') $messageWindow $desktopInfo
if ($LASTEXITCODE -ne 0) { throw 'The desktop app could not be compiled.' }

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

# Windows setup (.exe): a per-user installer that carries the ZIP above. See scripts\installer\Setup.cs.
$installerOptions = $commonOptions + @("/win32manifest:$(Join-Path $installerSource 'app.manifest')",
    '/reference:Microsoft.CSharp.dll', '/reference:System.Management.dll', '/reference:System.IO.Compression.dll', '/reference:System.IO.Compression.FileSystem.dll')
$source = Join-Path $installerSource 'Setup.cs'
$uninstallerInfo = Join-Path $buildDirectory 'UninstallerInfo.cs'
Write-AssemblyInfo $uninstallerInfo 'InboxPilot Uninstaller'
$uninstaller = Join-Path $buildDirectory 'Uninstall InboxPilot.exe'
& $csc @installerOptions "/out:$uninstaller" $source $messageWindow $uninstallerInfo
if ($LASTEXITCODE -ne 0) { throw 'The uninstaller could not be compiled.' }
$setupInfo = Join-Path $buildDirectory 'SetupInfo.cs'
Write-AssemblyInfo $setupInfo 'InboxPilot Setup'
$setup = Join-Path $resolvedOutput "$packageName-setup.exe"
if (Test-Path -LiteralPath $setup) { throw "Installer already exists: $setup" }
& $csc @installerOptions "/resource:$archive,payload.zip" "/resource:$uninstaller,uninstall.exe" "/out:$setup" $source $messageWindow $setupInfo
if ($LASTEXITCODE -ne 0) { throw 'The installer could not be compiled.' }
$setupHash = (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash.ToLowerInvariant()
"$setupHash  $packageName-setup.exe" | Set-Content -LiteralPath (Join-Path $resolvedOutput "$packageName-setup.exe.sha256") -Encoding ascii

# Release signatures (<file>.sig, Ed25519): the app installs an update only when the signature matches the release key built
# into it (src\security\release-key.mjs). The private key stays outside the repository; see scripts\sign-release.mjs.
if ($SkipSigning) { Write-Warning 'The release files were not signed (-SkipSigning). Installed copies of InboxPilot will not install them as updates.' }
else {
    & $nodeExecutable (Join-Path $projectRoot 'scripts\sign-release.mjs') $setup $archive
    if ($LASTEXITCODE -ne 0) { throw 'The release files could not be signed.' }
}
Get-Item -LiteralPath $setup, $archive | Select-Object FullName,Length
