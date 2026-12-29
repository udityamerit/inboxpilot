param(
    # The package folder the build made (output\app\InboxPilot-<version>-windows-x64).
    [Parameter(Mandatory=$true)][string]$PackageDirectory,
    [string]$WorkDirectory = (Join-Path ([IO.Path]::GetTempPath()) 'inboxpilot-try-close'),
    # This opens and ends InboxPilot, so it runs only on a computer made for tests.
    [switch]$OnThisComputer
)
# Tries what happens when InboxPilot is closed while an update is on its way: the app asks first, "Keep it open" keeps it
# open, "Close anyway" closes it, and Windows shutting down is never held up. The app is the one just built; a small
# stand-in takes the place of its service and says that an update is downloading, being installed, or neither.
$ErrorActionPreference = 'Stop'
if (-not $env:CI -and -not $OnThisComputer) { throw 'This test opens and ends InboxPilot. Run it on GitHub, or add -OnThisComputer on a test computer.' }
$package = (Resolve-Path -LiteralPath $PackageDirectory).Path
$app = Join-Path $WorkDirectory 'InboxPilot'
New-Item -ItemType Directory -Path $WorkDirectory -Force | Out-Null
Copy-Item -LiteralPath $package -Destination $app -Recurse
[IO.File]::WriteAllText((Join-Path $app 'src\server.mjs'), @'
import { createServer } from 'node:http';
import { updateLine } from './updates.mjs';
const server = createServer((request, response) => { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><title>InboxPilot</title><p>Closing test'); });
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`session:${'a'.repeat(64)}\n`);
  console.log(`InboxPilot is running at http://127.0.0.1:${server.address().port}`);
  process.stdout.write(updateLine(process.env.TRY_CLOSE, process.env.TRY_CLOSE === 'none' ? '' : '99.1.0'));
  setTimeout(() => console.log(`Ready to be closed: ${process.env.TRY_CLOSE_RUN}`), 500);
});
for (const event of ['end', 'close']) process.stdin.on(event, () => process.exit(0));
process.stdin.resume();
'@)

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Desk
{
    delegate bool Each(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Each each, IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int process);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr window, int message, IntPtr wide, StringBuilder text, int flags, int wait, out IntPtr result);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr window, int message, IntPtr wide, IntPtr data, int flags, int wait, out IntPtr result);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, int message, IntPtr wide, IntPtr data);
    static string TextOf(IntPtr window) { IntPtr size; var text = new StringBuilder(1000); SendMessageTimeout(window, 0x000D, new IntPtr(1000), text, 2, 3000, out size); return text.ToString(); }
    static List<IntPtr> Children(IntPtr window) { var found = new List<IntPtr>(); EnumChildWindows(window, (child, data) => { found.Add(child); return true; }, IntPtr.Zero); return found; }
    // The visible InboxPilot windows of the program: its main window, and the question when it is open.
    public static IntPtr[] Windows(int process)
    {
        var found = new List<IntPtr>();
        EnumWindows((window, data) => { int owner; GetWindowThreadProcessId(window, out owner); if (owner == process && IsWindowVisible(window) && TextOf(window) == "InboxPilot") found.Add(window); return true; }, IntPtr.Zero);
        return found.ToArray();
    }
    public static IntPtr Child(IntPtr window, string text) { foreach (var child in Children(window)) if (TextOf(child) == text) return child; return IntPtr.Zero; }
    public static string Texts(IntPtr window) { var all = new List<string>(); foreach (var child in Children(window)) all.Add(TextOf(child)); return string.Join(" | ", all.ToArray()); }
    public static void Close(IntPtr window) { PostMessage(window, 0x0112, new IntPtr(0xF060), IntPtr.Zero); }
    public static void Click(IntPtr button) { PostMessage(button, 0x00F5, IntPtr.Zero, IntPtr.Zero); }
    // Windows asks every window whether it may shut down, then tells it that it does.
    public static bool MayShutDown(IntPtr window) { IntPtr answer; return SendMessageTimeout(window, 0x0011, IntPtr.Zero, IntPtr.Zero, 2, 5000, out answer) != IntPtr.Zero && answer != IntPtr.Zero; }
    public static void ShutDown(IntPtr window) { PostMessage(window, 0x0016, new IntPtr(1), IntPtr.Zero); }
}
'@

$log = Join-Path $env:LOCALAPPDATA 'InboxPilot\logs\service.log'
$downloading = 'The update is still downloading'; $installing = 'The update is being installed'
function Get-Log { if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Tail 30 | Out-String } else { 'no log' } }
function Wait-For([string]$What, [scriptblock]$Test, [int]$Seconds = 30) {
    for ($try = 0; $try -lt $Seconds * 5; $try++) { $found = & $Test; if ($found) { return $found }; Start-Sleep -Milliseconds 200 }
    throw "${What}: this did not happen. Service log:`n$(Get-Log)"
}
function Open-App([string]$Update) {
    $env:TRY_CLOSE = $Update; $env:TRY_CLOSE_RUN = [guid]::NewGuid().ToString('N')
    $script:run = Start-Process -FilePath (Join-Path $app 'InboxPilot.exe') -PassThru; $null = $run.Handle
    Wait-For 'InboxPilot opens' { (Get-Log) -match $env:TRY_CLOSE_RUN } 90 | Out-Null
    $script:main = Wait-For 'its window opens' { [Desk]::Windows($run.Id) | Select-Object -First 1 }
}
function Find-Question([string]$Heading) { foreach ($window in [Desk]::Windows($run.Id)) { if ([Desk]::Child($window, $Heading) -ne [IntPtr]::Zero) { return $window } } }
function Wait-Question([string]$Heading) { Wait-For "the question '$Heading'" { Find-Question $Heading } }
function Select-Answer($Question, [string]$Label) {
    $button = [Desk]::Child($Question, $Label)
    if ($button -eq [IntPtr]::Zero) { throw "The question has no '$Label': $([Desk]::Texts($Question))" }
    [Desk]::Click($button)
}
function Assert-Open([string]$Heading) {
    Wait-For 'the question closes' { -not (Find-Question $Heading) } | Out-Null
    Start-Sleep -Seconds 2
    if ($run.HasExited -or [Desk]::Windows($run.Id) -notcontains $main) { throw "InboxPilot closed although it was to stay open. Service log:`n$(Get-Log)" }
}
function Assert-Closed([string]$What) {
    if (-not $run.WaitForExit(20000)) { $run.Kill(); throw "${What}: InboxPilot is still open. Service log:`n$(Get-Log)" }
    Wait-For "${What}: its service ends" { -not (Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$app*" }) } | Out-Null
    "OK  $What"
}

Open-App 'none'
[Desk]::Close($main)
Assert-Closed 'Without an update, InboxPilot closes at once.'

Open-App 'downloading'
[Desk]::Close($main); $question = Wait-Question $downloading
$words = [Desk]::Texts($question); "    $words"
if ($words -notmatch 'Version 99\.1\.0 is not installed yet\.') { throw "The question does not name the version: $words" }
Select-Answer $question 'Keep it open'; Assert-Open $downloading
'OK  Keep it open: InboxPilot stays open.'
[Desk]::Close($main); $question = Wait-Question $downloading
[Desk]::Close($question); Assert-Open $downloading
'OK  Closing the question keeps InboxPilot open.'
[Desk]::Close($main); $question = Wait-Question $downloading
Select-Answer $question 'Close anyway'
Assert-Closed 'Close anyway: InboxPilot closes.'

Open-App 'downloading'
if (-not [Desk]::MayShutDown($main)) { throw 'InboxPilot held up Windows shutting down.' }
if (Find-Question $downloading) { throw 'InboxPilot asked a question while Windows shuts down.' }
[Desk]::ShutDown($main)
Assert-Closed 'Windows shuts down during a download: InboxPilot closes without a question.'

Open-App 'downloading'
[Desk]::Close($main); $question = Wait-Question $downloading
foreach ($window in @($question, $main)) { if (-not [Desk]::MayShutDown($window)) { throw 'The open question held up Windows shutting down.' } }
[Desk]::ShutDown($main)
Assert-Closed 'Windows shuts down while the question is open: InboxPilot closes.'

Open-App 'installing'
[Desk]::Close($main); $question = Wait-Question $installing
"    $([Desk]::Texts($question))"
Select-Answer $question 'Keep it open'; Assert-Open $installing
[Desk]::Close($main); $question = Wait-Question $installing
# Setup ends InboxPilot in this way before it replaces it.
$run.Kill()
Assert-Closed 'Setup closes InboxPilot although the question is open.'
'InboxPilot closes as it should.'
