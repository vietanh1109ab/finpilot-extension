const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..");
const packageScript = path.join(repoRoot, "tools", "package-closed-beta.ps1");
const validatorScript = path.join(repoRoot, "tools", "validate-closed-beta-package.ps1");
const powershell = process.platform === "win32" ? "powershell.exe" : "pwsh";
const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), "finpilot-closed-beta-"));

const expectedFiles = [
  "workspace.html", "workspace.js", "workspace.css", "research-engine.js", "market-workbench-engine.js",
  "vendor/lightweight-charts/lightweight-charts.standalone.production.js", "vendor/lightweight-charts/LICENSE", "vendor/lightweight-charts/NOTICE", "vendor/lightweight-charts/provenance.json",
  "PACKAGE-INFO.txt",
  "README-CLOSED-BETA.md",
  "alert-policy.js",
  "background.js",
  "candle-battle-engine.js",
  "candle-data-engine.js",
  "content-frame.js",
  "content-isolated.js",
  "content-main.js",
  "content.js",
  "dnse-market-data.js",
  "manifest.json",
  "mock_data.json",
  "options.html",
  "options.js",
  "privacy-engine.js",
  "radar-engine.js",
  "replay-arena-engine.js",
  "setup-plan-engine.js",
  "setup-quality-engine.js",
  "setup-review-engine.js",
  "signal-engine.js",
  "storage-backup-engine.js",
  "styles.css",
  "ws-feed-engine.js"
].sort();

function listFiles(rootPath) {
  return fs.readdirSync(rootPath, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(rootPath, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .sort();
}

try {
  assert(fs.existsSync(packageScript), "closed beta package script is missing");
  assert(fs.existsSync(validatorScript), "closed beta package validator is missing");
  const result = spawnSync(powershell, [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", packageScript,
    "-RootPath", repoRoot,
    "-OutputRoot", outputRoot,
    "-SkipChecks",
    "-AllowDirty"
  ], { encoding: "utf8" });
  assert.strictEqual(result.status, 0, result.stderr || result.stdout);

  const packageName = "FinPilot-Closed-Beta-0.13.2";
  const packageDir = path.join(outputRoot, packageName);
  const zipPath = path.join(outputRoot, `${packageName}.zip`);
  const checksumPath = path.join(outputRoot, `${packageName}.sha256.txt`);
  assert.deepStrictEqual(listFiles(packageDir), expectedFiles, "package whitelist changed unexpectedly");
  assert(fs.existsSync(zipPath), "closed beta ZIP was not created");
  assert(fs.existsSync(checksumPath), "closed beta checksum was not created");

  const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, "manifest.json"), "utf8"));
  assert.strictEqual(manifest.version, "0.13.2");
  assert.strictEqual(manifest.name, "FinPilot Closed Beta for SSI iBoard");

  const packageInfo = fs.readFileSync(path.join(packageDir, "PACKAGE-INFO.txt"), "utf8");
  assert(packageInfo.includes("Source-Commit:"), "package info does not record the source commit");
  const gitStatus = spawnSync("git", ["-C", repoRoot, "status", "--porcelain"], { encoding: "utf8" });
  assert.strictEqual(gitStatus.status, 0, gitStatus.stderr || gitStatus.stdout);
  const expectedWorkingTree = gitStatus.stdout.trim() ? "dirty" : "clean";
  assert(
    packageInfo.includes(`Working-Tree: ${expectedWorkingTree}`),
    "regression package did not record the current source state"
  );
  assert(!listFiles(packageDir).some((file) => /^(tests|tools|integrations)\//.test(file)), "developer-only files leaked into package");

  const actualHash = crypto.createHash("sha256").update(fs.readFileSync(zipPath)).digest("hex");
  const checksum = fs.readFileSync(checksumPath, "ascii").trim().split(/\s+/)[0];
  assert.strictEqual(checksum, actualHash, "closed beta checksum does not match ZIP contents");
  assert(packageInfo.includes("Source-Commit-UTC:"), "package info does not use the reproducible commit timestamp");
  assert(!packageInfo.includes("Created-UTC:"), "package info still contains a non-deterministic build timestamp");

  const validation = spawnSync(powershell, [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", validatorScript,
    "-RootPath", repoRoot,
    "-PackagePath", zipPath,
    "-ExpectedWorkingTree", expectedWorkingTree
  ], { encoding: "utf8" });
  assert.strictEqual(validation.status, 0, validation.stderr || validation.stdout);

  const arbitraryRoot = path.join(outputRoot, "arbitrary");
  fs.mkdirSync(arbitraryRoot, { recursive: true });
  const arbitraryPath = path.join(arbitraryRoot, `${packageName}.zip`);
  fs.writeFileSync(arbitraryPath, "not a ZIP\n", "utf8");
  const arbitraryValidation = spawnSync(powershell, [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", validatorScript,
    "-RootPath", repoRoot,
    "-PackagePath", arbitraryPath,
    "-ExpectedWorkingTree", expectedWorkingTree
  ], { encoding: "utf8" });
  assert.notStrictEqual(arbitraryValidation.status, 0, "package validator accepted an arbitrary file");

  const staleRoot = path.join(outputRoot, "stale");
  fs.mkdirSync(staleRoot, { recursive: true });
  const stalePath = path.join(staleRoot, `${packageName}.zip`);
  fs.copyFileSync(zipPath, stalePath);
  const escapedStalePath = stalePath.replaceAll("'", "''");
  const staleEntryName = `${packageName}/PACKAGE-INFO.txt`;
  const escapedEntryName = staleEntryName.replaceAll("'", "''");
  const mutateStale = spawnSync(powershell, [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-Command", [
      "$ErrorActionPreference = 'Stop'",
      "Add-Type -AssemblyName System.IO.Compression",
      "Add-Type -AssemblyName System.IO.Compression.FileSystem",
      `$archive = [IO.Compression.ZipFile]::Open('${escapedStalePath}', [IO.Compression.ZipArchiveMode]::Update)`,
      `try { $entry = $archive.GetEntry('${escapedEntryName}'); $reader = [IO.StreamReader]::new($entry.Open()); try { $text = $reader.ReadToEnd() } finally { $reader.Dispose() }; $entry.Delete(); $replacement = $archive.CreateEntry('${escapedEntryName}'); $writer = [IO.StreamWriter]::new($replacement.Open(), [Text.UTF8Encoding]::new($false)); try { $writer.Write(($text -replace '(?m)^Source-Commit: [0-9a-f]{40}\r?$', 'Source-Commit: 0000000000000000000000000000000000000000')) } finally { $writer.Dispose() } } finally { $archive.Dispose() }`
    ].join("; ")
  ], { encoding: "utf8" });
  assert.strictEqual(mutateStale.status, 0, mutateStale.stderr || mutateStale.stdout);
  const staleValidation = spawnSync(powershell, [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", validatorScript,
    "-RootPath", repoRoot,
    "-PackagePath", stalePath,
    "-ExpectedWorkingTree", expectedWorkingTree
  ], { encoding: "utf8" });
  assert.notStrictEqual(staleValidation.status, 0, "package validator accepted stale Source-Commit metadata");

  const repeated = spawnSync(powershell, [
    "-NoProfile",
    "-ExecutionPolicy", "Bypass",
    "-File", packageScript,
    "-RootPath", repoRoot,
    "-OutputRoot", outputRoot,
    "-SkipChecks",
    "-AllowDirty"
  ], { encoding: "utf8" });
  assert.strictEqual(repeated.status, 0, repeated.stderr || repeated.stdout);
  const repeatedHash = crypto.createHash("sha256").update(fs.readFileSync(zipPath)).digest("hex");
  assert.strictEqual(repeatedHash, actualHash, "same source state did not produce a byte-identical ZIP");
} finally {
  fs.rmSync(outputRoot, { recursive: true, force: true });
}

console.log("closed beta package regression passed");
