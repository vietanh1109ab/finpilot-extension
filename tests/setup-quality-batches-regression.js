const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const planEngine = require("../setup-plan-engine.js");
const qualityEngine = require("../setup-quality-engine.js");
const reviewEngine = require("../setup-review-engine.js");
const batchAudit = require("../tools/audit-setup-quality-batches.js");

const NOW = Date.parse("2026-07-24T00:00:00.000Z");
const watchingPlan = planEngine.createSetupPlan({
  id: "batch-quality-plan",
  source: "widget",
  symbol: "FPT",
  timeframe: "1D",
  battle: {
    state: "buyer_dominant",
    side: "buyers",
    label: "Batch audit setup",
    observation: "Observed buyer pressure.",
    interpretation: "Wait for deterministic confirmation.",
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
}, NOW);
const confirmationSnapshot = { symbol: "FPT", timeframe: "1D", price: 105, capturedAt: NOW + 1000 };
const confirmedPlan = planEngine.evaluateSetupPlan(watchingPlan, confirmationSnapshot, NOW + 2000).plan;
const trackingReview = reviewEngine.createSetupReview(confirmedPlan, confirmationSnapshot, NOW + 2000);

let records = [qualityEngine.createSetupQualityRecord(watchingPlan, {
  symbol: "FPT",
  timeframe: "1D",
  price: watchingPlan.anchor.close,
  capturedAt: watchingPlan.created_at
}, NOW)];
records = qualityEngine.appendSetupEvidence(records, {
  plan: confirmedPlan,
  snapshot: confirmationSnapshot,
  transition: confirmedPlan.transition,
  stage: "plan_transition"
}, NOW + 2000);
records = qualityEngine.appendSetupEvidence(records, {
  plan: confirmedPlan,
  review: trackingReview,
  snapshot: confirmationSnapshot,
  transition: null,
  stage: "review_created"
}, NOW + 2000);

const favorable = reviewEngine.evaluateSetupReview(trackingReview, {
  symbol: "FPT",
  timeframe: "1D",
  price: 107,
  capturedAt: NOW + 3000
}, NOW + 4000).review;
const favorableRecords = qualityEngine.upsertSetupQualityRecord(records, confirmedPlan, favorable, NOW + 4000);
const firstExport = qualityEngine.buildSetupQualityExport([confirmedPlan], [favorable], favorableRecords, NOW + 5000);

const newerFavorable = reviewEngine.evaluateSetupReview(favorable, {
  symbol: "FPT",
  timeframe: "1D",
  price: 108,
  capturedAt: NOW + 5000
}, NOW + 6000).review;
const newerRecords = qualityEngine.upsertSetupQualityRecord(favorableRecords, confirmedPlan, newerFavorable, NOW + 6000);
const secondExport = qualityEngine.buildSetupQualityExport([confirmedPlan], [newerFavorable], newerRecords, NOW + 7000);

const regressedReview = reviewEngine.normalizeSetupReview({
  ...newerFavorable,
  updated_at: new Date(NOW + 7000).toISOString(),
  best_price: trackingReview.best_price,
  mfe_percent: trackingReview.mfe_percent,
  metric_provenance: trackingReview.metric_provenance
});
assert(regressedReview, "coherent but regressed review fixture is invalid");
const regressedRecords = qualityEngine.upsertSetupQualityRecord(newerRecords, confirmedPlan, regressedReview, NOW + 7000);
const regressedExport = qualityEngine.buildSetupQualityExport([confirmedPlan], [regressedReview], regressedRecords, NOW + 8000);
assert.strictEqual(qualityEngine.replaySetupQualityExport(regressedExport).ok, true, "regressed fixture must pass per-file replay");

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "finpilot-quality-batches-"));
try {
  const firstPath = path.join(tempRoot, "first.json");
  const secondPath = path.join(tempRoot, "second.json");
  const regressedPath = path.join(tempRoot, "regressed.json");
  const ledgerPath = path.join(tempRoot, "ledger.json");
  fs.writeFileSync(firstPath, JSON.stringify(firstExport, null, 2));
  fs.writeFileSync(secondPath, JSON.stringify(secondExport, null, 2));
  fs.writeFileSync(regressedPath, JSON.stringify(regressedExport, null, 2));

  const merged = batchAudit.auditFiles([firstPath, secondPath]);
  assert.strictEqual(merged.ok, true);
  assert.strictEqual(merged.scope, "cross_export_integrity_v1");
  assert.strictEqual(merged.profitability_supported, false);
  assert.strictEqual(merged.input_record_count, 2);
  assert.strictEqual(merged.unique_record_count, 1);
  assert.strictEqual(merged.duplicate_count, 1);
  assert.strictEqual(merged.records[0].selected_file, secondPath);
  assert.strictEqual(merged.summary.by_strategy[0].key, planEngine.STRATEGY_VERSION);

  assert.throws(
    () => batchAudit.auditFiles([secondPath, regressedPath]),
    (error) => error?.code === "duplicate_review_divergence",
    "cross-export metric regression was accepted"
  );

  const written = batchAudit.run(["--write-ledger", ledgerPath, firstPath, secondPath]);
  assert.strictEqual(written.ledger.written, ledgerPath);
  const verified = batchAudit.run(["--verify-ledger", ledgerPath]);
  assert.strictEqual(verified.ledger.verified, ledgerPath);

  fs.appendFileSync(secondPath, "\n");
  assert.throws(
    () => batchAudit.run(["--verify-ledger", ledgerPath]),
    (error) => error?.code === "ledger_mismatch",
    "ledger verification accepted modified export bytes"
  );
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

console.log("Setup quality batch audit regression passed");
