# Takes the files built by the Release build workflow (.github/workflows/release.yml), checks them and signs them with
# the offline release key, ready to publish to udityamerit/inboxpilot-releases.
#
#   .\scripts\release-from-ci.ps1 -RunId <run id> [-OutputDirectory <new folder>]
#
# 1. Checks that the run is a successful Release build of this repository, and notes its commit.
# 2. Downloads the setup, the ZIP and their .sha256 files.
# 3. Checks each file's build provenance: it must have been built by this repository's release workflow, on
#    GitHub's own runners, from that commit.
# 4. Checks each file against its .sha256.
# 5. Signs the setup and the ZIP (<file>.sig) with scripts\sign-release.mjs. The key never leaves this computer.
param(
    [Parameter(Mandatory=$true)][string]$RunId,
    [string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
$repo = 'udityamerit/inboxpilot'
$scriptDirectory = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$projectRoot = (Resolve-Path (Join-Path $scriptDirectory '..')).Path
if ($RunId -notmatch '^\d+$') { throw 'The run id is the number in the run''s address.' }
if (-not $OutputDirectory) { $OutputDirectory = Join-Path $projectRoot "..\output\ci-$RunId" }
if (Test-Path -LiteralPath $OutputDirectory) { throw "$OutputDirectory already exists. Choose a new folder." }

$run = gh run view $RunId -R $repo --json workflowDatabaseId,conclusion,headSha | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw "Run $RunId was not found in $repo." }
$workflow = gh api "repos/$repo/actions/workflows/release.yml" --jq .id
if ("$($run.workflowDatabaseId)" -ne "$workflow" -or $run.conclusion -ne 'success') { throw "Run $RunId is not a successful Release build." }

gh run download $RunId -R $repo -n InboxPilot-windows-x64 -D $OutputDirectory
if ($LASTEXITCODE -ne 0) { throw 'The build files could not be downloaded.' }
$files = @(Get-ChildItem -LiteralPath $OutputDirectory -File | Where-Object { $_.Name -like '*-setup.exe' -or $_.Extension -eq '.zip' })
if ($files.Count -ne 2) { throw "Expected one setup and one ZIP, found: $($files.Name -join ', ')" }

foreach ($file in $files) {
    gh attestation verify $file.FullName -R $repo --signer-workflow "$repo/.github/workflows/release.yml" --source-digest $run.headSha --deny-self-hosted-runners | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "$($file.Name) has no valid attestation from the release workflow at commit $($run.headSha)." }
    $expected = ((Get-Content -LiteralPath "$($file.FullName).sha256" -Raw).Trim() -split '\s+')[0]
    $actual = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($expected -ne $actual) { throw "$($file.Name) does not match its .sha256." }
    "Checked $($file.Name): built by the release workflow from $($run.headSha)."
}

& node (Join-Path $projectRoot 'scripts\sign-release.mjs') @($files | ForEach-Object { $_.FullName })
if ($LASTEXITCODE -ne 0) { throw 'The files could not be signed.' }
"Ready to publish, in $((Resolve-Path -LiteralPath $OutputDirectory).Path):"
Get-ChildItem -LiteralPath $OutputDirectory -File | Select-Object Name, Length
