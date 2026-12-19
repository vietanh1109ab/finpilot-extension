param(
  [string]$RootPath = (Split-Path -Parent $PSScriptRoot),
  [Parameter(Mandatory = $true)]
  [string]$PackagePath,
  [string]$ExpectedSourceCommit = "",
  [ValidateSet("clean", "dirty")]
  [string]$ExpectedWorkingTree = "clean"
)

$ErrorActionPreference = "Stop"

function Resolve-AbsolutePath([string]$PathValue) {
  return [IO.Path]::GetFullPath($PathValue).TrimEnd('\')
}

function Get-StreamSha256([IO.Stream]$Stream) {
  $algorithm = [Security.Cryptography.SHA256]::Create()
  try {
    return ([BitConverter]::ToString($algorithm.ComputeHash($Stream))).Replace("-", "").ToLowerInvariant()
  } finally {
    $algorithm.Dispose()
  }
}

function Read-ZipEntryText([IO.Compression.ZipArchiveEntry]$Entry) {
  $stream = $Entry.Open()
  try {
    $reader = [IO.StreamReader]::new($stream, [Text.Encoding]::UTF8, $true, 4096, $false)
    try {
      return $reader.ReadToEnd()
    } finally {
      $reader.Dispose()
    }
  } finally {
    $stream.Dispose()
  }
}

function Get-PackageInfoField([string[]]$Lines, [string]$Name) {
  $prefix = "$Name`:"
  $matches = @($Lines | Where-Object { $_.StartsWith($prefix, [StringComparison]::Ordinal) })
  if ($matches.Count -ne 1) {
    throw "PACKAGE-INFO.txt must contain exactly one $Name field"
  }
  return $matches[0].Substring($prefix.Length).Trim()
}

$resolvedRoot = Resolve-AbsolutePath $RootPath
$resolvedPackage = [IO.Path]::GetFullPath($PackagePath)
if (-not (Test-Path -LiteralPath $resolvedRoot -PathType Container)) {
  throw "RootPath does not exist: $resolvedRoot"
}
if (-not (Test-Path -LiteralPath $resolvedPackage -PathType Leaf)) {
  throw "PackagePath does not exist: $resolvedPackage"
}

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
$expectedFileName = "$packageName.zip"
if (-not [string]::Equals([IO.Path]::GetFileName($resolvedPackage), $expectedFileName, [StringComparison]::Ordinal)) {
  throw "Package file name must be $expectedFileName"
}

$actualSourceCommit = (& git -C $resolvedRoot rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $actualSourceCommit -notmatch '^[0-9a-f]{40}$') {
  throw "Could not resolve a full source commit"
}
if (-not $ExpectedSourceCommit) {
  $ExpectedSourceCommit = $actualSourceCommit
}
if ($ExpectedSourceCommit -notmatch '^[0-9a-fA-F]{40}$') {
  throw "ExpectedSourceCommit must be a full Git commit"
}
if (-not [string]::Equals($actualSourceCommit, $ExpectedSourceCommit, [StringComparison]::OrdinalIgnoreCase)) {
  throw "ExpectedSourceCommit does not match HEAD"
}
$sourceCommitTimestampText = (& git -C $resolvedRoot show -s --format=%cI $actualSourceCommit).Trim()
if ($LASTEXITCODE -ne 0 -or -not $sourceCommitTimestampText) {
  throw "Could not resolve the source commit timestamp"
}
$sourceCommitTimestamp = [DateTimeOffset]::Parse($sourceCommitTimestampText).ToUniversalTime().ToString('o')

$workingTreeOutput = ((& git -C $resolvedRoot status --porcelain --untracked-files=all) -join "`n")
if ($LASTEXITCODE -ne 0) {
  throw "Could not inspect the Git working tree"
}
$actualWorkingTree = if ([string]::IsNullOrWhiteSpace($workingTreeOutput)) { "clean" } else { "dirty" }
if ($actualWorkingTree -ne $ExpectedWorkingTree) {
  throw "Working tree is $actualWorkingTree, expected $ExpectedWorkingTree"
}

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

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$fileStream = [IO.File]::Open($resolvedPackage, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
try {
  $archive = [IO.Compression.ZipArchive]::new($fileStream, [IO.Compression.ZipArchiveMode]::Read, $false)
  try {
    $expectedRelativeFiles = @($fileMap | ForEach-Object { [string]$_.Destination }) + @("PACKAGE-INFO.txt")
    $expectedEntries = @($expectedRelativeFiles | ForEach-Object { "$packageName/$_" } | Sort-Object)
    $actualEntries = @($archive.Entries | ForEach-Object { $_.FullName } | Sort-Object)
    $entryDifference = @(Compare-Object -ReferenceObject $expectedEntries -DifferenceObject $actualEntries -CaseSensitive)
    if ($entryDifference.Count -gt 0 -or $actualEntries.Count -ne $expectedEntries.Count) {
      throw "Package ZIP entry set does not match the closed-beta whitelist"
    }

    foreach ($item in $fileMap) {
      $sourcePath = Join-Path $resolvedRoot $item.Source
      if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
        throw "Required source file is missing: $sourcePath"
      }
      $entryName = "$packageName/$($item.Destination)"
      $entry = $archive.GetEntry($entryName)
      if ($null -eq $entry) {
        throw "Package entry is missing: $entryName"
      }
      $sourceLength = (Get-Item -LiteralPath $sourcePath).Length
      if ($entry.Length -ne $sourceLength) {
        throw "Package entry size does not match the current source: $($item.Destination)"
      }
      $entryStream = $entry.Open()
      try {
        $entryHash = Get-StreamSha256 $entryStream
      } finally {
        $entryStream.Dispose()
      }
      $sourceHash = (Get-FileHash -LiteralPath $sourcePath -Algorithm SHA256).Hash.ToLowerInvariant()
      if ($entryHash -ne $sourceHash) {
        throw "Package entry does not match the current source: $($item.Destination)"
      }
    }

    $manifestEntry = $archive.GetEntry("$packageName/manifest.json")
    $packagedManifest = Read-ZipEntryText $manifestEntry | ConvertFrom-Json
    if ([string]$packagedManifest.version -ne $version) {
      throw "Packaged manifest version does not match HEAD"
    }

    $packageInfoEntry = $archive.GetEntry("$packageName/PACKAGE-INFO.txt")
    if ($packageInfoEntry.Length -gt 100000) {
      throw "PACKAGE-INFO.txt is unexpectedly large"
    }
    $packageInfoText = Read-ZipEntryText $packageInfoEntry
    $packageInfoLines = @($packageInfoText -split "\r?\n")
    if ($packageInfoLines.Count -lt 1 -or $packageInfoLines[0] -ne "FinPilot Closed Beta") {
      throw "PACKAGE-INFO.txt title is invalid"
    }
    if ((Get-PackageInfoField $packageInfoLines "Version") -ne $version) {
      throw "PACKAGE-INFO.txt version does not match HEAD"
    }
    if (-not [string]::Equals((Get-PackageInfoField $packageInfoLines "Source-Commit"), $actualSourceCommit, [StringComparison]::OrdinalIgnoreCase)) {
      throw "PACKAGE-INFO.txt Source-Commit does not match HEAD"
    }
    if ((Get-PackageInfoField $packageInfoLines "Working-Tree") -ne $ExpectedWorkingTree) {
      throw "PACKAGE-INFO.txt Working-Tree does not match the verified source state"
    }
    if ((Get-PackageInfoField $packageInfoLines "Source-Commit-UTC") -ne $sourceCommitTimestamp) {
      throw "PACKAGE-INFO.txt Source-Commit-UTC does not match HEAD"
    }

    $filesHeaderIndex = [Array]::IndexOf($packageInfoLines, "Files:")
    if ($filesHeaderIndex -lt 0) {
      throw "PACKAGE-INFO.txt Files section is missing"
    }
    $listedFiles = @()
    foreach ($line in $packageInfoLines[($filesHeaderIndex + 1)..($packageInfoLines.Count - 1)]) {
      if ([string]::IsNullOrWhiteSpace($line)) {
        continue
      }
      if ($line -notmatch '^- (.+)$') {
        throw "PACKAGE-INFO.txt contains an invalid Files entry"
      }
      $listedFiles += $Matches[1]
    }
    $expectedListedFiles = @($fileMap | ForEach-Object { [string]$_.Destination } | Sort-Object)
    $listedDifference = @(Compare-Object -ReferenceObject $expectedListedFiles -DifferenceObject $listedFiles -CaseSensitive)
    if ($listedDifference.Count -gt 0 -or $listedFiles.Count -ne $expectedListedFiles.Count) {
      throw "PACKAGE-INFO.txt Files section does not match the package whitelist"
    }
  } finally {
    $archive.Dispose()
  }
} finally {
  $fileStream.Dispose()
}

Write-Output "PACKAGE_VALID=$resolvedPackage"
Write-Output "PACKAGE_VERSION=$version"
Write-Output "PACKAGE_SOURCE_COMMIT=$actualSourceCommit"
