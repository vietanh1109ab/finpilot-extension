const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..");
const scanScript = path.join(repoRoot, "tools", "scan-secrets.ps1");
const releaseScript = path.join(repoRoot, "tools", "check-release.ps1");
const liveScript = path.join(repoRoot, "tools", "run-live-e2e.ps1");
const liveUtils = path.join(repoRoot, "tools", "live-e2e-utils.ps1");
const reportBuilder = path.join(repoRoot, "tools", "build-closed-beta-report.py");
const evidenceWriter = path.join(repoRoot, "tools", "write-release-evidence.ps1");
const packageValidator = path.join(repoRoot, "tools", "validate-closed-beta-package.ps1");
const intentLive = path.join(repoRoot, "tests", "intent-live.js");
const aiLive = path.join(repoRoot, "tests", "ai-canary-live.js");
const wsLive = path.join(repoRoot, "tests", "ws-feed-live.js");
const gitignore = fs.readFileSync(path.join(repoRoot, ".gitignore"), "utf8");

assert(fs.existsSync(scanScript), "secret scan script is missing");
assert(fs.existsSync(releaseScript), "release runner is missing");
assert(fs.existsSync(liveScript), "live E2E runner is missing");
assert(fs.existsSync(liveUtils), "live E2E safety utilities are missing");
assert(fs.existsSync(reportBuilder), "closed beta report builder is missing");
assert(fs.existsSync(evidenceWriter), "release evidence writer is missing");
assert(fs.existsSync(packageValidator), "closed beta package validator is missing");
assert(fs.existsSync(intentLive), "intent browser test must be classified as live");
assert(fs.existsSync(aiLive), "AI canary live test is missing");
assert(!fs.existsSync(path.join(repoRoot, "tests", "intent-regression.js")), "CDP intent test is still misclassified as an offline regression");
assert(gitignore.includes(".env"), ".env files are not ignored");
assert(gitignore.includes("*.pem"), "private key files are not ignored");
assert(gitignore.includes("finpilot-setup-quality-*.json"), "quality exports are not ignored");
const liveSource = fs.readFileSync(liveScript, "utf8");
assert(liveSource.includes("FINPILOT_E2E_TEMP_PROFILE"), "live runner does not mark the browser profile as temporary");
assert(liveSource.includes("FINPILOT_SKIP_AI"), "live runner does not make AI quota usage explicit");
assert(liveSource.includes("Stop-FinPilotBrowserProfileProcesses"), "live runner does not stop its own Brave profile processes");
assert(liveSource.includes("Remove-FinPilotTemporaryProfile"), "live runner does not clean runner-owned profiles");
assert(liveSource.includes("RemoveProvidedProfile"), "live runner has no explicit contract for deleting caller-owned profiles");
assert(liveSource.includes("FINPILOT_WS_VERDICT_PATH"), "live runner does not consume a machine-readable WS verdict");
assert(liveSource.includes("FINPILOT_AI_VERDICT_PATH"), "live runner does not consume a machine-readable AI verdict");
assert(liveSource.includes("FINPILOT_LIVE_REQUIRED"), "live runner does not make signal live failures mandatory");
assert(liveSource.includes("Test-FinPilotTcpPortInUse"), "live runner does not reject occupied CDP ports");
assert(liveSource.includes("Assert-FinPilotBrowserProcessIdentity"), "live runner does not verify browser/profile/source identity");
assert(liveSource.includes("Test-FinPilotChildPath"), "live runner has no strict test path boundary");
assert(liveSource.includes("LoadedExtensionPath"), "live runner cannot load the validated extension snapshot");
assert(liveSource.indexOf("tests/battle-widget-live.js") < liveSource.indexOf("tests/setup-plan-live.js"), "live runner does not prepare a real widget before Setup Coach E2E");
assert(liveSource.includes("tests/replay-arena-live.js"), "live runner does not cover Bar Replay Arena");
assert(liveSource.includes("tests/ws-feed-live.js"), "live runner does not cover realtime feed health");
assert(liveSource.includes("tests/intent-live.js"), "live runner does not cover browser intent classification");
const intentLiveSource = fs.readFileSync(intentLive, "utf8");
assert(intentLiveSource.includes('FINPILOT_E2E_TEMP_PROFILE === "1"'), "intent live debug RPC is not restricted to a temporary profile");
assert(intentLiveSource.includes('chrome.storage.local.remove("finpilotE2eDebug")'), "intent live harness does not remove its debug capability");
assert(intentLiveSource.includes("debugCapabilityInstalled"), "intent live harness does not track cleanup ownership");
assert(intentLiveSource.includes("finally"), "intent live harness has no failure-path cleanup");
const aiLiveSource = fs.readFileSync(aiLive, "utf8");
assert(aiLiveSource.includes('schema_version: VERDICT_SCHEMA'), "AI live test has no machine-readable schema");
assert(aiLiveSource.includes('buildVerdict("skipped_no_secret"'), "AI live test has no explicit no-secret verdict");
assert(aiLiveSource.includes("chrome.storage.local.remove"), "AI live test does not restore an absent key");
const reportBuilderSource = fs.readFileSync(reportBuilder, "utf8");
assert(reportBuilderSource.includes('parser.add_argument("--verification-json"'), "report builder does not require release evidence");
assert(reportBuilderSource.includes('parser.add_argument("--package-path"'), "report builder does not require the release ZIP");
assert(reportBuilderSource.includes('parser.add_argument("--root-path"'), "report builder does not bind validation to the source checkout");
assert(reportBuilderSource.includes("validate-closed-beta-package.ps1"), "report builder does not validate the package against the source checkout");
assert(reportBuilderSource.includes("hashlib.sha256"), "report builder does not hash the supplied release ZIP");
assert(reportBuilderSource.includes('overall_status") != "ready_closed_beta"'), "report builder does not gate its readiness conclusion");
assert(reportBuilderSource.includes('"live_e2e"'), "report builder does not require a live E2E gate");
const evidenceWriterSource = fs.readFileSync(evidenceWriter, "utf8");
assert(evidenceWriterSource.includes('if ([string]::IsNullOrWhiteSpace($RootPath))'), "release evidence does not resolve its default root after script initialization");
assert(!evidenceWriterSource.includes('[string]$RootPath = (Split-Path -Parent $PSScriptRoot)'), "release evidence resolves PSScriptRoot too early during parameter binding");
assert(evidenceWriterSource.includes("Local-first gates and Brave live E2E passed"), "release evidence default summary is not Windows PowerShell-safe ASCII");
assert(evidenceWriterSource.includes("-IncludeLive"), "release evidence is not backed by a fresh live E2E run");
assert(evidenceWriterSource.includes("status --porcelain"), "release evidence does not require a clean worktree");
assert(evidenceWriterSource.includes("Get-FileHash"), "release evidence does not bind the package SHA-256");
assert(evidenceWriterSource.includes("validate-closed-beta-package.ps1"), "release evidence does not validate the package contents");
assert(evidenceWriterSource.includes("FINPILOT_WS_LIVE_VERDICT="), "release evidence still relies on a caller-declared WS status");
assert(evidenceWriterSource.includes("status = $wsVerdict.status"), "release evidence does not persist the measured WS verdict");
assert(evidenceWriterSource.includes("-WithAi:$WithAi"), "release evidence has no explicit AI canary request switch");
assert(!evidenceWriterSource.includes("AiCanaryStatus"), "release evidence still accepts a caller-declared AI status");
assert(evidenceWriterSource.includes("finalPackageSha256"), "release evidence does not recheck package bytes after live");
assert(evidenceWriterSource.includes("Final closed beta package validation failed"), "release evidence does not revalidate the ZIP after live");
assert(evidenceWriterSource.includes("LiveExtensionPath"), "release evidence does not run live against the validated extracted package");
assert(evidenceWriterSource.includes("Source commit changed during release verification"), "release evidence does not recheck HEAD after live");
assert(evidenceWriterSource.includes("OutputPath must stay inside the release directory"), "release evidence can be written into the tracked source tree");
assert(evidenceWriterSource.includes("temporaryOutput"), "release evidence output is not written atomically");
const checkReleaseSource = fs.readFileSync(releaseScript, "utf8");
assert(checkReleaseSource.includes("WithAi"), "release checker has no AI canary switch");
assert(checkReleaseSource.includes("ai-canary-live.js"), "release checker does not include the AI canary live test");
assert(checkReleaseSource.includes("Release live E2E is missing required tests"), "release checker accepts an incomplete live suite");
assert(checkReleaseSource.includes("WithAi requires IncludeLive"), "release checker can silently ignore an AI request");
const wsLiveSource = fs.readFileSync(wsLive, "utf8");
assert(wsLiveSource.includes('status: "failed"'), "WS live test has no failing machine verdict");
assert(wsLiveSource.includes("process.exitCode = 1"), "WS live test does not fail its process for broken traffic/taps/parsing");
assert(wsLiveSource.includes('localStorage.removeItem("finpilotWsDebug")'), "WS live test leaves its debug flag behind");
const signalLiveSource = fs.readFileSync(path.join(repoRoot, "tests", "signal-heatmap-live.js"), "utf8");
assert(signalLiveSource.includes("LIVE_REQUIRED"), "signal live test has no release-required mode");
assert(reportBuilderSource.includes("ws_live gate is missing or not releasable"), "report builder does not validate the WS gate");
assert(reportBuilderSource.includes("ai_canary gate is missing or invalid"), "report builder does not validate the AI gate");
for (const name of [
  "battle-widget-live.js",
  "experience-mode-live.js",
  "intent-live.js",
  "options-live.js",
  "replay-arena-live.js",
  "setup-plan-live.js",
  "signal-heatmap-live.js"
]) {
  const source = fs.readFileSync(path.join(repoRoot, "tests", name), "utf8");
  assert(source.includes("Runtime.executionContextDestroyed"), `${name} keeps destroyed CDP contexts`);
  assert(source.includes("Runtime.executionContextsCleared"), `${name} keeps stale CDP contexts after reload`);
}

const powershell = process.platform === "win32" ? "powershell.exe" : "pwsh";

function runScan(rootPath) {
  return spawnSync(powershell, [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", scanScript,
    "-RootPath", rootPath
  ], { encoding: "utf8" });
}

function quotePowerShell(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

const cleanupRoot = path.join("C:\\Temp", `FinPilotE2E-Cleanup-${process.pid}-${Date.now()}`);
try {
  fs.mkdirSync(cleanupRoot, { recursive: true });
  fs.writeFileSync(path.join(cleanupRoot, "marker.txt"), "cleanup-owned-profile\n", "utf8");
  const cleanupResult = spawnSync(powershell, [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-Command", [
      `$ErrorActionPreference = 'Stop'`,
      `. ${quotePowerShell(liveUtils)}`,
      `if (Test-FinPilotShouldRemoveProfile $true $false) { throw 'caller profile deleted without opt-in' }`,
      `if (-not (Test-FinPilotShouldRemoveProfile $true $true)) { throw 'caller cleanup opt-in ignored' }`,
      `if (-not (Test-FinPilotShouldRemoveProfile $false $false)) { throw 'runner-owned profile not selected for cleanup' }`,
      `if (-not (Test-FinPilotCommandLineUsesProfile '--user-data-dir=C:\\Temp\\FinPilotProfile' 'C:\\Temp\\FinPilotProfile')) { throw 'exact profile argument was not matched' }`,
      `if (-not (Test-FinPilotCommandLineUsesProfile '\"--user-data-dir=C:\\Temp\\FinPilot Profile\" --headless' 'C:\\Temp\\FinPilot Profile')) { throw 'quoted profile argument was not matched' }`,
      `if (Test-FinPilotCommandLineUsesProfile '--user-data-dir=C:\\Temp\\FinPilotProfileOther' 'C:\\Temp\\FinPilotProfile') { throw 'profile prefix matched another process' }`,
      `if (Test-FinPilotChildPath 'C:\\Temp\\FinPilotExtensionEvil\\test.js' 'C:\\Temp\\FinPilotExtension') { throw 'sibling path passed the child boundary' }`,
      `$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0); $listener.Start(); $occupiedPort = ([Net.IPEndPoint]$listener.LocalEndpoint).Port`,
      `try { if (-not (Test-FinPilotTcpPortInUse $occupiedPort)) { throw 'occupied TCP port was not detected' } } finally { $listener.Stop() }`,
      `$rejectedRoot = $false; try { Resolve-FinPilotTempProfilePath 'C:\\Temp' | Out-Null } catch { $rejectedRoot = $true }`,
      `if (-not $rejectedRoot) { throw 'C:\\Temp root accepted as a profile' }`,
      `$rejectedOutside = $false; try { Resolve-FinPilotTempProfilePath 'C:\\FinPilotUnsafeProfile' | Out-Null } catch { $rejectedOutside = $true }`,
      `if (-not $rejectedOutside) { throw 'profile outside C:\\Temp accepted' }`,
      `Remove-FinPilotTemporaryProfile ${quotePowerShell(cleanupRoot)}`
    ].join("; ")
  ], { encoding: "utf8" });
  assert.strictEqual(cleanupResult.status, 0, cleanupResult.stderr || cleanupResult.stdout);
  assert(!fs.existsSync(cleanupRoot), "runner-owned profile cleanup left files behind");
} finally {
  fs.rmSync(cleanupRoot, { recursive: true, force: true });
}

const requiredSignal = spawnSync(process.execPath, [path.join(repoRoot, "tests", "signal-heatmap-live.js")], {
  encoding: "utf8",
  env: {
    ...process.env,
    FINPILOT_CDP_URL: "http://127.0.0.1:1",
    FINPILOT_LIVE_REQUIRED: "1"
  }
});
assert.notStrictEqual(requiredSignal.status, 0, "release-required signal live test silently skipped a missing CDP target");

const incompleteAiRun = spawnSync(powershell, [
  "-NoProfile",
  "-ExecutionPolicy", "Bypass",
  "-File", liveScript,
  "-ExtensionPath", repoRoot,
  "-Tests", "tests/ws-feed-live.js",
  "-WithAi"
], { encoding: "utf8" });
assert.notStrictEqual(incompleteAiRun.status, 0, "live runner accepted WithAi without the AI canary test");
assert(
  `${incompleteAiRun.stderr}\n${incompleteAiRun.stdout}`.includes("WithAi requires tests/ai-canary-live.js"),
  "live runner did not explain the missing AI canary test"
);

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "finpilot-secret-scan-"));
try {
  fs.writeFileSync(path.join(tempRoot, "safe.js"), 'const apiKey = process.env.API_KEY;\n');
  const safe = runScan(tempRoot);
  assert.strictEqual(safe.status, 0, safe.stderr || safe.stdout);

  const token = `sk-${"a".repeat(32)}`;
  fs.writeFileSync(path.join(tempRoot, "leak.js"), `const apiKey = "${token}";\n`);
  const leaked = runScan(tempRoot);
  assert.notStrictEqual(leaked.status, 0, "secret scan accepted a hardcoded key");

  fs.rmSync(path.join(tempRoot, "leak.js"), { force: true });
  fs.writeFileSync(path.join(tempRoot, ".env"), "SAFE_NAME=value\n");
  const riskyFile = runScan(tempRoot);
  assert.notStrictEqual(riskyFile.status, 0, "secret scan accepted a .env file");
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

console.log("release tools regression passed");
