"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const alertPolicy = require("../alert-policy.js");
const candleDataEngine = require("../candle-data-engine.js");
const setupPlanEngine = require("../setup-plan-engine.js");
const setupReviewEngine = require("../setup-review-engine.js");
const setupQualityEngine = require("../setup-quality-engine.js");
const privacyEngine = require("../privacy-engine.js");
const source = fs.readFileSync(path.resolve(__dirname, "..", "background.js"), "utf8");
const createdAt = Date.parse("2026-07-29T02:00:00.000Z");
const clone = (value) => value === undefined ? undefined : structuredClone(value);
const noopListener = { addListener() {} };

let fetchCount = 0;
let responseBars = [];
let fetchError = null;
const store = {};

function createPlan(id, expiresAt, timeframe = "5") {
  const plan = setupPlanEngine.createSetupPlan({
    id,
    source: "widget",
    symbol: "FPT",
    timeframe,
    evaluationMode: "bar_close",
    expiresAt,
    selected: {
      symbol: "FPT",
      timeframe,
      timestamp: "2026-07-29T01:55:00.000Z",
      open: 100,
      high: 104,
      low: 98,
      close: 102
    },
    battle: {
      state: "buyer_dominant",
      side: "buyers",
      label: "Buyers hold",
      observation: "Close near high.",
      interpretation: "Replay every closed bar.",
      confidence: "medium",
      confirmation: { type: "price_above", price: 104, label: "Above 104" },
      invalidation: { type: "price_below", price: 101, label: "Below 101" }
    }
  }, createdAt);
  assert(plan, `setup fixture ${id} is invalid`);
  return plan;
}

function candle(timestamp, close) {
  return {
    timestamp,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1000
  };
}

function createReviewFixture(id, planExpiresAt, reviewCreatedAt) {
  const plan = createPlan(id, planExpiresAt);
  const confirmationSnapshot = {
    symbol: plan.symbol,
    timeframe: plan.timeframe,
    price: 105,
    capturedAt: Date.parse("2026-07-29T02:01:00.000Z"),
    isBarClosed: true,
    barTimestamp: "2026-07-29T02:00:01.000Z"
  };
  const confirmation = setupPlanEngine.evaluateSetupPlan(
    plan,
    confirmationSnapshot,
    confirmationSnapshot.capturedAt
  );
  const review = setupReviewEngine.createSetupReview(
    confirmation.plan,
    confirmationSnapshot,
    Date.parse(reviewCreatedAt)
  );
  assert(confirmation.plan?.status === "confirmed" && review, `review fixture ${id} is invalid`);
  return { plan: confirmation.plan, review };
}

function resetFixture(plan, bars, reviews = []) {
  responseBars = bars;
  fetchError = null;
  fetchCount = 0;
  const qualityRecord = setupQualityEngine.createSetupQualityRecord(plan, {
    symbol: plan.symbol,
    timeframe: plan.timeframe,
    price: plan.anchor.close,
    capturedAt: plan.created_at
  }, createdAt);
  Object.assign(store, {
    finpilotSetupPlans: [plan],
    finpilotSetupReviews: reviews,
    finpilotSetupQualityRecords: qualityRecord ? [qualityRecord] : [],
    finpilotAlertHistory: [],
    finpilotAlertSettings: { emailEnabled: false },
    finpilotAlertEmailStatuses: {},
    finpilotSsiHistoryCache: {}
  });
}

const sandbox = {
  console,
  AbortController,
  URL,
  TextDecoder,
  Intl,
  setTimeout,
  clearTimeout,
  FinPilotAlertPolicy: alertPolicy,
  FinPilotCandleDataEngine: candleDataEngine,
  FinPilotSetupPlanEngine: setupPlanEngine,
  FinPilotSetupReviewEngine: setupReviewEngine,
  FinPilotSetupQualityEngine: setupQualityEngine,
  FinPilotPrivacyEngine: privacyEngine,
  fetch: async () => {
    fetchCount += 1;
    if (fetchError) {
      throw fetchError;
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          t: responseBars.map((bar) => Date.parse(bar.timestamp) / 1000),
          o: responseBars.map((bar) => bar.open),
          h: responseBars.map((bar) => bar.high),
          l: responseBars.map((bar) => bar.low),
          c: responseBars.map((bar) => bar.close),
          v: responseBars.map((bar) => bar.volume)
        }
      })
    };
  },
  chrome: {
    runtime: { onMessage: noopListener, onConnect: noopListener, onStartup: noopListener, onInstalled: noopListener },
    alarms: { onAlarm: noopListener, create() {} },
    storage: {
      onChanged: noopListener,
      local: {
        get: async (keys) => {
          const names = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(names.map((key) => [key, clone(store[key])]));
        },
        set: async (values) => Object.assign(store, clone(values))
      }
    }
  }
};

vm.createContext(sandbox);
vm.runInContext(source, sandbox, { filename: "background.js" });

async function testDowntimeReplaysFirstConfirmation() {
  const plan = createPlan("downtime-confirmation", "2026-07-29T02:20:00.000Z");
  resetFixture(plan, [
    candle("2026-07-29T02:05:00.000Z", 103),
    candle("2026-07-29T02:10:00.000Z", 105),
    candle("2026-07-29T02:15:00.000Z", 100)
  ]);
  const result = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:30:00.000Z"));
  const saved = store.finpilotSetupPlans[0];
  assert.strictEqual(result.evaluatedPlans, 1, "expired-at-sweep plan did not replay its closed bars");
  assert.strictEqual(saved.status, "confirmed", "later invalidation overrode the first confirmation hit");
  assert.strictEqual(saved.transition.bar_timestamp, "2026-07-29T02:10:00.000Z");
  assert.strictEqual(store.finpilotSetupReviews.length, 1, "confirmed replay did not create a review");
  assert.strictEqual(store.finpilotSetupReviews[0].status, "failed", "review did not replay candles after historical confirmation");
  assert.strictEqual(store.finpilotSetupReviews[0].transition.captured_at, "2026-07-29T02:20:00.000Z");
  assert.strictEqual(store.finpilotAlertHistory.length, 2, "plan and review transitions did not persist both alerts");
  assert.strictEqual(fetchCount, 2, "plan and post-confirmation review windows should each fetch their exact cutoff");
}

async function testFirstInvalidationWins() {
  const plan = createPlan("downtime-invalidation", "2026-07-29T02:20:00.000Z");
  resetFixture(plan, [
    candle("2026-07-29T02:05:00.000Z", 100),
    candle("2026-07-29T02:10:00.000Z", 105)
  ]);
  const result = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:30:00.000Z"));
  const saved = store.finpilotSetupPlans[0];
  assert.strictEqual(result.evaluatedPlans, 1);
  assert.strictEqual(saved.status, "invalidated", "later confirmation overrode the first invalidation hit");
  assert.strictEqual(saved.transition.bar_timestamp, "2026-07-29T02:05:00.000Z");
  assert.strictEqual(store.finpilotSetupReviews.length, 0, "invalidated replay unexpectedly created a review");
}

async function testBarAfterExpiryIsIgnored() {
  const plan = createPlan("post-expiry-bar", "2026-07-29T02:15:00.000Z");
  resetFixture(plan, [
    candle("2026-07-29T02:05:00.000Z", 103),
    candle("2026-07-29T02:15:00.000Z", 105)
  ]);
  const result = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:30:00.000Z"));
  const saved = store.finpilotSetupPlans[0];
  assert.strictEqual(result.expiredPlans, 1);
  assert.strictEqual(result.evaluatedPlans, 0);
  assert.strictEqual(saved.status, "expired", "bar closing after expires_at changed the setup");
  assert.strictEqual(saved.transition.price, null, "post-expiry bar leaked into the expiry transition");
}

async function testAlreadyExpiredWithoutHit() {
  const plan = createPlan("expired-no-hit", "2026-07-29T02:15:00.000Z");
  resetFixture(plan, [candle("2026-07-29T02:05:00.000Z", 103)]);
  const result = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:30:00.000Z"));
  const saved = store.finpilotSetupPlans[0];
  assert.strictEqual(result.expiredPlans, 1, "already-expired no-hit setup was not expired");
  assert.strictEqual(result.evaluatedPlans, 0);
  assert.strictEqual(saved.status, "expired");
  assert.strictEqual(saved.transition.occurred_at, "2026-07-29T02:15:00.000Z");
}

async function testReviewDowntimeStopsAtFirstTransition() {
  const fixture = createReviewFixture(
    "review-first-transition",
    "2026-07-29T02:28:00.000Z",
    "2026-07-29T02:02:00.000Z"
  );
  resetFixture(fixture.plan, [
    candle("2026-07-29T02:02:00.000Z", 108),
    candle("2026-07-29T02:07:00.000Z", 110),
    candle("2026-07-29T02:12:00.000Z", 100)
  ], [fixture.review]);
  const result = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:40:00.000Z"));
  const saved = store.finpilotSetupReviews[0];
  assert.strictEqual(result.evaluatedReviews, 1);
  assert.strictEqual(result.timedOutReviews, 0);
  assert.strictEqual(saved.status, "follow_through", "later failure overrode the first review transition");
  assert.strictEqual(saved.transition.captured_at, "2026-07-29T02:10:00.000Z");
  assert.strictEqual(saved.transition.price, 110);
  assert.strictEqual(saved.best_price, 110, "review replay did not accumulate MFE before transition");
  assert.strictEqual(saved.worst_price, 105, "review replay consumed a candle after the first transition");
}

async function testReviewDowntimeAccumulatesMetricsBeforeTimeout() {
  const fixture = createReviewFixture(
    "review-timeout-metrics",
    "2026-07-29T02:18:00.000Z",
    "2026-07-29T02:02:00.000Z"
  );
  resetFixture(fixture.plan, [
    candle("2026-07-29T02:02:00.000Z", 108),
    candle("2026-07-29T02:07:00.000Z", 102),
    candle("2026-07-29T02:22:00.000Z", 110)
  ], [fixture.review]);
  const result = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:30:00.000Z"));
  const saved = store.finpilotSetupReviews[0];
  assert.strictEqual(result.evaluatedReviews, 0);
  assert.strictEqual(result.timedOutReviews, 1);
  assert.strictEqual(saved.status, "timed_out");
  assert.strictEqual(saved.transition.occurred_at, "2026-07-29T02:20:00.000Z");
  assert.strictEqual(saved.transition.captured_at, "2026-07-29T02:10:00.000Z");
  assert.strictEqual(saved.best_price, 108, "review replay lost the historical MFE");
  assert.strictEqual(saved.worst_price, 102, "review replay lost the historical MAE");
}

async function testLifecycleReplayIsNotLimitedToUiHistory() {
  const plan = createPlan("full-lifecycle-history", "2026-07-29T08:00:00.000Z", "1");
  const start = Date.parse("2026-07-29T02:00:00.000Z");
  const bars = Array.from({ length: 260 }, (_, index) => candle(
    new Date(start + index * 60 * 1000).toISOString(),
    index === 10 ? 105 : 103
  ));
  resetFixture(plan, bars);
  const result = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T06:30:00.000Z"));
  assert.strictEqual(result.evaluatedPlans, 1, "lifecycle replay missed a first-hit outside the 220-bar UI window");
  assert.strictEqual(store.finpilotSetupPlans[0].status, "confirmed");
  assert.strictEqual(store.finpilotSetupPlans[0].transition.bar_timestamp, "2026-07-29T02:10:00.000Z");
}

async function testMissingReviewPersistsWithoutAnotherTransition() {
  const fixture = createReviewFixture(
    "missing-review-persistence",
    "2026-07-29T02:28:00.000Z",
    "2026-07-29T02:02:00.000Z"
  );
  resetFixture(fixture.plan, [candle("2026-07-29T02:02:00.000Z", 105)]);
  const sweepAt = Date.parse("2026-07-29T02:10:00.000Z");
  const result = await sandbox.sweepSetupLifecycle(sweepAt);
  assert.strictEqual(result.changed, true, "new review was dropped by the nothing_due shortcut");
  assert.strictEqual(result.createdReviews, 1);
  assert.strictEqual(store.finpilotSetupReviews.length, 1, "confirmed plan review was not persisted");
  assert.strictEqual(store.finpilotSetupReviews[0].plan_id, fixture.plan.id);
  assert.strictEqual(store.finpilotSetupReviews[0].created_at, "2026-07-29T02:01:00.000Z", "recovered review shifted its observation window to the recovery sweep");
  assert.strictEqual(store.finpilotSetupReviews[0].expires_at, "2026-07-29T02:29:00.000Z");
}

async function testReviewAlertMatchesTerminalStatus() {
  const transitions = {
    follow_through: { condition: { type: "price_above", price: 110 }, severity: "strong" },
    failed: { condition: { type: "price_below", price: 101 }, severity: "attention" },
    timed_out: { condition: null, severity: "attention" }
  };
  for (const [status, expected] of Object.entries(transitions)) {
    const alert = sandbox.buildSetupReviewLifecycleAlert({
      symbol: "FPT",
      timeframe: "5",
      plan_id: `alert-${status}`,
      status,
      mfe_percent: 1,
      mae_percent: 0.5
    }, {
      event_id: `event-${status}`,
      occurred_at: "2026-07-29T02:10:00.000Z",
      captured_at: "2026-07-29T02:10:00.000Z",
      price: 105,
      snapshot_source: status === "timed_out" ? "last_known" : "spot",
      condition: expected.condition
    });
    assert.strictEqual(alert.signal_type, `setup_review_${status}`);
    assert.strictEqual(alert.triggered_rules[0].type, `setup_review_${status}`);
    assert.strictEqual(alert.severity, expected.severity);
  }
}

async function testLaterTimeoutUsesPersistedMetricProvenance() {
  const fixture = createReviewFixture(
    "review-persisted-provenance",
    "2026-07-29T02:18:00.000Z",
    "2026-07-29T02:02:00.000Z"
  );
  const observed = candle("2026-07-29T02:07:00.000Z", 108);
  resetFixture(fixture.plan, [observed], [fixture.review]);
  const first = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:15:00.000Z"));
  assert.strictEqual(first.evaluatedReviews, 1, "first sweep did not persist review metrics");
  assert.strictEqual(store.finpilotSetupReviews[0].status, "tracking");

  responseBars = [observed];
  const second = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:30:00.000Z"));
  const saved = store.finpilotSetupReviews[0];
  assert.strictEqual(second.timedOutReviews, 1);
  assert.strictEqual(saved.transition.snapshot_source, "last_known");
  assert.strictEqual(saved.transition.price, 108, "timeout lost the persisted last-known price");
  assert.strictEqual(saved.transition.captured_at, "2026-07-29T02:10:00.000Z");
}

async function testRadarOffParksLifecycle() {
  const plan = createPlan("radar-off-plan", "2026-07-29T02:20:00.000Z");
  resetFixture(plan, [candle("2026-07-29T02:10:00.000Z", 105)]);
  store.finpilotAlertSettings = { enabled: false, emailEnabled: false };
  const healthBefore = clone(store.finpilotSetupLifecycleHealth);

  const parked = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:30:00.000Z"));
  assert.strictEqual(parked.changed, false, "radar-off sweep reported a lifecycle change");
  assert.strictEqual(parked.reason, "radar_disabled", "radar-off sweep did not report why it parked");
  assert.strictEqual(store.finpilotSetupPlans[0].status, "watching", "radar-off sweep still moved the plan");
  assert.strictEqual(fetchCount, 0, "radar-off sweep still fetched SSI history");
  assert.strictEqual((store.finpilotAlertHistory || []).length, 0, "radar-off sweep still wrote alerts");
  assert.deepStrictEqual(clone(store.finpilotSetupLifecycleHealth), healthBefore, "radar-off sweep overwrote lifecycle health");

  store.finpilotAlertSettings = { enabled: true, emailEnabled: false };
  const resumed = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:30:00.000Z"));
  assert.strictEqual(resumed.evaluatedPlans, 1, "lifecycle did not resume after radar was re-enabled");
  assert.strictEqual(store.finpilotSetupPlans[0].status, "confirmed", "resumed sweep did not replay the missed bar");
}

async function testDataOutageDefersLifecycleTransitions() {
  const plan = createPlan("ssi-outage-plan", "2026-07-29T02:15:00.000Z");
  resetFixture(plan, []);
  fetchError = new Error("SSI unavailable");
  const planResult = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:30:00.000Z"));
  assert.strictEqual(planResult.changed, false);
  assert.strictEqual(planResult.reason, "data_unavailable");
  assert.strictEqual(planResult.deferredPlansDueToData, 1);
  assert.strictEqual(store.finpilotSetupPlans[0].status, "watching", "SSI outage falsely expired the setup");
  assert.strictEqual(store.finpilotSetupLifecycleHealth.status, "degraded", "SSI outage did not persist degraded lifecycle health");
  assert.strictEqual(store.finpilotSetupLifecycleHealth.reason, "data_unavailable");
  assert.strictEqual(store.finpilotSetupLifecycleHealth.deferred_plans, 1);
  assert.strictEqual(store.finpilotSetupLifecycleHealth.deferred_reviews, 0);

  const fixture = createReviewFixture(
    "ssi-outage-review",
    "2026-07-29T02:08:00.000Z",
    "2026-07-29T02:02:00.000Z"
  );
  resetFixture(fixture.plan, [], [fixture.review]);
  fetchError = new Error("SSI unavailable");
  const reviewResult = await sandbox.sweepSetupLifecycle(Date.parse("2026-07-29T02:30:00.000Z"));
  assert.strictEqual(reviewResult.reason, "data_unavailable");
  assert.strictEqual(reviewResult.deferredReviewsDueToData, 1);
  assert.strictEqual(store.finpilotSetupReviews[0].status, "tracking", "SSI outage falsely timed out the review");
  assert.strictEqual(store.finpilotSetupLifecycleHealth.status, "degraded");
  assert.strictEqual(store.finpilotSetupLifecycleHealth.deferred_plans, 0);
  assert.strictEqual(store.finpilotSetupLifecycleHealth.deferred_reviews, 1);
}

async function main() {
  await testDowntimeReplaysFirstConfirmation();
  await testFirstInvalidationWins();
  await testBarAfterExpiryIsIgnored();
  await testAlreadyExpiredWithoutHit();
  await testReviewDowntimeStopsAtFirstTransition();
  await testReviewDowntimeAccumulatesMetricsBeforeTimeout();
  await testLifecycleReplayIsNotLimitedToUiHistory();
  await testMissingReviewPersistsWithoutAnotherTransition();
  await testReviewAlertMatchesTerminalStatus();
  await testLaterTimeoutUsesPersistedMetricProvenance();
  await testRadarOffParksLifecycle();
  await testDataOutageDefersLifecycleTransitions();
  console.log("Background setup evaluation regression passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
