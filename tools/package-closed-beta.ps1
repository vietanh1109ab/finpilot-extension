param(
  [string]$RootPath = (Split-Path -Parent $PSScriptRoot),
  [string]$OutputRoot = (Join-Path (Split-Path -Parent $PSScriptRoot) "release"),
  [switch]$SkipChecks,
  [switch]$AllowDirty
)

$ErrorActionPreference = "Stop"

function Resolve-AbsolutePath([string]$PathValue) {
  return [IO.Path]::GetFullPath($PathValue).TrimEnd('\')
}

function Assert-ChildPath([string]$Candidate, [string]$Parent) {
  $resolvedCandidate = Resolve-AbsolutePath $Candidate
  $resolvedParent = Resolve-AbsolutePath $Parent
  $parentPrefix = $resolvedParent + [IO.Path]::DirectorySeparatorChar
  if (-not $resolvedCandidate.StartsWith($parentPrefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Path must stay inside output root: $resolvedCandidate"
  }
  return $resolvedCandidate
}

function New-DeterministicZip([string]$SourceDirectory, [string]$DestinationPath, [string]$RootName, [DateTimeOffset]$EntryTimestamp) {
  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem

  $sourceRoot = Resolve-AbsolutePath $SourceDirectory
  $files = @(Get-ChildItem -LiteralPath $sourceRoot -Recurse -File | ForEach-Object {
    [pscustomobject]@{
      FullName = $_.FullName
      RelativePath = $_.FullName.Substring($sourceRoot.Length + 1).Replace('\', '/')
    }
  })
  [Array]::Sort($files, [System.Collections.Generic.Comparer[object]]::Create({
    param($left, $right)
    [StringComparer]::Ordinal.Compare([string]$left.RelativePath, [string]$right.RelativePath)
  }))

  $stream = [IO.File]::Open($DestinationPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
  try {
    $archive = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create, $false)
    try {
      foreach ($file in $files) {
        $entryName = "$RootName/$($file.RelativePath)"
        $entry = $archive.CreateEntry($entryName, [IO.Compression.CompressionLevel]::Optimal)
        $entry.LastWriteTime = $EntryTimestamp
        $input = [IO.File]::OpenRead($file.FullName)
        try {
          $output = $entry.Open()
          try {
            $input.CopyTo($output)
          } finally {
            $output.Dispose()
          }
        } finally {
          $input.Dispose()
        }
      }
    } finally {
      $archive.Dispose()
    }
  } finally {
    $stream.Dispose()
  }
}

$resolvedRoot = Resolve-AbsolutePath $RootPath
$resolvedOutput = Resolve-AbsolutePath $OutputRoot
$manifestPath = Join-Path $resolvedRoot "manifest.json"
if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
  throw "manifest.json is missing: $manifestPath"
}

$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$version = [string]$manifest.version
if ($version -notmatch '^\d+\.\d+\.\d+$') {
  throw "Manifest version is invalid: $version"
}

$packageName = "FinPilot-Closed-Beta-$version"
$packageDir = Assert-ChildPath (Join-Path $resolvedOutput $packageName) $resolvedOutput
$zipPath = Assert-ChildPath (Join-Path $resolvedOutput "$packageName.zip") $resolvedOutput
$checksumPath = Assert-ChildPath (Join-Path $resolvedOutput "$packageName.sha256.txt") $resolvedOutput

$fileMap = @(
  @{ Source = "workspace.html"; Destination = "workspace.html" },
  @{ Source = "workspace.js"; Destination = "workspace.js" },
  @{ Source = "workspace.css"; Destination = "workspace.css" },
  @{ Source = "research-engine.js"; Destination = "research-engine.js" },
  @{ Source = "market-workbench-engine.js"; Destination = "market-workbench-engine.js" },
  @{ Source = "vendor/lightweight-charts/lightweight-charts.standalone.production.js"; Destination = "vendor/lightweight-charts/lightweight-charts.standalone.production.js" },
  @{ Source = "vendor/lightweight-charts/LICENSE"; Destination = "vendor/lightweight-charts/LICENSE" },
  @{ Source = "vendor/lightweight-charts/NOTICE"; Destination = "vendor/lightweight-charts/NOTICE" },
  @{ Source = "vendor/lightweight-charts/provenance.json"; Destination = "vendor/lightweight-charts/provenance.json" },
  @{ Source = "manifest.json"; Destination = "manifest.json" },
  @{ Source = "alert-policy.js"; Destination = "alert-policy.js" },
  @{ Source = "background.js"; Destination = "background.js" },
  @{ Source = "candle-battle-engine.js"; Destination = "candle-battle-engine.js" },
  @{ Source = "candle-data-engine.js"; Destination = "candle-data-engine.js" },
  @{ Source = "content.js"; Destination = "content.js" },
  @{ Source = "content-frame.js"; Destination = "content-frame.js" },
  @{ Source = "content-isolated.js"; Destination = "content-isolated.js" },
  @{ Source = "content-main.js"; Destination = "content-main.js" },
  @{ Source = "dnse-market-data.js"; Destination = "dnse-market-data.js" },
  @{ Source = "mock_data.json"; Destination = "mock_data.json" },
  @{ Source = "options.html"; Destination = "options.html" },
  @{ Source = "options.js"; Destination = "options.js" },
  @{ Source = "privacy-engine.js"; Destination = "privacy-engine.js" },
  @{ Source = "radar-engine.js"; Destination = "radar-engine.js" },
  @{ Source = "replay-arena-engine.js"; Destination = "replay-arena-engine.js" },
  @{ Source = "setup-plan-engine.js"; Destination = "setup-plan-engine.js" },
  @{ Source = "setup-quality-engine.js"; Destination = "setup-quality-engine.js" },
  @{ Source = "setup-review-engine.js"; Destination = "setup-review-engine.js" },
  @{ Source = "signal-engine.js"; Destination = "signal-engine.js" },
  @{ Source = "storage-backup-engine.js"; Destination = "storage-backup-engine.js" },
  @{ Source = "ws-feed-engine.js"; Destination = "ws-feed-engine.js" },
  @{ Source = "styles.css"; Destination = "styles.css" },
  @{ Source = "docs\closed-beta-guide.md"; Destination = "README-CLOSED-BETA.md" }
)

foreach ($item in $fileMap) {
  $sourcePath = Join-Path $resolvedRoot $item.Source
  if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw "Required package file is missing: $sourcePath"
  }
}

$gitStatus = @(& git -C $resolvedRoot status --porcelain)
if ($LASTEXITCODE -ne 0) {
  throw "Could not inspect git status"
}
$workingTreeState = if ($gitStatus.Count) { "dirty" } else { "clean" }
if ($workingTreeState -ne "clean" -and -not $AllowDirty) {
  throw "Closed beta packages must be built from a clean worktree. Commit or stash changes first."
}

if (-not $SkipChecks) {
  $checkScript = Join-Path $resolvedRoot "tools\check-release.ps1"
  & $checkScript
  if ($LASTEXITCODE -ne 0) {
    throw "Release checks failed"
  }
}

New-Item -ItemType Directory -Path $resolvedOutput -Force | Out-Null
foreach ($target in @($packageDir, $zipPath, $checksumPath)) {
  if (Test-Path -LiteralPath $target) {
    Remove-Item -LiteralPath $target -Recurse -Force
  }
}
New-Item -ItemType Directory -Path $packageDir -Force | Out-Null

foreach ($item in $fileMap) {
  $sourcePath = Join-Path $resolvedRoot $item.Source
  $destinationPath = Join-Path $packageDir $item.Destination
  $destinationDir = Split-Path -Parent $destinationPath
  if (-not (Test-Path -LiteralPath $destinationDir -PathType Container)) {
    New-Item -ItemType Directory -Path $destinationDir -Force | Out-Null
  }
  Copy-Item -LiteralPath $sourcePath -Destination $destinationPath
}

$sourceCommit = (& git -C $resolvedRoot rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or -not $sourceCommit) {
  throw "Could not resolve source commit"
}
$sourceCommitTimestampText = (& git -C $resolvedRoot show -s --format=%cI $sourceCommit).Trim()
if ($LASTEXITCODE -ne 0 -or -not $sourceCommitTimestampText) {
  throw "Could not resolve source commit timestamp"
}
$sourceCommitTimestamp = [DateTimeOffset]::Parse($sourceCommitTimestampText).ToUniversalTime()
$zipTimestamp = if ($sourceCommitTimestamp.Year -lt 1980) {
  [DateTimeOffset]::new(1980, 1, 1, 0, 0, 0, [TimeSpan]::Zero)
} else {
  $sourceCommitTimestamp
}
$packageFiles = Get-ChildItem -LiteralPath $packageDir -Recurse -File |
  ForEach-Object { $_.FullName.Substring($packageDir.Length + 1).Replace('\', '/') } |
  Sort-Object
$packageInfo = @(
  "FinPilot Closed Beta",
  "Version: $version",
  "Source-Commit: $sourceCommit",
  "Working-Tree: $workingTreeState",
  "Source-Commit-UTC: $($sourceCommitTimestamp.ToString('o'))",
  "",
  "Files:"
) + ($packageFiles | ForEach-Object { "- $_" })
Set-Content -LiteralPath (Join-Path $packageDir "PACKAGE-INFO.txt") -Value $packageInfo -Encoding UTF8

$scanScript = Join-Path $resolvedRoot "tools\scan-secrets.ps1"
& $scanScript -RootPath $packageDir
if ($LASTEXITCODE -ne 0) {
  throw "Secret scan failed for the packaged extension"
}

New-DeterministicZip -SourceDirectory $packageDir -DestinationPath $zipPath -RootName $packageName -EntryTimestamp $zipTimestamp
$hash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath $checksumPath -Value "$hash  $packageName.zip" -Encoding ASCII

Write-Output "PACKAGE_DIR=$packageDir"
Write-Output "ZIP=$zipPath"
Write-Output "SHA256=$hash"
Write-Output "CHECKSUM=$checksumPath"
