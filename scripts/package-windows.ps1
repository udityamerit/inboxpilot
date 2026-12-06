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
$packageName = "InboxPilot-0.2.1-windows-$nodeArch"
$packageDirectory = Join-Path $resolvedOutput $packageName
if (Test-Path -LiteralPath $packageDirectory) { throw "Package directory already exists: $packageDirectory. Use a new output directory to avoid overwriting an existing release." }
New-Item -ItemType Directory -Path $packageDirectory | Out-Null
foreach ($entry in @('src','public','docs','README.md','package.json','package-lock.json','node_modules','Start InboxPilot.cmd')) {
    Copy-Item -LiteralPath (Join-Path $projectRoot $entry) -Destination $packageDirectory -Recurse
}
$runtimeDirectory = Join-Path $packageDirectory 'runtime'
New-Item -ItemType Directory -Path $runtimeDirectory | Out-Null
Copy-Item -LiteralPath $nodeExecutable -Destination (Join-Path $runtimeDirectory 'node.exe')
Copy-Item -LiteralPath $NodeLicense -Destination (Join-Path $runtimeDirectory 'LICENSE.txt')
"Bundled Node.js $nodeVersion ($nodeArch). See runtime/LICENSE.txt for Node.js and bundled third-party notices. Ollama and model weights are not included. Install/download them from their official sources; their own licenses apply." | Set-Content -LiteralPath (Join-Path $packageDirectory 'THIRD-PARTY-NOTICES.txt') -Encoding utf8
$archive = Join-Path $resolvedOutput "$packageName.zip"
if (Test-Path -LiteralPath $archive) { throw "Archive already exists: $archive" }
Compress-Archive -LiteralPath $packageDirectory -DestinationPath $archive -CompressionLevel Optimal
$hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $packageName.zip" | Set-Content -LiteralPath (Join-Path $resolvedOutput "$packageName.sha256") -Encoding ascii
Get-Item -LiteralPath $archive | Select-Object FullName,Length
