const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const planEngine = require("../setup-plan-engine.js");
const qualityEngine = require("../setup-quality-engine.js");

const repoRoot = path.resolve(__dirname, "..");
const cliPath = path.join(repoRoot, "tools", "replay-setup-quality.js");
const now = Date.parse("2026-07-24T00:00:00.000Z");
const plan = planEngine.createSetupPlan({
  id: "cli-quality-plan",
  source: "widget",
  symbol: "FPT",
  timeframe: "1D",
  battle: {
    state: "buyer_dominant",
    side: "buyers",
    label: "CLI quality setup",
    observation: "Observed buyer pressure.",
    interpretation: "Wait for a later closed-bar confirmation.",
    confidence: "medium",
    selected_bar: {
      symbol: "FPT",
      timeframe: "1D",
      timestamp: "2026-07-23T07:00:00.000Z",
      open: 100,
      high: 104,
      low: 98,
      close: 102
    }
  }
}, now);
const record = qualityEngine.createSetupQualityRecord(plan, {
  symbol: plan.symbol,
  price: plan.anchor.close,
  capturedAt: plan.created_at
}, now);
const validExport = qualityEngine.buildSetupQualityExport([plan], [], [record], now + 1000);

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "finpilot-quality-cli-"));
try {
  const validPath = path.join(tempRoot, "valid.json");
  fs.writeFileSync(validPath, JSON.stringify(validExport));
  const valid = spawnSync(process.execPath, [cliPath, validPath], { encoding: "utf8" });
  assert.strictEqual(valid.status, 2, valid.stderr || valid.stdout);
  const validResult = JSON.parse(valid.stdout);
  assert.strictEqual(validResult.replay.ok, true);
  assert.strictEqual(validResult.readiness.status, "insufficient_data");

  const invalidPath = path.join(tempRoot, "invalid.json");
  fs.writeFileSync(invalidPath, JSON.stringify({ format: "wrong" }));
  const invalid = spawnSync(process.execPath, [cliPath, invalidPath], { encoding: "utf8" });
  assert.strictEqual(invalid.status, 1, invalid.stderr || invalid.stdout);
  assert.strictEqual(JSON.parse(invalid.stdout).readiness.status, "integrity_failed");
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

console.log("Setup quality CLI regression passed");
