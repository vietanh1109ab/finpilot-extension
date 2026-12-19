param(
  [string]$ProfilePath = "C:\Temp\FinPilotE2E",
  [int]$DebugPort = 9225,
  [string]$ExtensionPath = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = "Stop"

$resolvedTemp = [IO.Path]::GetFullPath("C:\Temp").TrimEnd('\') + '\'
$resolvedProfile = [IO.Path]::GetFullPath($ProfilePath)
if (-not $resolvedProfile.StartsWith($resolvedTemp, [StringComparison]::OrdinalIgnoreCase)) {
  throw "ProfilePath must stay under C:\Temp"
}
if ($DebugPort -lt 1024 -or $DebugPort -gt 65535) {
  throw "DebugPort must be between 1024 and 65535"
}
if (-not (Test-Path -LiteralPath $ExtensionPath)) {
  throw "Extension path does not exist: $ExtensionPath"
}

$braveCandidates = @(
  "$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe",
  "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\Application\brave.exe"
)
$brave = $braveCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $brave) {
  throw "Brave browser was not found"
}

New-Item -ItemType Directory -Force -Path $resolvedProfile | Out-Null
$process = Start-Process -FilePath $brave -ArgumentList @(
  "--user-data-dir=$resolvedProfile",
  "--remote-debugging-port=$DebugPort",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-background-timer-throttling",
  "--disable-extensions-except=$ExtensionPath",
  "--load-extension=$ExtensionPath",
  "https://iboard.ssi.com.vn/"
) -WindowStyle Hidden -PassThru

Write-Output "PROFILE=$resolvedProfile"
Write-Output "PID=$($process.Id)"
Write-Output "CDP=http://127.0.0.1:$DebugPort"
