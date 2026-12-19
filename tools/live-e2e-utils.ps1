function Resolve-FinPilotTempProfilePath([string]$ProfilePath) {
  $tempRoot = [IO.Path]::GetFullPath("C:\Temp").TrimEnd('\')
  $resolvedProfile = [IO.Path]::GetFullPath($ProfilePath).TrimEnd('\')
  if ([string]::Equals($resolvedProfile, $tempRoot, [StringComparison]::OrdinalIgnoreCase)) {
    throw "ProfilePath must not be the C:\Temp root"
  }
  $tempPrefix = $tempRoot + [IO.Path]::DirectorySeparatorChar
  if (-not $resolvedProfile.StartsWith($tempPrefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw "ProfilePath must stay under C:\Temp"
  }
  return $resolvedProfile
}

function Test-FinPilotShouldRemoveProfile([bool]$ProfileWasProvided, [bool]$RemoveProvidedProfile) {
  return (-not $ProfileWasProvided) -or $RemoveProvidedProfile
}

function Test-FinPilotChildPath([string]$CandidatePath, [string]$ParentPath) {
  $resolvedParent = [IO.Path]::GetFullPath($ParentPath).TrimEnd('\')
  $resolvedCandidate = [IO.Path]::GetFullPath($CandidatePath)
  $parentPrefix = $resolvedParent + [IO.Path]::DirectorySeparatorChar
  return $resolvedCandidate.StartsWith($parentPrefix, [StringComparison]::OrdinalIgnoreCase)
}

function Test-FinPilotCommandLineOptionValue([string]$CommandLine, [string]$OptionName, [string]$OptionValue) {
  if ([string]::IsNullOrWhiteSpace($CommandLine)) {
    return $false
  }
  $arguments = @(
    "$OptionName=$OptionValue",
    "$OptionName=`"$OptionValue`""
  )
  foreach ($argument in $arguments) {
    $pattern = '(?i)(?:^|[\s"])' + [regex]::Escape($argument) + '(?=$|[\s"])'
    if ([regex]::IsMatch($CommandLine, $pattern)) {
      return $true
    }
  }
  return $false
}

function Test-FinPilotCommandLineUsesProfile([string]$CommandLine, [string]$ProfilePath) {
  $resolvedProfile = Resolve-FinPilotTempProfilePath $ProfilePath
  return (Test-FinPilotCommandLineOptionValue $CommandLine "--user-data-dir" $resolvedProfile)
}

function Test-FinPilotTcpPortInUse([int]$Port, [int]$TimeoutMs = 300) {
  if ($Port -lt 1 -or $Port -gt 65535) {
    throw "Port must be between 1 and 65535"
  }
  $client = [Net.Sockets.TcpClient]::new()
  $asyncResult = $null
  try {
    $asyncResult = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
    if (-not $asyncResult.AsyncWaitHandle.WaitOne($TimeoutMs)) {
      return $false
    }
    try {
      $client.EndConnect($asyncResult)
      return $client.Connected
    } catch {
      return $false
    }
  } finally {
    if ($asyncResult) {
      $asyncResult.AsyncWaitHandle.Close()
    }
    $client.Dispose()
  }
}

function Assert-FinPilotBrowserProcessIdentity(
  [int]$PrimaryProcessId,
  [string]$ProfilePath,
  [string]$ExtensionPath,
  [int]$DebugPort
) {
  $resolvedProfile = Resolve-FinPilotTempProfilePath $ProfilePath
  $resolvedExtension = [IO.Path]::GetFullPath($ExtensionPath).TrimEnd('\')
  $matches = @(Get-CimInstance Win32_Process -Filter "Name = 'brave.exe'" -ErrorAction Stop |
    Where-Object {
      [int]$_.ProcessId -eq $PrimaryProcessId `
        -and (Test-FinPilotCommandLineUsesProfile $_.CommandLine $resolvedProfile) `
        -and (Test-FinPilotCommandLineOptionValue $_.CommandLine "--remote-debugging-port" ([string]$DebugPort)) `
        -and (Test-FinPilotCommandLineOptionValue $_.CommandLine "--load-extension" $resolvedExtension) `
        -and (Test-FinPilotCommandLineOptionValue $_.CommandLine "--disable-extensions-except" $resolvedExtension)
    })
  if ($matches.Count -ne 1) {
    throw "Brave process identity does not match the requested PID, profile, port and extension path"
  }
  return [int]$matches[0].ProcessId
}

function Stop-FinPilotBrowserProfileProcesses([int]$PrimaryProcessId, [string]$ProfilePath) {
  $resolvedProfile = Resolve-FinPilotTempProfilePath $ProfilePath
  $processIds = [Collections.Generic.HashSet[int]]::new()
  if ($PrimaryProcessId -gt 0) {
    $processIds.Add($PrimaryProcessId) | Out-Null
  }

  try {
    Get-CimInstance Win32_Process -Filter "Name = 'brave.exe'" -ErrorAction Stop |
      Where-Object {
        Test-FinPilotCommandLineUsesProfile $_.CommandLine $resolvedProfile
      } |
      ForEach-Object { $processIds.Add([int]$_.ProcessId) | Out-Null }
  } catch {
    # The primary PID still provides a safe fallback when CIM is unavailable.
  }

  foreach ($processId in $processIds) {
    Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
  }
  foreach ($processId in $processIds) {
    Wait-Process -Id $processId -Timeout 10 -ErrorAction SilentlyContinue
  }
}

function Remove-FinPilotTemporaryDirectory([string]$DirectoryPath) {
  $resolvedDirectory = Resolve-FinPilotTempProfilePath $DirectoryPath
  if (-not (Test-Path -LiteralPath $resolvedDirectory)) {
    return
  }

  $lastError = $null
  for ($attempt = 0; $attempt -lt 12; $attempt += 1) {
    try {
      Remove-Item -LiteralPath $resolvedDirectory -Recurse -Force -ErrorAction Stop
      if (-not (Test-Path -LiteralPath $resolvedDirectory)) {
        return
      }
    } catch {
      $lastError = $_
    }
    Start-Sleep -Milliseconds 250
  }

  if ($lastError) {
    throw "Could not remove temporary directory $resolvedDirectory`: $($lastError.Exception.Message)"
  }
  throw "Could not remove temporary directory: $resolvedDirectory"
}

function Remove-FinPilotTemporaryProfile([string]$ProfilePath) {
  Remove-FinPilotTemporaryDirectory $ProfilePath
}
