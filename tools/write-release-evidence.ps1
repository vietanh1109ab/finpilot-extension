param(
  [string]$RootPath = "",
  [Parameter(Mandatory = $true)]
  [string]$PackagePath,
  [Parameter(Mandatory = $true)]
  [string]$OutputPath,
  [switch]$WithAi,
  [ValidateSet("", "passed", "partial_market_closed")]
  [string]$WsLiveStatus = "",
  [string]$Summary = "Local-first gates and Brave live E2E passed; AI canary and realtime feed status are recorded from machine-readable evidence."
)

$ErrorActionPreference = "Stop"
if ([string]::IsNullOrWhiteSpace($RootPath)) {
  $RootPath = Split-Path -Parent $PSScriptRoot
}
$resolvedRoot = [IO.Path]::GetFullPath($RootPath).TrimEnd('\')
$resolvedPackage = [IO.Path]::GetFullPath($PackagePath)
$resolvedOutput = [IO.Path]::GetFullPath($OutputPath)
$resolvedReleaseRoot = [IO.Path]::GetFullPath((Join-Path $resolvedRoot "release")).TrimEnd('\')
$releasePrefix = $resolvedReleaseRoot + [IO.Path]::DirectorySeparatorChar
if (-not (Test-Path -LiteralPath $resolvedPackage -PathType Leaf)) {
  throw "PackagePath does not exist: $resolvedPackage"
}
if ([string]::Equals($resolvedPackage, $resolvedOutput, [StringComparison]::OrdinalIgnoreCase)) {
  throw "OutputPath must not overwrite PackagePath"
}
if (-not $resolvedOutput.StartsWith($releasePrefix, [StringComparison]::OrdinalIgnoreCase)) {
  throw "OutputPath must stay inside the release directory: $resolvedReleaseRoot"
}
if ($Summary.Length -lt 1 -or $Summary.Length -gt 280) {
  throw "Summary must contain 1-280 characters"
}

$manifest = Get-Content -LiteralPath (Join-Path $resolvedRoot "manifest.json") -Raw | ConvertFrom-Json
$version = [string]$manifest.version
if ($version -notmatch '^\d+\.\d+\.\d+$') {
  throw "Manifest version is invalid: $version"
}
$sourceCommit = (& git -C $resolvedRoot rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $sourceCommit -notmatch '^[0-9a-f]{40}$') {
  throw "Could not resolve a full source commit"
}
$workingTree = (& git -C $resolvedRoot status --porcelain)
if ($LASTEXITCODE -ne 0) {
  throw "Could not inspect the Git working tree"
}
if ($workingTree) {
  throw "Release evidence requires a clean working tree"
}

$packageValidator = Join-Path $resolvedRoot "tools\validate-closed-beta-package.ps1"
if (-not (Test-Path -LiteralPath $packageValidator -PathType Leaf)) {
  throw "Closed beta package validator is missing: $packageValidator"
}
& $packageValidator `
  -RootPath $resolvedRoot `
  -PackagePath $resolvedPackage `
  -ExpectedSourceCommit $sourceCommit `
  -ExpectedWorkingTree "clean"
if ($LASTEXITCODE -ne 0) {
  throw "Closed beta package validation failed; evidence was not written"
}
$initialPackageSha256 = (Get-FileHash -LiteralPath $resolvedPackage -Algorithm SHA256).Hash.ToLowerInvariant()

$utilsPath = Join-Path $resolvedRoot "tools\live-e2e-utils.ps1"
if (-not (Test-Path -LiteralPath $utilsPath -PathType Leaf)) {
  throw "Live E2E utilities are missing: $utilsPath"
}
. $utilsPath
$packageName = "FinPilot-Closed-Beta-$version"
$extractionRoot = "C:\Temp\FinPilotEvidence-$PID-$([Guid]::NewGuid().ToString('N'))"
$extractedExtension = Join-Path $extractionRoot $packageName
$releaseOutput = @()
try {
  New-Item -ItemType Directory -Path $extractionRoot -Force | Out-Null
  Expand-Archive -LiteralPath $resolvedPackage -DestinationPath $extractionRoot
  if (-not (Test-Path -LiteralPath $extractedExtension -PathType Container)) {
    throw "Validated package did not extract to the expected extension directory"
  }
  $releaseOutput = @(& (Join-Path $resolvedRoot "tools\check-release.ps1") `
    -ExtensionPath $resolvedRoot `
    -LiveExtensionPath $extractedExtension `
    -ExpectedVersion $version `
    -IncludeLive `
    -WithAi:$WithAi)
  if ($LASTEXITCODE -ne 0) {
    throw "Release checks failed; evidence was not written"
  }
  $releaseOutput | ForEach-Object { Write-Output $_ }

  $finalSourceCommit = (& git -C $resolvedRoot rev-parse HEAD).Trim()
  if ($LASTEXITCODE -ne 0 -or -not [string]::Equals($finalSourceCommit, $sourceCommit, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Source commit changed during release verification"
  }
  $finalWorkingTree = ((& git -C $resolvedRoot status --porcelain --untracked-files=all) -join "`n")
  if ($LASTEXITCODE -ne 0 -or -not [string]::IsNullOrWhiteSpace($finalWorkingTree)) {
    throw "Working tree changed during release verification"
  }
  $finalPackageSha256 = (Get-FileHash -LiteralPath $resolvedPackage -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($finalPackageSha256 -ne $initialPackageSha256) {
    throw "Package bytes changed during release verification"
  }
  & $packageValidator `
    -RootPath $resolvedRoot `
    -PackagePath $resolvedPackage `
    -ExpectedSourceCommit $sourceCommit `
    -ExpectedWorkingTree "clean"
  if ($LASTEXITCODE -ne 0) {
    throw "Final closed beta package validation failed; evidence was not written"
  }
} finally {
  Remove-FinPilotTemporaryDirectory $extractionRoot
}

$wsVerdictLine = @($releaseOutput | Where-Object { $_ -is [string] -and $_ -like "FINPILOT_WS_LIVE_VERDICT=*" } | Select-Object -Last 1)
if ($wsVerdictLine.Count -ne 1) {
  throw "Live E2E did not provide a machine-readable WS verdict"
}
$wsVerdictJson = $wsVerdictLine[0].Substring("FINPILOT_WS_LIVE_VERDICT=".Length)
try {
  $wsVerdict = $wsVerdictJson | ConvertFrom-Json
} catch {
  throw "Live E2E WS verdict is not valid JSON: $($_.Exception.Message)"
}
if ($wsVerdict.schema_version -ne "finpilot-ws-live-verdict-v1") {
  throw "Live E2E WS verdict schema is invalid"
}
if ($wsVerdict.status -notin @("passed", "partial_market_closed")) {
  throw "Live E2E WS verdict is not releasable: $($wsVerdict.status)"
}
if ($WsLiveStatus -and $WsLiveStatus -ne $wsVerdict.status) {
  throw "WsLiveStatus does not match the machine-readable live verdict"
}

$aiVerdictLine = @($releaseOutput | Where-Object { $_ -is [string] -and $_ -like "FINPILOT_AI_LIVE_VERDICT=*" } | Select-Object -Last 1)
if ($aiVerdictLine.Count -ne 1) {
  throw "Live E2E did not provide a machine-readable AI verdict"
}
$aiVerdictJson = $aiVerdictLine[0].Substring("FINPILOT_AI_LIVE_VERDICT=".Length)
try {
  $aiVerdict = $aiVerdictJson | ConvertFrom-Json
} catch {
  throw "Live E2E AI verdict is not valid JSON: $($_.Exception.Message)"
}
if ($aiVerdict.schema_version -ne "finpilot-ai-live-verdict-v1") {
  throw "Live E2E AI verdict schema is invalid"
}
if ($aiVerdict.status -notin @("passed", "skipped_no_secret")) {
  throw "Live E2E AI verdict is not releasable: $($aiVerdict.status)"
}
if ($WithAi) {
  if ($aiVerdict.status -ne "passed" -or -not $aiVerdict.evidence.requested -or -not $aiVerdict.evidence.connected -or -not $aiVerdict.evidence.chat_ok) {
    throw "AI canary was requested but its machine-readable evidence is incomplete"
  }
} elseif ($aiVerdict.status -ne "skipped_no_secret" -or $aiVerdict.evidence.requested) {
  throw "AI canary skip verdict is inconsistent with the release request"
}

$packageSha256 = $initialPackageSha256
$evidence = [ordered]@{
  schema_version = "finpilot-release-evidence-v1"
  version = $version
  source_commit = $sourceCommit
  package_sha256 = $packageSha256
  overall_status = "ready_closed_beta"
  verified_at_utc = [DateTime]::UtcNow.ToString('o')
  summary = $Summary
  gates = [ordered]@{
    syntax = @{ status = "passed" }
    regression = @{ status = "passed" }
    release_check = @{ status = "passed" }
    secret_scan = @{ status = "passed" }
    diff_hygiene = @{ status = "passed" }
    live_e2e = @{ status = "passed" }
    ai_canary = @{ status = $aiVerdict.status; reason = $aiVerdict.reason; evidence = $aiVerdict.evidence }
    ws_live = @{ status = $wsVerdict.status; reason = $wsVerdict.reason; evidence = $wsVerdict.evidence }
  }
}

$outputDirectory = Split-Path -Parent $resolvedOutput
if ($outputDirectory) {
  New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null
}
$json = $evidence | ConvertTo-Json -Depth 5
$temporaryOutput = "$resolvedOutput.$PID.$([Guid]::NewGuid().ToString('N')).tmp"
try {
  [IO.File]::WriteAllText($temporaryOutput, $json, [Text.UTF8Encoding]::new($false))
  Move-Item -LiteralPath $temporaryOutput -Destination $resolvedOutput -Force
} finally {
  if (Test-Path -LiteralPath $temporaryOutput) {
    Remove-Item -LiteralPath $temporaryOutput -Force -ErrorAction SilentlyContinue
  }
}
Write-Output "Release evidence written: $resolvedOutput"
Write-Output "Source commit: $sourceCommit"
Write-Output "Package SHA-256: $packageSha256"
