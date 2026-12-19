const assert = require("assert");
const planEngine = require("../setup-plan-engine.js");
const reviewEngine = require("../setup-review-engine.js");
const qualityEngine = require("../setup-quality-engine.js");

const NOW = Date.parse("2026-07-24T00:00:00.000Z");
function createWatchingPlan(id, overrides = {}) {
  const symbol = overrides.symbol || "FPT";
  const timeframe = overrides.timeframe || "1D";
  const side = overrides.side || "buyers";
  return planEngine.createSetupPlan({
    id,
    source: "widget",
    evaluationMode: overrides.evaluationMode,
    activationAt: overrides.activationAt,
    expiresAt: overrides.expiresAt,
    battle: {
      state: `${side}_dominant`,
      side,
      label: `${symbol} ${side} setup`,
      observation: "Observed battle state.",
      interpretation: "Wait for deterministic price confirmation.",
      confidence: "medium",
      selected_bar: {
        symbol,
        timeframe,
        timestamp: overrides.anchorTimestamp || "2026-07-23T07:00:00.000Z",
        open: 100,
        high: 104,
        low: 98,
        close: 102
      }
    }
  }, overrides.now || NOW);
}

function transitionPlan(plan, price, capturedAt, evaluatedAt) {
  const result = planEngine.evaluateSetupPlan(plan, {
    symbol: plan.symbol,
    timeframe: plan.timeframe,
    price,
    capturedAt
  }, evaluatedAt);
  assert(result.changed, `${plan.id} did not transition: ${result.reason}`);
  return result.plan;
}

function snapshot(plan, price, capturedAt) {
  return { symbol: plan.symbol, timeframe: plan.timeframe, price, capturedAt };
}

assert.strictEqual(qualityEngine.SCHEMA_VERSION, "finpilot-setup-quality-v1");
assert.strictEqual(qualityEngine.EXPORT_FORMAT, "finpilot_setup_quality");
assert.strictEqual(qualityEngine.MAX_RECORDS, 200);
assert.strictEqual(qualityEngine.DATASET_ASSESSMENT_SCOPE, "dataset_readiness_v1");
assert.deepStrictEqual(qualityEngine.FEEDBACK, {
  USEFUL: "useful",
  NOISY: "noisy",
  WRONG_CONTEXT: "wrong_context"
});
assert.strictEqual(globalThis.FinPilotSetupQualityEngine, qualityEngine, "UMD export differs from CommonJS export");

const watching = createWatchingPlan("quality-buyer");
const initialRecord = qualityEngine.createSetupQualityRecord(
  watching,
  snapshot(watching, 102, NOW),
  NOW
);
assert(initialRecord, "quality record was not created");
assert.strictEqual(initialRecord.id, "quality-quality-buyer");
assert.strictEqual(initialRecord.strategy_version, watching.strategy_version);
assert.strictEqual(initialRecord.input_digest, watching.input_digest);
assert.strictEqual(initialRecord.provenance_origin, "explicit");
assert.strictEqual(initialRecord.initial_plan.status, "watching");
assert.strictEqual(initialRecord.initial_plan.transition, null);
assert.strictEqual(initialRecord.latest_plan_status, "watching");
assert.strictEqual(initialRecord.latest_review_status, null);
assert.strictEqual(initialRecord.evidence.length, 1);
assert.strictEqual(initialRecord.evidence[0].stage, "watching");
assert.strictEqual(initialRecord.feedback, null);
assert.deepStrictEqual(qualityEngine.normalizeSetupQualityRecord(initialRecord), initialRecord);

const terminalSource = transitionPlan(watching, 105, NOW + 1000, NOW + 2000);
const terminalRecord = qualityEngine.createSetupQualityRecord(terminalSource, undefined, NOW + 2000);
assert(terminalRecord, "record could not be reconstructed from a terminal plan");
assert.strictEqual(terminalRecord.initial_plan.status, "watching");
assert.strictEqual(terminalRecord.latest_plan_status, "confirmed");

const maxLengthPlan = createWatchingPlan("p".repeat(128), {
  symbol: "MSN",
  anchorTimestamp: "2026-07-23T07:30:00.000Z"
});
assert(qualityEngine.createSetupQualityRecord(maxLengthPlan, undefined, NOW), "maximum-length plan ID was rejected");

const legacyOptionalRecord = { ...initialRecord };
delete legacyOptionalRecord.evidence;
delete legacyOptionalRecord.feedback;
delete legacyOptionalRecord.feedback_updated_at;
delete legacyOptionalRecord.strategy_version;
delete legacyOptionalRecord.input_digest;
delete legacyOptionalRecord.provenance_origin;
const normalizedLegacyOptional = qualityEngine.normalizeSetupQualityRecord(legacyOptionalRecord);
assert(normalizedLegacyOptional, "optional v1 fields were not backward-compatible");
assert.deepStrictEqual(normalizedLegacyOptional.evidence, []);
assert.strictEqual(normalizedLegacyOptional.feedback, null);
assert.strictEqual(normalizedLegacyOptional.strategy_version, watching.strategy_version);
assert.strictEqual(normalizedLegacyOptional.input_digest, watching.input_digest);
assert.strictEqual(normalizedLegacyOptional.provenance_origin, "legacy_derived");

assert.strictEqual(qualityEngine.createSetupQualityRecord(null, null, NOW), null);
assert.strictEqual(qualityEngine.createSetupQualityRecord(watching, undefined, NOW - 1), null);
assert.strictEqual(qualityEngine.createSetupQualityRecord(watching, { bad: true }, NOW), null);
assert.strictEqual(qualityEngine.normalizeSetupQualityRecord({ ...initialRecord, schema_version: "legacy" }), null);
assert.strictEqual(qualityEngine.normalizeSetupQualityRecord({ ...initialRecord, id: "arbitrary" }), null);
assert.strictEqual(qualityEngine.normalizeSetupQualityRecord({ ...initialRecord, latest_plan_status: "won" }), null);
assert.strictEqual(qualityEngine.normalizeSetupQualityRecord({ ...initialRecord, evidence: {} }), null);

let records = [initialRecord];
records = qualityEngine.appendSetupEvidence(records, {
  plan: terminalSource,
  snapshot: snapshot(terminalSource, 105, NOW + 1000),
  transition: terminalSource.transition,
  stage: "plan_transition"
}, NOW + 2000);
assert.strictEqual(records.length, 1);
assert.strictEqual(records[0].latest_plan_status, "confirmed");
assert.strictEqual(records[0].evidence.length, 2);
assert.strictEqual(records[0].evidence[1].stage, "plan_transition");
const deterministicEvidenceId = records[0].evidence[1].id;

const deduped = qualityEngine.appendSetupEvidence(records, {
  plan: terminalSource,
  snapshot: snapshot(terminalSource, 105, NOW + 1000),
  transition: terminalSource.transition,
  stage: "plan_transition"
}, NOW + 3000);
assert.strictEqual(deduped[0].evidence.length, 2, "duplicate evidence survived append");
assert.strictEqual(deduped[0].evidence[1].id, deterministicEvidenceId, "evidence ID was not deterministic");
records = deduped;

const rejectedWrongSnapshot = qualityEngine.appendSetupEvidence(records, {
  plan: terminalSource,
  snapshot: snapshot(terminalSource, 106, NOW + 1000),
  transition: terminalSource.transition,
  stage: "plan_transition"
}, NOW + 3000);
assert.deepStrictEqual(rejectedWrongSnapshot, records, "transition accepted a mismatched snapshot");
assert.deepStrictEqual(qualityEngine.appendSetupEvidence(records, {
  plan: terminalSource,
  snapshot: snapshot(terminalSource, 105, NOW + 1000),
  stage: "unknown"
}, NOW + 3000), records, "unknown evidence stage changed records");

const review = reviewEngine.createSetupReview(
  terminalSource,
  snapshot(terminalSource, 105, NOW + 1000),
  NOW + 3000
);
assert(review, "review fixture was not created");
records = qualityEngine.appendSetupEvidence(records, {
  plan: terminalSource,
  review,
  snapshot: snapshot(terminalSource, 105, NOW + 1000),
  stage: "review_created"
}, NOW + 3000);
assert.strictEqual(records[0].latest_review_status, "tracking");
assert.strictEqual(records[0].evidence.length, 3);

const followThroughResult = reviewEngine.evaluateSetupReview(review, {
  symbol: review.symbol,
  timeframe: review.timeframe,
  price: review.observation_target.price,
  capturedAt: NOW + 4000
}, NOW + 5000);
assert.strictEqual(followThroughResult.reason, "follow_through");
const finalReview = followThroughResult.review;
records = qualityEngine.appendSetupEvidence(records, {
  plan: terminalSource,
  review: finalReview,
  snapshot: snapshot(terminalSource, finalReview.transition.price, NOW + 4000),
  transition: finalReview.transition,
  stage: "review_transition"
}, NOW + 5000);
assert.strictEqual(records[0].latest_review_status, "follow_through");
assert.strictEqual(records[0].evidence.length, 4);

const stalePlanUpsert = qualityEngine.upsertSetupQualityRecord(records, watching, null, NOW + 6000);
assert.strictEqual(stalePlanUpsert[0].latest_plan_status, "confirmed", "stale watching plan regressed terminal status");
const foreignStrategyPlan = planEngine.normalizeSetupPlan({
  ...watching,
  strategy_version: "setup-coach-v3",
  input_digest: undefined
});
assert(foreignStrategyPlan && foreignStrategyPlan.input_digest !== watching.input_digest);
assert.deepStrictEqual(
  qualityEngine.upsertSetupQualityRecord(records, foreignStrategyPlan, null, NOW + 6000),
  records,
  "quality record accepted a plan from another strategy provenance"
);
const invalidReviewUpsert = qualityEngine.upsertSetupQualityRecord(records, terminalSource, { bad: true }, NOW + 6000);
assert.deepStrictEqual(invalidReviewUpsert, records, "malformed review changed records");

records = qualityEngine.setSetupFeedback(records, watching.id, "useful", NOW + 6000);
assert.strictEqual(records[0].feedback, "useful");
assert.strictEqual(records[0].feedback_updated_at, new Date(NOW + 6000).toISOString());
const unchangedInvalidFeedback = qualityEngine.setSetupFeedback(records, watching.id, "excellent", NOW + 7000);
assert.deepStrictEqual(unchangedInvalidFeedback, records, "invalid feedback changed records");
const staleFeedback = qualityEngine.setSetupFeedback(records, watching.id, "noisy", NOW + 5500);
assert.deepStrictEqual(staleFeedback, records, "stale feedback replaced a newer choice");
records = qualityEngine.setSetupFeedback(records, watching.id, null, NOW + 7000);
assert.strictEqual(records[0].feedback, null);
assert.strictEqual(records[0].feedback_updated_at, new Date(NOW + 7000).toISOString());
assert.deepStrictEqual(
  qualityEngine.setSetupFeedback(records, watching.id, "noisy", NOW + 6500),
  records,
  "feedback older than an explicit clear was accepted"
);
records = qualityEngine.setSetupFeedback(records, watching.id, "useful", NOW + 8000);

const duplicateRecord = {
  ...records[0],
  updated_at: new Date(NOW + 9000).toISOString()
};
const normalizedRecords = qualityEngine.normalizeSetupQualityRecords([
  records[0],
  { bad: true },
  duplicateRecord,
  records[0]
]);
assert.strictEqual(normalizedRecords.length, 1, "invalid or duplicate records survived normalization");
assert.strictEqual(normalizedRecords[0].updated_at, duplicateRecord.updated_at, "newest duplicate was not retained");

let boundedRecords = [qualityEngine.createSetupQualityRecord(watching, undefined, NOW)];
for (let index = 0; index < 40; index += 1) {
  boundedRecords = qualityEngine.appendSetupEvidence(boundedRecords, {
    plan: watching,
    snapshot: snapshot(watching, 100 + index / 10, NOW + index),
    stage: "watching"
  }, NOW + index);
}
assert.strictEqual(boundedRecords[0].evidence.length, 32, "evidence history was not bounded");

const invalidatedWatching = createWatchingPlan("quality-invalidated", {
  symbol: "ACB",
  timeframe: "15",
  anchorTimestamp: "2026-07-23T08:00:00.000Z"
});
const invalidatedPlan = transitionPlan(invalidatedWatching, 100, NOW + 1000, NOW + 2000);
assert.strictEqual(invalidatedPlan.status, "invalidated");
let invalidatedRecords = [qualityEngine.createSetupQualityRecord(invalidatedWatching, undefined, NOW)];
invalidatedRecords = qualityEngine.appendSetupEvidence(invalidatedRecords, {
  plan: invalidatedPlan,
  snapshot: snapshot(invalidatedPlan, 100, NOW + 1000),
  stage: "plan_transition"
}, NOW + 2000);
invalidatedRecords = qualityEngine.setSetupFeedback(invalidatedRecords, invalidatedPlan.id, "noisy", NOW + 3000);

const expiringWatching = createWatchingPlan("quality-expired", {
  symbol: "FPT",
  timeframe: "15",
  anchorTimestamp: "2026-07-23T09:00:00.000Z"
});
const expiryMs = Date.parse(expiringWatching.expires_at);
const expiredPlan = transitionPlan(expiringWatching, 101, expiryMs, expiryMs);
assert.strictEqual(expiredPlan.status, "expired");
let expiredRecords = [qualityEngine.createSetupQualityRecord(expiringWatching, undefined, NOW)];
expiredRecords = qualityEngine.appendSetupEvidence(expiredRecords, {
  plan: expiredPlan,
  snapshot: snapshot(expiredPlan, 101, expiryMs),
  stage: "plan_transition"
}, expiryMs);
expiredRecords = qualityEngine.setSetupFeedback(expiredRecords, expiredPlan.id, "wrong_context", expiryMs + 1);

const openWatching = createWatchingPlan("quality-watching", {
  symbol: "VNM",
  timeframe: "1D",
  anchorTimestamp: "2026-07-23T10:00:00.000Z"
});
const openRecords = [qualityEngine.createSetupQualityRecord(openWatching, undefined, NOW)];
const allRecords = [...records, ...invalidatedRecords, ...expiredRecords, ...openRecords];
const allPlans = [terminalSource, invalidatedPlan, expiredPlan, openWatching];
const summary = qualityEngine.buildSetupQualitySummary(allPlans, [finalReview], allRecords);
assert.deepStrictEqual({
  total: summary.total,
  watching: summary.watching,
  resolved: summary.resolved,
  confirmed: summary.confirmed,
  invalidated: summary.invalidated,
  expired: summary.expired,
  review_count: summary.review_count,
  tracking: summary.tracking,
  follow_through: summary.follow_through,
  failed: summary.failed,
  timed_out: summary.timed_out,
  feedback_count: summary.feedback_count,
  useful: summary.useful,
  noisy: summary.noisy,
  wrong_context: summary.wrong_context,
  evidence_count: summary.evidence_count
}, {
  total: 4,
  watching: 1,
  resolved: 3,
  confirmed: 1,
  invalidated: 1,
  expired: 1,
  review_count: 1,
  tracking: 0,
  follow_through: 1,
  failed: 0,
  timed_out: 0,
  feedback_count: 3,
  useful: 1,
  noisy: 1,
  wrong_context: 1,
  evidence_count: 6
});
assert.strictEqual(summary.confirmation_rate, 0.3333);
assert.strictEqual(summary.follow_through_rate, 1);
assert.strictEqual(summary.resolved_reviews, 1);
assert.strictEqual(summary.useful_rate, 0.3333);
assert.deepStrictEqual(summary.by_symbol.map((item) => item.key), ["ACB", "FPT", "VNM"]);
assert.deepStrictEqual(summary.by_timeframe.map((item) => item.key), ["15", "1D"]);
assert.deepStrictEqual(summary.by_source.map((item) => item.key), ["widget"]);
assert.deepStrictEqual(summary.by_strategy.map((item) => item.key), [planEngine.STRATEGY_VERSION]);
assert.strictEqual(summary.by_symbol.find((item) => item.key === "FPT").total, 2);
assert.strictEqual(summary.by_timeframe.find((item) => item.key === "15").resolved, 2);

const emptySummary = qualityEngine.buildSetupQualitySummary(null, null, null);
assert.strictEqual(emptySummary.total, 0);
assert.strictEqual(emptySummary.confirmation_rate, null);
assert.strictEqual(emptySummary.follow_through_rate, null);
assert.strictEqual(emptySummary.useful_rate, null);
assert.deepStrictEqual(emptySummary.by_symbol, []);
assert.deepStrictEqual(emptySummary.by_timeframe, []);
assert.deepStrictEqual(emptySummary.by_source, []);
assert.deepStrictEqual(emptySummary.by_strategy, []);

const exportPayload = qualityEngine.buildSetupQualityExport(
  [terminalSource],
  [finalReview],
  records,
  NOW + 10000
);
assert(exportPayload, "quality export was not built");
assert.strictEqual(exportPayload.format, "finpilot_setup_quality");
assert.strictEqual(exportPayload.schema_version, qualityEngine.SCHEMA_VERSION);
assert.strictEqual(exportPayload.replay_scope, "transition_status_v1");
assert.strictEqual(exportPayload.exported_at, new Date(NOW + 10000).toISOString());
assert.strictEqual(exportPayload.plans.length, 1);
assert.strictEqual(exportPayload.reviews.length, 1);
assert.strictEqual(exportPayload.quality_records.length, 1);
assert.strictEqual(qualityEngine.buildSetupQualityExport([], [], [], "bad-date"), null);

const replay = qualityEngine.replaySetupQualityExport(exportPayload);
assert.strictEqual(replay.ok, true, JSON.stringify(replay));
assert.strictEqual(replay.scope, "transition_status_v1");
assert.strictEqual(replay.metrics_replayed, false);
assert.strictEqual(replay.total_records, 1);
assert.strictEqual(replay.total_evidence, 4);
assert.strictEqual(replay.matched, 3);
assert.deepStrictEqual(replay.mismatches, []);
assert.deepStrictEqual(replay.errors, []);
assert.strictEqual(replay.results[0].checkpoints.length, 3);

const insufficientAssessment = qualityEngine.assessSetupQualityDataset(exportPayload);
assert.strictEqual(insufficientAssessment.status, "insufficient_data");
assert.strictEqual(insufficientAssessment.profitability_supported, false);
assert.strictEqual(insufficientAssessment.selected_strategy_version, planEngine.STRATEGY_VERSION);
assert(insufficientAssessment.requirements.some((item) => item.key === "records" && !item.pass));

const readyAssessment = qualityEngine.assessSetupQualityDataset(exportPayload, {
  min_records: 1,
  min_resolved_plans: 1,
  min_resolved_reviews: 1,
  min_unique_input_rate: 1,
  min_lifecycle_evidence_rate: 1,
  min_explicit_provenance_rate: 1,
  min_metric_replay_rate: 1,
  min_outcome_coverage_rate: 1,
  min_unique_symbols: 1,
  min_unique_timeframes: 1,
  max_largest_bucket_share: 1
});
assert.strictEqual(readyAssessment.status, "data_quality_ready", JSON.stringify(readyAssessment));
assert.strictEqual(readyAssessment.ready, true);
assert.strictEqual(readyAssessment.coverage.metric_replay_rate, 1);
assert.strictEqual(readyAssessment.counts.metric_replayable_reviews, 1);
assert.deepStrictEqual(readyAssessment.ready_scope, [
  "lifecycle_distribution",
  "resolved_outcome_distribution",
  "observed_snapshot_excursions",
  "feedback_distribution"
]);

const legacyAssessmentPayload = JSON.parse(JSON.stringify(exportPayload));
delete legacyAssessmentPayload.quality_records[0].provenance_origin;
const legacyAssessment = qualityEngine.assessSetupQualityDataset(legacyAssessmentPayload, {
  ...qualityEngine.DEFAULT_DATASET_THRESHOLDS,
  min_records: 1,
  min_resolved_plans: 1,
  min_resolved_reviews: 1,
  min_unique_symbols: 1,
  min_unique_timeframes: 1,
  max_largest_bucket_share: 1
});
assert.strictEqual(legacyAssessment.status, "insufficient_data");
assert.strictEqual(legacyAssessment.coverage.explicit_provenance_rate, 0);

const retainedPlans = [];
const retainedQualityRecords = [];
for (let index = 0; index < 60; index += 1) {
  const plan = createWatchingPlan(`retention-${index}`, {
    now: NOW + 20000 + index,
    anchorTimestamp: new Date(Date.parse("2026-05-01T00:00:00.000Z") + index * 60000).toISOString()
  });
  retainedPlans.push(plan);
  retainedQualityRecords.push(qualityEngine.createSetupQualityRecord(plan, undefined, NOW + 20000 + index));
}
const retentionExport = qualityEngine.buildSetupQualityExport(
  retainedPlans,
  [],
  retainedQualityRecords,
  NOW + 30000
);
assert.strictEqual(retentionExport.plans.length, 60, "plan retention still truncated exports above 50");
assert.strictEqual(retentionExport.quality_records.length, 60, "quality retention lost referential records above 50");
const retentionReplay = qualityEngine.replaySetupQualityExport(retentionExport);
assert.strictEqual(retentionReplay.ok, true, JSON.stringify(retentionReplay));
assert.strictEqual(retentionReplay.total_records, 60);

const barCloseWatching = createWatchingPlan("quality-bar-close", {
  evaluationMode: "bar_close",
  now: NOW + 40000,
  anchorTimestamp: "2026-07-23T11:00:00.000Z"
});
const barCloseSnapshot = {
  symbol: barCloseWatching.symbol,
  timeframe: barCloseWatching.timeframe,
  price: 105,
  capturedAt: NOW + 43000,
  isBarClosed: true,
  barTimestamp: NOW + 42000
};
const barCloseTransition = planEngine.evaluateSetupPlan(
  barCloseWatching,
  barCloseSnapshot,
  NOW + 43000
);
assert.strictEqual(barCloseTransition.reason, "confirmed");
let barCloseRecords = [qualityEngine.createSetupQualityRecord(
  barCloseWatching,
  snapshot(barCloseWatching, 102, NOW + 40000),
  NOW + 40000
)];
barCloseRecords = qualityEngine.appendSetupEvidence(barCloseRecords, {
  plan: barCloseTransition.plan,
  snapshot: barCloseSnapshot,
  transition: barCloseTransition.transition,
  stage: "plan_transition"
}, NOW + 43000);
assert.strictEqual(barCloseRecords[0].evidence[1].market_snapshot.is_bar_closed, true);
assert.strictEqual(
  barCloseRecords[0].evidence[1].market_snapshot.bar_timestamp,
  new Date(NOW + 42000).toISOString()
);
const barCloseExport = qualityEngine.buildSetupQualityExport(
  [barCloseTransition.plan],
  [],
  barCloseRecords,
  NOW + 44000
);
assert.strictEqual(qualityEngine.replaySetupQualityExport(barCloseExport).ok, true);

const sweepWatching = createWatchingPlan("quality-sweep-expiry", {
  expiresAt: NOW + 50000,
  now: NOW + 45000,
  anchorTimestamp: "2026-07-23T12:00:00.000Z"
});
const sweptPlan = planEngine.expireSetupPlan(sweepWatching, NOW + 60000).plan;
let sweptRecords = [qualityEngine.createSetupQualityRecord(sweepWatching, undefined, NOW + 45000)];
sweptRecords = qualityEngine.appendSetupEvidence(sweptRecords, {
  plan: sweptPlan,
  transition: sweptPlan.transition,
  stage: "plan_transition"
}, NOW + 60000);
assert.strictEqual(sweptRecords[0].evidence[0].market_snapshot, null);
const sweptExport = qualityEngine.buildSetupQualityExport([sweptPlan], [], sweptRecords, NOW + 61000);
assert.strictEqual(qualityEngine.replaySetupQualityExport(sweptExport).ok, true);

const tamperedInitialPlan = {
  ...exportPayload.quality_records[0].initial_plan,
  conditions: {
    confirmation: { type: "price_above", price: 1000, label: "tampered" },
    invalidation: { type: "price_below", price: 50, label: "tampered" }
  }
};
const tamperedExport = JSON.parse(JSON.stringify(exportPayload));
tamperedExport.quality_records[0].initial_plan = tamperedInitialPlan;
const replayMismatch = qualityEngine.replaySetupQualityExport(tamperedExport);
assert.strictEqual(replayMismatch.ok, false, "tampered replay unexpectedly passed");
assert.strictEqual(replayMismatch.errors[0].code, "invalid_export_data");
const tamperedAssessment = qualityEngine.assessSetupQualityDataset(tamperedExport);
assert.strictEqual(tamperedAssessment.status, "integrity_failed");
assert.strictEqual(tamperedAssessment.ready, false);

const tamperedPlanExport = JSON.parse(JSON.stringify(exportPayload));
tamperedPlanExport.plans[0].transition.price = 1;
const tamperedPlanReplay = qualityEngine.replaySetupQualityExport(tamperedPlanExport);
assert.strictEqual(tamperedPlanReplay.ok, false, "tampered exported plan transition unexpectedly passed");
assert(tamperedPlanReplay.errors.some((item) => item.code === "exported_plan_transition_mismatch"));

const tamperedReviewExport = JSON.parse(JSON.stringify(exportPayload));
tamperedReviewExport.reviews[0].transition.price = 1;
const tamperedReviewReplay = qualityEngine.replaySetupQualityExport(tamperedReviewExport);
assert.strictEqual(tamperedReviewReplay.ok, false, "tampered exported review transition unexpectedly passed");
assert(
  tamperedReviewReplay.errors.some((item) => ["exported_review_transition_mismatch", "invalid_export_data"].includes(item.code)),
  JSON.stringify(tamperedReviewReplay)
);

const malformedReplay = qualityEngine.replaySetupQualityExport({ format: "wrong" });
assert.strictEqual(malformedReplay.ok, false);
assert.strictEqual(malformedReplay.errors[0].code, "invalid_export");
const malformedData = JSON.parse(JSON.stringify(exportPayload));
malformedData.quality_records[0].evidence[0].market_snapshot.price = "102";
const malformedDataReplay = qualityEngine.replaySetupQualityExport(malformedData);
assert.strictEqual(malformedDataReplay.ok, false);
assert.strictEqual(malformedDataReplay.errors[0].code, "invalid_export_data");

console.log("Setup quality engine regression passed");
