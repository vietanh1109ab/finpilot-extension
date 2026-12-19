"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const liveTest = path.join(__dirname, "ai-canary-live.js");
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "finpilot-ai-verdict-"));

function runCanary(verdictPath, overrides) {
  const env = {
    ...process.env,
    FINPILOT_AI_VERDICT_PATH: verdictPath,
    FINPILOT_E2E_TEMP_PROFILE: "1",
    ...overrides
  };
  delete env.FINPILOT_TEST_API_KEY;
  return spawnSync(process.execPath, [liveTest], { encoding: "utf8", env });
}

try {
  const skippedPath = path.join(tempRoot, "skipped.json");
  const skipped = runCanary(skippedPath, { FINPILOT_SKIP_AI: "1" });
  assert.strictEqual(skipped.status, 0, skipped.stderr || skipped.stdout);
  const skippedVerdict = JSON.parse(fs.readFileSync(skippedPath, "utf8"));
  assert.strictEqual(skippedVerdict.schema_version, "finpilot-ai-live-verdict-v1");
  assert.strictEqual(skippedVerdict.status, "skipped_no_secret");
  assert.strictEqual(skippedVerdict.evidence.requested, false);

  const failedPath = path.join(tempRoot, "failed.json");
  const failed = runCanary(failedPath, { FINPILOT_SKIP_AI: "0" });
  assert.notStrictEqual(failed.status, 0, "AI canary passed without a test secret");
  const failedVerdict = JSON.parse(fs.readFileSync(failedPath, "utf8"));
  assert.strictEqual(failedVerdict.status, "failed");
  assert.strictEqual(failedVerdict.evidence.requested, true);
  assert(!JSON.stringify(failedVerdict).includes("sk-"), "AI failure verdict leaked a key-shaped value");
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

console.log("AI canary live verdict regression passed");
