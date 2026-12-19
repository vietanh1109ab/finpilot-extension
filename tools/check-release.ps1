param(
  [string]$ExtensionPath = (Split-Path -Parent $PSScriptRoot),
  [string]$LiveExtensionPath = "",
  [string]$ExpectedVersion = "0.13.2",
  [switch]$IncludeLive,
  [switch]$WithAi,
  [int]$LiveDebugPort = 9225,
  [string[]]$LiveTests = @(
    "tests/ui-smoke.js",
    "tests/experience-mode-live.js",
    "tests/options-live.js",
    "tests/workspace-live.js",
    "tests/battle-widget-live.js",
    "tests/signal-heatmap-live.js",
    "tests/live-market-symbol-live.js",
    "tests/setup-plan-live.js",
    "tests/ai-canary-live.js",
    "tests/replay-arena-live.js",
    "tests/ws-feed-live.js",
    "tests/intent-live.js"
  )
)

$ErrorActionPreference = "Stop"
$resolvedRoot = [IO.Path]::GetFullPath($ExtensionPath).TrimEnd('\')
if (-not (Test-Path -LiteralPath $resolvedRoot -PathType Container)) {
  throw "ExtensionPath does not exist: $resolvedRoot"
}
if ($WithAi -and -not $IncludeLive) {
  throw "WithAi requires IncludeLive"
}

function Invoke-CheckedCommand([string]$Label, [scriptblock]$Command) {
  Write-Output "[$Label]"
  & $Command
  if ($LASTEXITCODE -ne 0) {
    throw "$Label failed with exit code $LASTEXITCODE"
  }
}

function Get-RelativeFilePath([string]$FilePath) {
  $baseUri = [Uri]($resolvedRoot.TrimEnd('\') + '\')
  $fileUri = [Uri]([IO.Path]::GetFullPath($FilePath))
  return [Uri]::UnescapeDataString($baseUri.MakeRelativeUri($fileUri).ToString()).Replace('/', '\')
}

$javascriptFiles = Get-ChildItem -LiteralPath $resolvedRoot -Recurse -File -Filter "*.js" |
  Where-Object {
    $_.FullName -notlike "*\.git\*" -and
    $_.FullName -notlike "*\node_modules\*" -and
    $_.FullName -notlike "*\release\*"
  } |
  Sort-Object FullName
foreach ($file in $javascriptFiles) {
  Invoke-CheckedCommand "syntax $(Get-RelativeFilePath $file.FullName)" {
    node --check $file.FullName
  }
}

$regressionFiles = Get-ChildItem -LiteralPath (Join-Path $resolvedRoot "tests") -File -Filter "*regression.js" |
  Sort-Object Name
foreach ($file in $regressionFiles) {
  Invoke-CheckedCommand "regression $($file.Name)" {
    node $file.FullName
  }
}

Write-Output "[manifest]"
$manifestPath = Join-Path $resolvedRoot "manifest.json"
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if ($manifest.manifest_version -ne 3) {
  throw "manifest_version must be 3"
}
if ($manifest.version -ne $ExpectedVersion) {
  throw "manifest version $($manifest.version) does not match expected $ExpectedVersion"
}
if (-not $manifest.background.service_worker) {
  throw "manifest background service worker is missing"
}
Write-Output "Manifest passed: version $($manifest.version)"

Invoke-CheckedCommand "secret scan" {
  & (Join-Path $resolvedRoot "tools\scan-secrets.ps1") -RootPath $resolvedRoot
}

Invoke-CheckedCommand "git diff --check" {
  git -C $resolvedRoot diff --check
}

if ($IncludeLive) {
  $requiredLiveTests = @(
    "ui-smoke.js",
    "experience-mode-live.js",
    "options-live.js",
    "workspace-live.js",
    "battle-widget-live.js",
    "signal-heatmap-live.js",
    "live-market-symbol-live.js",
    "setup-plan-live.js",
    "ai-canary-live.js",
    "replay-arena-live.js",
    "ws-feed-live.js",
    "intent-live.js"
  )
  $selectedLiveTests = @($LiveTests | ForEach-Object { [IO.Path]::GetFileName([string]$_) })
  $missingLiveTests = @($requiredLiveTests | Where-Object { $_ -notin $selectedLiveTests })
  if ($missingLiveTests.Count -gt 0) {
    throw "Release live E2E is missing required tests: $($missingLiveTests -join ', ')"
  }
  $liveRunner = Join-Path $resolvedRoot "tools\run-live-e2e.ps1"
  if (-not (Test-Path -LiteralPath $liveRunner -PathType Leaf)) {
    throw "Live runner is missing: $liveRunner"
  }
  Invoke-CheckedCommand "live E2E" {
    & $liveRunner `
      -ExtensionPath $resolvedRoot `
      -LoadedExtensionPath $LiveExtensionPath `
      -DebugPort $LiveDebugPort `
      -Tests $LiveTests `
      -WithAi:$WithAi
  }
}

Write-Output "Release checks passed for FinPilot $ExpectedVersion"
