const assert = require("assert");
const planEngine = require("../setup-plan-engine.js");
const reviewEngine = require("../setup-review-engine.js");
const qualityEngine = require("../setup-quality-engine.js");

const BASE_TIME = Date.parse("2026-07-01T00:00:00.000Z");

function createWatchingPlan(index) {
  const now = BASE_TIME + index * 10000;
  return planEngine.createSetupPlan({
    id: `retention-${index}`,
    source: "widget",
    battle: {
      state: "buyer_dominant",
      side: "buyers",
      label: `Retention setup ${index}`,
      observation: "Observed deterministic buyer pressure.",
      interpretation: "Wait for confirmation above the selected bar.",
      confidence: "medium",
      selected_bar: {
        symbol: "FPT",
        timeframe: "1D",
        timestamp: new Date(BASE_TIME - 86400000 + index * 60000).toISOString(),
        open: 100,
        high: 104,
        low: 98,
        close: 102
      }
    }
  }, now);
}

function confirmPlan(plan, index) {
  const evaluatedAt = BASE_TIME + index * 10000 + 2000;
  const result = planEngine.evaluateSetupPlan(plan, {
    symbol: plan.symbol,
    timeframe: plan.timeframe,
    price: 105,
    capturedAt: evaluatedAt - 1000
  }, evaluatedAt);
  assert.strictEqual(result.reason, "confirmed");
  return result.plan;
}

function createTrackingReview(plan, index) {
  const createdAt = BASE_TIME + index * 10000 + 3000;
  return reviewEngine.createSetupReview(plan, {
    symbol: plan.symbol,
    timeframe: plan.timeframe,
    price: plan.transition.price,
    capturedAt: Date.parse(plan.transition.captured_at)
  }, createdAt);
}

function failReview(review, index) {
  const evaluatedAt = BASE_TIME + index * 10000 + 5000;
  const result = reviewEngine.evaluateSetupReview(review, {
    symbol: review.symbol,
    timeframe: review.timeframe,
    price: 100,
    capturedAt: evaluatedAt - 1000
  }, evaluatedAt);
  assert.strictEqual(result.reason, "failed");
  return result.review;
}

const watchingPlans = Array.from({ length: 210 }, (_, index) => createWatchingPlan(index));
const extraWatchingPlans = Array.from({ length: 5 }, (_, index) => createWatchingPlan(300 + index));
const confirmedPlans = watchingPlans.map(confirmPlan);
const normalizedTerminalPlans = planEngine.normalizeSetupPlans(confirmedPlans);
assert.strictEqual(normalizedTerminalPlans.length, 200, "terminal plan retention must stay at 200");
assert.strictEqual(normalizedTerminalPlans[0].id, "retention-209", "newest terminal plan was not retained");
assert(!normalizedTerminalPlans.some((plan) => plan.id === "retention-0"), "oldest terminal plan was not evicted");

const mixedPlans = planEngine.normalizeSetupPlans([
  ...extraWatchingPlans,
  ...confirmedPlans
]);
assert.strictEqual(mixedPlans.length, 200, "mixed plan retention exceeded the bounded store");
for (const active of extraWatchingPlans) {
  assert(mixedPlans.some((plan) => plan.id === active.id && plan.status === "watching"), "active plan was evicted");
}
assert.strictEqual(
  planEngine.normalizeSetupPlans(watchingPlans).length,
  210,
  "active plans must be preserved even when they temporarily exceed the terminal retention cap"
);

const trackingReviews = confirmedPlans.map(createTrackingReview);
const failedReviews = trackingReviews.map(failReview);
const normalizedTerminalReviews = reviewEngine.normalizeSetupReviews(failedReviews);
assert.strictEqual(normalizedTerminalReviews.length, 200, "terminal review retention must stay at 200");
assert(!normalizedTerminalReviews.some((review) => review.plan_id === "retention-0"), "oldest terminal review was not evicted");
assert.strictEqual(
  reviewEngine.normalizeSetupReviews(trackingReviews).length,
  210,
  "tracking reviews must be preserved above the terminal retention cap"
);

const activeQualityRecords = watchingPlans.map((plan, index) => (
  qualityEngine.createSetupQualityRecord(plan, undefined, BASE_TIME + index * 10000)
));
const extraActiveQualityRecords = extraWatchingPlans.map((plan, index) => (
  qualityEngine.createSetupQualityRecord(plan, undefined, BASE_TIME + (300 + index) * 10000)
));
const terminalQualityRecords = confirmedPlans.map((plan, index) => (
  qualityEngine.createSetupQualityRecord(plan, undefined, BASE_TIME + index * 10000 + 2000)
));
const normalizedTerminalRecords = qualityEngine.normalizeSetupQualityRecords(terminalQualityRecords);
assert.strictEqual(normalizedTerminalRecords.length, 200, "terminal quality retention must stay at 200");
assert(!normalizedTerminalRecords.some((record) => record.plan_id === "retention-0"), "oldest terminal quality record was not evicted");
assert.strictEqual(
  qualityEngine.normalizeSetupQualityRecords(activeQualityRecords).length,
  210,
  "active quality records must be preserved above the terminal retention cap"
);

const mixedQuality = qualityEngine.normalizeSetupQualityRecords([
  ...extraActiveQualityRecords,
  ...terminalQualityRecords
]);
assert.strictEqual(mixedQuality.length, 200, "mixed quality retention exceeded the bounded store");
for (const active of extraActiveQualityRecords) {
  assert(mixedQuality.some((record) => record.plan_id === active.plan_id && record.latest_plan_status === "watching"), "active quality record was evicted");
}

console.log("storage retention regression passed");
