param(
    # The package folder the build made (output\app\InboxPilot-<version>-windows-x64).
    [Parameter(Mandatory=$true)][string]$PackageDirectory,
    [string]$WorkDirectory = (Join-Path ([IO.Path]::GetTempPath()) 'inboxpilot-try-update'),
    # Only these updates, by version. Without it, all of them run one after another. The workflow runs them side by side.
    [string[]]$Only = @(),
    # Setup closes every open copy of InboxPilot and works on the real install and data folders, so this runs only on a
    # computer made for tests.
    [switch]$OnThisComputer
)
# Tries what happens on a user's PC: the published InboxPilot is installed and gets data, then updates that do not work
# (the service, the window, a missing file, data stored in another way) and at last the version just built. After each
# broken one the published version must be back by itself, open, with the same data.
$ErrorActionPreference = 'Stop'
if (-not $env:CI -and -not $OnThisComputer) { throw 'This test replaces the InboxPilot on this computer. Run it on GitHub, or add -OnThisComputer on a test computer.' }
$here = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$root = (Resolve-Path (Join-Path $here '..\..')).Path
$package = (Resolve-Path -LiteralPath $PackageDirectory).Path
$installed = Join-Path $env:LOCALAPPDATA 'Programs\InboxPilot'
$updates = Join-Path $env:LOCALAPPDATA 'InboxPilot\updates'
$framework = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319'
New-Item -ItemType Directory -Path $WorkDirectory -Force | Out-Null
$log = Join-Path ([IO.Path]::GetTempPath()) 'InboxPilot-setup.log'

function New-Setup([string]$Version, [scriptblock]$Change) {
    $name = "InboxPilot-$Version-windows-x64"; $place = Join-Path $WorkDirectory $Version; $folder = Join-Path $place $name
    New-Item -ItemType Directory -Path $place | Out-Null
    Copy-Item -LiteralPath $package -Destination $folder -Recurse
    # The voice engine is large and has no part in this test.
    Remove-Item -LiteralPath (Join-Path $folder 'runtime\voice') -Recurse -Force -ErrorAction SilentlyContinue
    $json = Join-Path $folder 'package.json'
    $text = [IO.File]::ReadAllText($json) -replace '"version":\s*"[^"]+"', "`"version`": `"$Version`""
    [IO.File]::WriteAllText($json, $text)
    if ($Change) { & $Change $folder }
    $zip = Join-Path $place 'payload.zip'
    & (Join-Path $env:SystemRoot 'System32\tar.exe') -a -c -f $zip -C $place $name
    $info = Join-Path $place 'Info.cs'
    [IO.File]::WriteAllText($info, "using System.Reflection; [assembly: AssemblyInformationalVersion(`"$Version`")]")
    $icon = Join-Path $here 'InboxPilot.ico'
    $options = @('/nologo', '/target:winexe', '/platform:anycpu', "/lib:$framework", "/win32icon:$icon", "/resource:$icon,app.ico", "/win32manifest:$(Join-Path $here 'app.manifest')") +
        (@('System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'Microsoft.CSharp', 'System.Management', 'System.IO.Compression', 'System.IO.Compression.FileSystem') | ForEach-Object { "/reference:$_.dll" })
    $sources = @((Join-Path $here 'Setup.cs'), (Join-Path $root 'scripts\desktop\MessageWindow.cs'), $info)
    $uninstaller = Join-Path $place 'uninstall.exe'; $setup = Join-Path $place 'setup.exe'
    & (Join-Path $framework 'csc.exe') @options "/out:$uninstaller" @sources; if ($LASTEXITCODE -ne 0) { throw 'The uninstaller did not compile.' }
    & (Join-Path $framework 'csc.exe') @options "/resource:$zip,payload.zip" "/resource:$uninstaller,uninstall.exe" "/out:$setup" @sources; if ($LASTEXITCODE -ne 0) { throw 'The setup did not compile.' }
    Remove-Item -LiteralPath $folder, $zip -Recurse -Force
    $setup
}
# Waits for setup alone. Start-Process -Wait would also wait for the InboxPilot that setup opens, which stays open.
function Invoke-Setup([string]$Setup, [string[]]$Options) {
    $run = Start-Process -FilePath $Setup -ArgumentList $Options -PassThru
    $null = $run.Handle
    if (-not $run.WaitForExit(420000)) { $run.Kill(); throw "Setup did not end. Setup log:`n$(Get-Content -LiteralPath $log -Tail 60 | Out-String)" }
    $run.ExitCode
}
function Get-Installed { ([IO.File]::ReadAllText((Join-Path $installed 'package.json')) | ConvertFrom-Json).version }
function Wait-App([string]$Version) {
    for ($try = 0; $try -lt 90; $try++) {
        try { $answer = Invoke-RestMethod -Uri 'http://127.0.0.1:3210/api/session' -TimeoutSec 3; if ($answer.version -eq $Version) { return } } catch { }
        Start-Sleep -Seconds 1
    }
    throw "InboxPilot $Version does not answer. Setup log:`n$(Get-Content -LiteralPath $log -Tail 40 | Out-String)"
}
function Stop-App {
    Get-Process InboxPilot -ErrorAction SilentlyContinue | Stop-Process -Force
    for ($try = 0; $try -lt 40; $try++) { if (-not (Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$installed*" })) { return }; Start-Sleep -Milliseconds 500 }
    Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$installed*" } | Stop-Process -Force
}
function Get-Data([string]$What = 'count') {
    $line = & (Join-Path $installed 'runtime\node.exe') (Join-Path $here 'try-update-data.mjs') $installed $What
    if ($LASTEXITCODE -ne 0) { throw 'The data could not be read.' }
    @($line)[-1]
}
function Assert-Same($Actual, $Expected, [string]$What) { if ("$Actual" -ne "$Expected") { throw "${What}: expected '$Expected', found '$Actual'. Setup log:`n$(Get-Content -LiteralPath $log -Tail 60 | Out-String)" } }

function Invoke-Update([string]$Name, [string]$Setup, [int]$ExpectedExit, [string]$ExpectedVersion) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $code = Invoke-Setup $Setup @('/S', '/UPDATE', '/LAUNCH')
    $seconds = [int]$clock.Elapsed.TotalSeconds
    Assert-Same $code $ExpectedExit "$Name, exit code"
    Assert-Same (Get-Installed) $ExpectedVersion "$Name, installed version"
    Wait-App $ExpectedVersion
    Assert-Same (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\InboxPilot').DisplayVersion $ExpectedVersion "$Name, version in Windows"
    $left = @(Get-ChildItem -LiteralPath (Split-Path -Parent $installed) -Directory | Where-Object { $_.Name -ne 'InboxPilot' -and $_.Name -like 'InboxPilot*' })
    Assert-Same $left.Count 0 "$Name, folders left behind"
    Stop-App
    Assert-Same (Get-Data) $script:data "$Name, data"
    "OK  $Name ($seconds s): version $ExpectedVersion is open with the same data."
    Start-Process -FilePath (Join-Path $installed 'InboxPilot.exe'); Wait-App $ExpectedVersion
}

$builds = [ordered]@{
    'the service does not start' = @{ Version = '99.0.1'; Change = { param($folder) $file = Join-Path $folder 'src\server.mjs'; [IO.File]::WriteAllText($file, "throw new Error('broken on purpose');`n" + [IO.File]::ReadAllText($file)) } }
    'a page file cannot be read' = @{ Version = '99.0.2'; Change = { param($folder) Add-Content -LiteralPath (Join-Path $folder 'public\voice-ui.js') -Value 'const = broken;' } }
    'the page stops at its start' = @{ Version = '99.0.3'; Change = { param($folder) $file = Join-Path $folder 'public\automation-ui.js'; [IO.File]::WriteAllText($file, "throw new Error('broken on purpose');`n" + [IO.File]::ReadAllText($file)) } }
    'the data is stored in another way, and the page is broken' = @{ Version = '99.0.4'; Change = { param($folder)
        $file = Join-Path $folder 'src\db\database.mjs'; $text = [IO.File]::ReadAllText($file)
        $new = $text -replace '(?m)^(\s*CREATE INDEX jobs_due ON jobs \(state, run_at\);`,)', "`$1`n  'CREATE TABLE only_newer (id TEXT PRIMARY KEY)',"
        if ($new -eq $text) { throw 'The data change was not made.' }
        [IO.File]::WriteAllText($file, $new); Add-Content -LiteralPath (Join-Path $folder 'public\ats-ui.js') -Value "`nthrow new Error('broken on purpose');" } }
}
$newest = '99.1.0'
$unknown = @($Only | Where-Object { $_ -ne $newest -and $_ -notin @($builds.Values | ForEach-Object { $_.Version }) })
if ($unknown.Count) { throw "There is no update $($unknown -join ', ')." }
$chosen = @($builds.Keys | Where-Object { -not $Only.Count -or $builds[$_].Version -in $Only }); $withNewest = -not $Only.Count -or $newest -in $Only
"Making $($chosen.Count + [int]$withNewest) setups..."
foreach ($name in $chosen) { $builds[$name].Setup = New-Setup $builds[$name].Version $builds[$name].Change }
if ($withNewest) { $good = New-Setup $newest $null }

$old = Join-Path $WorkDirectory 'published'; New-Item -ItemType Directory -Path $old | Out-Null
gh release download -R udityamerit/inboxpilot-releases -p '*-x64-setup.exe' -D $old; if ($LASTEXITCODE -ne 0) { throw 'The published setup could not be downloaded.' }
$published = (Get-ChildItem -LiteralPath $old -Filter '*.exe').FullName
Assert-Same (Invoke-Setup $published @('/S')) 0 'installing the published version'
$before = Get-Installed; "Published version: $before"
$script:data = Get-Data 'seed'; "Data: $script:data"
Start-Process -FilePath (Join-Path $installed 'InboxPilot.exe'); Wait-App $before
foreach ($name in $chosen) {
    Invoke-Update $name $builds[$name].Setup 1 $before
    $note = [IO.File]::ReadAllText((Join-Path $updates 'returned.json')) | ConvertFrom-Json
    Assert-Same $note.version $builds[$name].Version "$name, note for the version before"
}
if ($withNewest) { Invoke-Update 'the version just built' $good 0 $newest }
Stop-App
'All updates did what they should.'
