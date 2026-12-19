param(
  [string]$RootPath = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = "Stop"

$resolvedRoot = [IO.Path]::GetFullPath($RootPath).TrimEnd('\')
if (-not (Test-Path -LiteralPath $resolvedRoot -PathType Container)) {
  throw "RootPath does not exist: $resolvedRoot"
}

$excludedDirectories = @(
  ".git",
  "node_modules",
  "coverage",
  "test-results",
  "e2e-artifacts",
  "release"
)
$binaryExtensions = @(
  ".7z", ".avi", ".bmp", ".doc", ".docx", ".gif", ".ico", ".jpeg", ".jpg",
  ".mov", ".mp3", ".mp4", ".pdf", ".png", ".ppt", ".pptx", ".rar", ".webm",
  ".webp", ".xls", ".xlsx", ".zip"
)
$riskyFileNamePattern = '(^\.env($|\.)|\.(pem|key|p12|pfx)$)'
$contentPatterns = @(
  @{ Name = "OpenAI-style key"; Pattern = '(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{20,}' },
  @{ Name = "GitHub token"; Pattern = '(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})' },
  @{ Name = "Google API key"; Pattern = '(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{20,}' },
  @{ Name = "Slack token"; Pattern = '(?<![A-Za-z0-9])xox[baprs]-[0-9A-Za-z-]{20,}' },
  @{ Name = "AWS access key"; Pattern = '(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])' },
  @{ Name = "Private key block"; Pattern = '-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----' },
  @{ Name = "Hardcoded credential"; Pattern = '(?i)\b(?:api[_-]?key|client[_-]?secret|shared[_-]?secret|password|access[_-]?token)\b\s*[:=]\s*["''][^"'']{16,}["'']' }
)

function Get-RelativeFilePath([string]$FilePath) {
  $baseUri = [Uri]($resolvedRoot.TrimEnd('\') + '\')
  $fileUri = [Uri]([IO.Path]::GetFullPath($FilePath))
  return [Uri]::UnescapeDataString($baseUri.MakeRelativeUri($fileUri).ToString()).Replace('/', '\')
}

function Test-IsExcludedPath([string]$FilePath) {
  $relative = Get-RelativeFilePath $FilePath
  $parts = $relative -split '[\\/]'
  return $parts | Where-Object { $excludedDirectories -contains $_ } | Select-Object -First 1
}

$findings = [System.Collections.Generic.List[object]]::new()
$files = Get-ChildItem -LiteralPath $resolvedRoot -Recurse -Force -File
foreach ($file in $files) {
  if (Test-IsExcludedPath $file.FullName) {
    continue
  }
  $relativePath = Get-RelativeFilePath $file.FullName
  if ($file.Name -match $riskyFileNamePattern -and $file.Name -ne ".env.example") {
    $findings.Add([pscustomobject]@{
      path = $relativePath
      line = 0
      rule = "Sensitive file name"
    })
  }
  if ($file.Length -gt 2MB -or $binaryExtensions -contains $file.Extension.ToLowerInvariant()) {
    continue
  }
  try {
    $lines = [IO.File]::ReadAllLines($file.FullName)
  } catch {
    continue
  }
  for ($index = 0; $index -lt $lines.Length; $index += 1) {
    $line = $lines[$index]
    if ($line -match 'secret-scan:\s*allow') {
      continue
    }
    foreach ($rule in $contentPatterns) {
      if ($line -match $rule.Pattern) {
        $findings.Add([pscustomobject]@{
          path = $relativePath
          line = $index + 1
          rule = $rule.Name
        })
      }
    }
  }
}

if ($findings.Count -gt 0) {
  $findings | Sort-Object path, line, rule | Format-Table -AutoSize | Out-String | Write-Error
  exit 1
}

Write-Output "Secret scan passed: $resolvedRoot"
