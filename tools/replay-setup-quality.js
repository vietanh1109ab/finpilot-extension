const fs = require("fs");
const path = require("path");
const qualityEngine = require("../setup-quality-engine.js");

function main() {
  const inputPath = String(process.argv[2] || "").trim();
  if (!inputPath) {
    throw new Error("Usage: node tools/replay-setup-quality.js <finpilot-setup-quality.json>");
  }
  const resolvedPath = path.resolve(inputPath);
  const payload = JSON.parse(fs.readFileSync(resolvedPath, "utf8"));
  const replay = qualityEngine.replaySetupQualityExport(payload);
  const readiness = qualityEngine.assessSetupQualityDataset(payload);
  const summary = qualityEngine.buildSetupQualitySummary(
    payload.plans,
    payload.reviews,
    payload.quality_records
  );
  const result = {
    ok: Boolean(replay.ok),
    file: resolvedPath,
    summary,
    readiness,
    replay
  };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!replay.ok || readiness.status === "integrity_failed") {
    process.exitCode = 1;
  } else if (readiness.status === "insufficient_data") {
    process.exitCode = 2;
  }
}

try {
  main();
} catch (error) {
  console.error(error?.message || error);
  process.exit(1);
}
