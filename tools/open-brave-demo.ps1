$ErrorActionPreference = "Stop"

$braveCandidates = @(
  "$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe",
  "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\Application\brave.exe"
)

$brave = $braveCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $brave) {
  throw "Khong tim thay brave.exe. Hay sua duong dan trong script nay."
}

$extensionPath = (Split-Path -Parent $PSScriptRoot)
$profilePath = "C:\Temp\FinPilotBraveProfile"
New-Item -ItemType Directory -Force -Path $profilePath | Out-Null

function Invoke-CdpCommand([string]$WebSocketUrl, [string]$Payload) {
  if (-not $WebSocketUrl) {
    return
  }
  $socket = [System.Net.WebSockets.ClientWebSocket]::new()
  $timeout = [System.Threading.CancellationTokenSource]::new(5000)
  try {
    [void]$socket.ConnectAsync([Uri]$WebSocketUrl, $timeout.Token).GetAwaiter().GetResult()
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Payload)
    $segment = [ArraySegment[byte]]::new($bytes)
    [void]$socket.SendAsync(
      $segment,
      [System.Net.WebSockets.WebSocketMessageType]::Text,
      $true,
      $timeout.Token
    ).GetAwaiter().GetResult()
  } finally {
    $socket.Dispose()
    $timeout.Dispose()
  }
}

function Reload-FinPilotExtension {
  $extensionsPage = Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:9223/json/new?chrome://extensions/" -TimeoutSec 5
  Start-Sleep -Milliseconds 600
  $expression = @'
new Promise((resolve) => {
  let attempts = 0;
  const timer = setInterval(() => {
    attempts += 1;
    const manager = document.querySelector('extensions-manager');
    const list = manager?.shadowRoot?.querySelector('extensions-item-list');
    const items = Array.from(list?.shadowRoot?.querySelectorAll('extensions-item') || []);
    const item = items.find((candidate) => candidate.shadowRoot?.querySelector('#name')?.textContent?.includes('FinPilot'));
    const reload = item?.shadowRoot?.querySelector('#dev-reload-button');
    if (reload) {
      clearInterval(timer);
      reload.click();
      resolve(true);
    } else if (attempts >= 30) {
      clearInterval(timer);
      resolve(false);
    }
  }, 100);
})
'@
  $payload = @{
    id = 1
    method = "Runtime.evaluate"
    params = @{
      expression = $expression
      awaitPromise = $true
      returnByValue = $true
    }
  } | ConvertTo-Json -Compress -Depth 5
  Invoke-CdpCommand $extensionsPage.webSocketDebuggerUrl $payload
  Start-Sleep -Milliseconds 1200
  try {
    Invoke-WebRequest -Uri "http://127.0.0.1:9223/json/close/$($extensionsPage.id)" -UseBasicParsing | Out-Null
  } catch {
    # The extension page may already be gone after reload.
  }
}

$cdpReady = $false
try {
  Invoke-RestMethod -Uri "http://127.0.0.1:9223/json/version" -TimeoutSec 2 | Out-Null
  $cdpReady = $true
} catch {
  $cdpReady = $false
}

if ($cdpReady) {
  Reload-FinPilotExtension
  $tabs = Invoke-RestMethod -Uri "http://127.0.0.1:9223/json" -TimeoutSec 3
  $iboardTab = $tabs |
    Where-Object { $_.type -eq "page" -and $_.url -like "https://iboard.ssi.com.vn/*" } |
    Select-Object -First 1
  if ($iboardTab) {
    Invoke-WebRequest -Uri "http://127.0.0.1:9223/json/activate/$($iboardTab.id)" -UseBasicParsing | Out-Null
    Invoke-CdpCommand $iboardTab.webSocketDebuggerUrl '{"id":1,"method":"Page.reload","params":{"ignoreCache":true}}'
    Write-Host "Da tai su dung va reload tab Brave demo: $($iboardTab.id)"
    exit 0
  }
}

Start-Process $brave -ArgumentList @(
  "--user-data-dir=$profilePath",
  "--remote-debugging-port=9223",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-background-timer-throttling",
  "--disable-extensions-except=$extensionPath",
  "--load-extension=$extensionPath",
  "https://iboard.ssi.com.vn/"
)

Write-Host "Da mo Brave demo profile: $profilePath"
