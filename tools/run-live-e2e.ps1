param(
  [string]$ExtensionPath = (Split-Path -Parent $PSScriptRoot),
  [string]$LoadedExtensionPath = "",
  [string]$ProfilePath = "",
  [int]$DebugPort = 9225,
  [string[]]$Tests = @(
    "tests/ui-smoke.js",
    "tests/experience-mode-live.js",
    "tests/options-live.js",
    "tests/workspace-live.js",
    "tests/analysis-loop-live.js",
    "tests/battle-widget-live.js",
    "tests/signal-heatmap-live.js",
    "tests/live-market-symbol-live.js",
    "tests/setup-plan-live.js",
    "tests/ai-canary-live.js",
    "tests/replay-arena-live.js",
    "tests/ws-feed-live.js",
    "tests/intent-live.js"
  ),
  [switch]$WithAi,
  [switch]$RemoveProvidedProfile
)

$ErrorActionPreference = "Stop"
$resolvedRoot = [IO.Path]::GetFullPath($ExtensionPath).TrimEnd('\')
if (-not (Test-Path -LiteralPath $resolvedRoot -PathType Container)) {
  throw "ExtensionPath does not exist: $resolvedRoot"
}

$utilsPath = Join-Path $resolvedRoot "tools\live-e2e-utils.ps1"
if (-not (Test-Path -LiteralPath $utilsPath -PathType Leaf)) {
  throw "Live E2E utilities are missing: $utilsPath"
}
. $utilsPath

if (-not $LoadedExtensionPath) {
  $LoadedExtensionPath = $resolvedRoot
}
$resolvedLoadedExtension = [IO.Path]::GetFullPath($LoadedExtensionPath).TrimEnd('\')
if (-not (Test-Path -LiteralPath $resolvedLoadedExtension -PathType Container)) {
  throw "LoadedExtensionPath does not exist: $resolvedLoadedExtension"
}
$loadedManifestPath = Join-Path $resolvedLoadedExtension "manifest.json"
if (-not (Test-Path -LiteralPath $loadedManifestPath -PathType Leaf)) {
  throw "Loaded extension manifest is missing: $loadedManifestPath"
}

$resolvedTests = @()
foreach ($test in $Tests) {
  $testPath = [IO.Path]::GetFullPath((Join-Path $resolvedRoot $test))
  if (-not (Test-FinPilotChildPath $testPath $resolvedRoot)) {
    throw "Live test must stay inside the extension directory: $test"
  }
  if (-not (Test-Path -LiteralPath $testPath -PathType Leaf)) {
    throw "Live test is missing: $testPath"
  }
  $resolvedTests += [pscustomobject]@{ Label = $test; Path = $testPath }
}
if ($WithAi -and -not ($resolvedTests | Where-Object { [IO.Path]::GetFileName($_.Path) -ieq "ai-canary-live.js" })) {
  throw "WithAi requires tests/ai-canary-live.js in the selected live tests"
}

$profileWasProvided = -not [string]::IsNullOrWhiteSpace($ProfilePath)
if (-not $profileWasProvided) {
  $ProfilePath = "C:\Temp\FinPilotE2E-Release-$PID-$([Guid]::NewGuid().ToString('N'))"
}
$resolvedProfile = Resolve-FinPilotTempProfilePath $ProfilePath
$removeProfileAfterRun = Test-FinPilotShouldRemoveProfile $profileWasProvided ([bool]$RemoveProvidedProfile)
if (-not $profileWasProvided -and (Test-Path -LiteralPath $resolvedProfile)) {
  throw "Runner-owned ProfilePath already exists: $resolvedProfile"
}

$launcher = Join-Path $resolvedRoot "tools\open-brave-e2e.ps1"
if (-not (Test-Path -LiteralPath $launcher -PathType Leaf)) {
  throw "Brave E2E launcher is missing: $launcher"
}

$cdpUrl = "http://127.0.0.1:$DebugPort"
$wsVerdictPath = "C:\Temp\FinPilotE2E-WS-$PID-$([Guid]::NewGuid().ToString('N')).json"
$aiVerdictPath = "C:\Temp\FinPilotE2E-AI-$PID-$([Guid]::NewGuid().ToString('N')).json"
$braveProcessId = 0
$wsVerdict = $null
$aiVerdict = $null

$previousEnvironment = @{
  FINPILOT_CDP_URL = $env:FINPILOT_CDP_URL
  FINPILOT_E2E_TEMP_PROFILE = $env:FINPILOT_E2E_TEMP_PROFILE
  FINPILOT_SKIP_AI = $env:FINPILOT_SKIP_AI
  FINPILOT_WS_VERDICT_PATH = $env:FINPILOT_WS_VERDICT_PATH
  FINPILOT_AI_VERDICT_PATH = $env:FINPILOT_AI_VERDICT_PATH
  FINPILOT_LIVE_REQUIRED = $env:FINPILOT_LIVE_REQUIRED
}

try {
  if (Test-FinPilotTcpPortInUse $DebugPort) {
    throw "DebugPort $DebugPort is already in use; refusing to attach to an existing CDP browser"
  }
  $launchOutput = & $launcher -ProfilePath $resolvedProfile -DebugPort $DebugPort -ExtensionPath $resolvedLoadedExtension
  $processLine = $launchOutput | Where-Object { $_ -match '^PID=\d+$' } | Select-Object -First 1
  if (-not $processLine) {
    throw "Brave launcher did not return a process ID"
  }
  $braveProcessId = [int]($processLine -replace '^PID=', '')

  $deadline = [DateTime]::UtcNow.AddSeconds(30)
  $ready = $false
  while ([DateTime]::UtcNow -lt $deadline) {
    try {
      Invoke-RestMethod -Uri "$cdpUrl/json/version" -TimeoutSec 2 | Out-Null
      $ready = $true
      break
    } catch {
      Start-Sleep -Milliseconds 250
    }
  }
  if (-not $ready) {
    throw "Brave CDP did not become ready at $cdpUrl"
  }
  Assert-FinPilotBrowserProcessIdentity $braveProcessId $resolvedProfile $resolvedLoadedExtension $DebugPort | Out-Null
  Start-Sleep -Seconds 4

  $env:FINPILOT_CDP_URL = $cdpUrl
  $env:FINPILOT_E2E_TEMP_PROFILE = "1"
  $env:FINPILOT_SKIP_AI = if ($WithAi) { "0" } else { "1" }
  $env:FINPILOT_WS_VERDICT_PATH = $wsVerdictPath
  $env:FINPILOT_AI_VERDICT_PATH = $aiVerdictPath
  $env:FINPILOT_LIVE_REQUIRED = "1"

  foreach ($testItem in $resolvedTests) {
    $test = $testItem.Label
    $testPath = $testItem.Path
    $isWsLiveTest = [IO.Path]::GetFileName($testPath) -ieq "ws-feed-live.js"
    $isAiLiveTest = [IO.Path]::GetFileName($testPath) -ieq "ai-canary-live.js"
    $isSetupLiveTest = [IO.Path]::GetFileName($testPath) -ieq "setup-plan-live.js"
    if ($isWsLiveTest -and (Test-Path -LiteralPath $wsVerdictPath)) {
      Remove-Item -LiteralPath $wsVerdictPath -Force
    }
    if ($isAiLiveTest -and (Test-Path -LiteralPath $aiVerdictPath)) {
      Remove-Item -LiteralPath $aiVerdictPath -Force
    }
    $env:FINPILOT_SKIP_AI = if ($isSetupLiveTest) { "1" } elseif ($WithAi) { "0" } else { "1" }
    # Reset page state between flows: dismiss onboarding, close panel/widget so a
    # previous test cannot silently block the next one's clicks. ui-smoke manages the
    # onboarding itself and must see it on first load, so it is excluded.
    $resetPath = Join-Path $resolvedRoot "tests\e2e-reset.js"
    $isUiSmoke = [IO.Path]::GetFileName($testPath) -ieq "ui-smoke.js"
    if (-not $isUiSmoke -and (Test-Path -LiteralPath $resetPath -PathType Leaf)) {
      Write-Output "[reset $test]"
      node $resetPath
      if ($LASTEXITCODE -ne 0) {
        Write-Output "[reset] warning: state reset reported a problem; the live test will re-check readiness"
      }
    }
    Write-Output "[live $test]"
    node $testPath
    if ($LASTEXITCODE -ne 0) {
      throw "Live test failed with exit code ${LASTEXITCODE}: $test"
    }
    if ($isWsLiveTest) {
      if (-not (Test-Path -LiteralPath $wsVerdictPath -PathType Leaf)) {
        throw "WS live test did not write its machine-readable verdict"
      }
      $wsVerdict = Get-Content -LiteralPath $wsVerdictPath -Raw | ConvertFrom-Json
      if ($wsVerdict.schema_version -ne "finpilot-ws-live-verdict-v1") {
        throw "WS live verdict schema is invalid"
      }
      if ($wsVerdict.status -notin @("passed", "partial_market_closed")) {
        throw "WS live verdict is not releasable: $($wsVerdict.status)"
      }
      if (-not $wsVerdict.evidence.tap_installed -or -not $wsVerdict.evidence.shared_worker_tap_installed -or -not $wsVerdict.evidence.root_found) {
        throw "WS live verdict is missing required tap/root evidence"
      }
      if ($wsVerdict.status -eq "passed") {
        if (
          [int]$wsVerdict.evidence.ws_feed_tick_count -lt 1 `
          -or [int]$wsVerdict.evidence.tap_captured_frames -lt 1 `
          -or [int]$wsVerdict.evidence.protocol_evidence_count -lt 1
        ) {
          throw "WS live passed without tick, tap frame and protocol evidence"
        }
      }
      if ($wsVerdict.status -eq "partial_market_closed") {
        if ([int]$wsVerdict.evidence.tap_captured_frames -lt 1 -or [int]$wsVerdict.evidence.protocol_evidence_count -lt 1) {
          throw "WS live partial verdict lacks captured protocol evidence"
        }
      }
    }
    if ($isAiLiveTest) {
      if (-not (Test-Path -LiteralPath $aiVerdictPath -PathType Leaf)) {
        throw "AI live test did not write its machine-readable verdict"
      }
      $aiVerdict = Get-Content -LiteralPath $aiVerdictPath -Raw | ConvertFrom-Json
      if ($aiVerdict.schema_version -ne "finpilot-ai-live-verdict-v1") {
        throw "AI live verdict schema is invalid"
      }
      if ($aiVerdict.status -notin @("passed", "skipped_no_secret")) {
        throw "AI live verdict is not releasable: $($aiVerdict.status)"
      }
      if ($WithAi) {
        if ($aiVerdict.status -ne "passed" -or -not $aiVerdict.evidence.connected -or -not $aiVerdict.evidence.chat_ok) {
          throw "AI canary was requested but did not prove connection and chat success"
        }
      } elseif ($aiVerdict.status -ne "skipped_no_secret" -or $aiVerdict.evidence.requested) {
        throw "AI canary skip verdict is inconsistent with the release request"
      }
    }
  }
} finally {
  foreach ($name in $previousEnvironment.Keys) {
    $previous = $previousEnvironment[$name]
    if ($null -eq $previous) {
      Remove-Item "Env:$name" -ErrorAction SilentlyContinue
    } else {
      Set-Item "Env:$name" $previous
    }
  }
  Stop-FinPilotBrowserProfileProcesses $braveProcessId $resolvedProfile
  if ($removeProfileAfterRun) {
    Remove-FinPilotTemporaryProfile $resolvedProfile
  }
  if (Test-Path -LiteralPath $wsVerdictPath) {
    Remove-Item -LiteralPath $wsVerdictPath -Force -ErrorAction SilentlyContinue
  }
  if (Test-Path -LiteralPath $aiVerdictPath) {
    Remove-Item -LiteralPath $aiVerdictPath -Force -ErrorAction SilentlyContinue
  }
}

if ($wsVerdict) {
  $compactWsVerdict = $wsVerdict | ConvertTo-Json -Depth 5 -Compress
  Write-Output "FINPILOT_WS_LIVE_VERDICT=$compactWsVerdict"
}
if ($aiVerdict) {
  $compactAiVerdict = $aiVerdict | ConvertTo-Json -Depth 5 -Compress
  Write-Output "FINPILOT_AI_LIVE_VERDICT=$compactAiVerdict"
}
$profileOutcome = if ($removeProfileAfterRun) { "removed" } else { "retained by caller contract" }
Write-Output "Live E2E passed; profile $profileOutcome`: $resolvedProfile"
