const assert = require("assert");
const planEngine = require("../setup-plan-engine.js");
const reviewEngine = require("../setup-review-engine.js");

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const NOW = Date.parse("2026-07-24T00:00:00.000Z");

function selected(overrides = {}) {
  return {
    symbol: "FPT",
    timeframe: "1D",
    timestamp: "2026-07-23T07:00:00.000Z",
    open: 100,
    high: 104,
    low: 98,
    close: 102,
    ...overrides
  };
}

function battle(side, overrides = {}) {
  return {
    state: side === "buyers" ? "buyer_dominant" : side === "sellers" ? "seller_dominant" : "contested",
    side,
    label: `${side} setup`,
    observation: "Observed OHLCV battle state.",
    interpretation: "Interpretation remains conditional.",
    confidence: "medium",
    selected_bar: selected(),
    ...overrides
  };
}

function watchingPlan(side, id, overrides = {}, now = NOW) {
  const setupBattle = battle(side);
  setupBattle.selected_bar = selected({
    symbol: overrides.symbol || "FPT",
    timeframe: overrides.timeframe || "1D",
    timestamp: overrides.anchorTimestamp || "2026-07-23T07:00:00.000Z"
  });
  return planEngine.createSetupPlan({
    battle: setupBattle,
    id,
    source: "widget"
  }, now);
}

function confirmedPlan(side, id, price, overrides = {}) {
  const plan = watchingPlan(side, id, overrides);
  const result = planEngine.evaluateSetupPlan(plan, {
    symbol: overrides.symbol || "FPT",
    timeframe: overrides.timeframe || "1D",
    price,
    capturedAt: NOW + 1000
  }, NOW + 2000);
  assert.strictEqual(result.reason, "confirmed", `${id} was not confirmed`);
  return result.plan;
}

function createReview(plan, now = NOW + 3000) {
  return reviewEngine.createSetupReview(plan, {
    symbol: plan.symbol,
    timeframe: plan.timeframe,
    price: plan.transition.price,
    capturedAt: Date.parse(plan.transition.captured_at)
  }, now);
}

assert.strictEqual(reviewEngine.SCHEMA_VERSION, "finpilot-setup-review-v1");
assert.deepStrictEqual(reviewEngine.REVIEW_STATUS, {
  TRACKING: "tracking",
  FOLLOW_THROUGH: "follow_through",
  FAILED: "failed",
  TIMED_OUT: "timed_out"
});
assert.strictEqual(reviewEngine.MAX_STORED_REVIEWS, 200);
assert.strictEqual(reviewEngine.METRIC_PROVENANCE_SCHEMA_VERSION, "finpilot-metric-provenance-v1");
assert.strictEqual(globalThis.FinPilotSetupReviewEngine, reviewEngine, "UMD global export differs from module.exports");

const buyerPlan = confirmedPlan("buyers", "buyer-plan", 105);
const buyerReview = createReview(buyerPlan);
assert(buyerReview, "buyer review was not created");
assert.strictEqual(buyerReview.plan_id, buyerPlan.id);
assert.strictEqual(buyerReview.symbol, "FPT");
assert.strictEqual(buyerReview.timeframe, "1D");
assert.strictEqual(buyerReview.direction, "buyers");
assert.strictEqual(buyerReview.status, "tracking");
assert.strictEqual(buyerReview.reference_price, 105);
assert.deepStrictEqual(buyerReview.observation_target, { type: "price_above", price: 109 });
assert.deepStrictEqual(buyerReview.failure_condition, { type: "price_below", price: 101 });
assert.strictEqual(buyerReview.best_price, 105);
assert.strictEqual(buyerReview.worst_price, 105);
assert.strictEqual(buyerReview.mfe_percent, 0);
assert.strictEqual(buyerReview.mae_percent, 0);
assert.strictEqual(buyerReview.metric_provenance.checkpoint_count, 1);
assert.strictEqual(buyerReview.metric_provenance.first_snapshot.price, buyerReview.reference_price);
assert.deepStrictEqual(buyerReview.metric_provenance.best_snapshot, buyerReview.metric_provenance.first_snapshot);
assert.strictEqual(buyerReview.transition, null);
assert.strictEqual(Date.parse(buyerReview.expires_at) - Date.parse(buyerReview.created_at), 14 * DAY_MS);

const sellerPlan = confirmedPlan("sellers", "seller-plan", 97);
const sellerReview = createReview(sellerPlan);
assert.strictEqual(sellerReview.direction, "sellers");
assert.strictEqual(sellerReview.reference_price, 97);
assert.deepStrictEqual(sellerReview.observation_target, { type: "price_below", price: 93 });
assert.deepStrictEqual(sellerReview.failure_condition, { type: "price_above", price: 101 });

const extremeRiskPlan = planEngine.createSetupPlan({
  id: "extreme-risk-plan",
  source: "widget",
  battle: battle("sellers", {
    confirmation: { type: "price_below", price: 98 },
    invalidation: { type: "price_above", price: 1000 }
  })
}, NOW);
const extremeRiskConfirmed = planEngine.evaluateSetupPlan(extremeRiskPlan, {
  symbol: "FPT",
  timeframe: "1D",
  price: 97,
  capturedAt: NOW + 1000
}, NOW + 2000).plan;
const extremeRiskReview = createReview(extremeRiskConfirmed);
assert.deepStrictEqual(
  extremeRiskReview.observation_target,
  { type: "price_below", price: 94 },
  "non-positive 1R target did not fall back to half the anchor range"
);
assert.deepStrictEqual(extremeRiskReview.failure_condition, { type: "price_above", price: 1000 });

const balancedUpperPlan = confirmedPlan("balanced", "balanced-upper", 105);
const balancedUpperReview = createReview(balancedUpperPlan);
assert.strictEqual(balancedUpperReview.direction, "buyers", "upper balanced breakout did not infer buyers");
assert.deepStrictEqual(
  balancedUpperReview.observation_target,
  { type: "price_above", price: 108 },
  "balanced target must use half the anchor range"
);
assert.deepStrictEqual(balancedUpperReview.failure_condition, { type: "price_below", price: 104 });

const balancedLowerPlan = confirmedPlan("balanced", "balanced-lower", 97);
const balancedLowerReview = createReview(balancedLowerPlan);
assert.strictEqual(balancedLowerReview.direction, "sellers", "lower balanced breakout did not infer sellers");
assert.deepStrictEqual(balancedLowerReview.observation_target, { type: "price_below", price: 94 });
assert.deepStrictEqual(balancedLowerReview.failure_condition, { type: "price_above", price: 98 });

const unconfirmedPlan = watchingPlan("buyers", "unconfirmed-plan");
assert.strictEqual(reviewEngine.createSetupReview(unconfirmedPlan, {
  symbol: "FPT",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW + 1000
}, NOW + 3000), null, "an unconfirmed setup created a review");
assert.strictEqual(reviewEngine.createSetupReview(buyerPlan, {
  symbol: "ACB",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW + 1000
}, NOW + 3000), null, "symbol mismatch was accepted at creation");
assert.strictEqual(reviewEngine.createSetupReview(buyerPlan, {
  symbol: "FPT",
  timeframe: "1D",
  price: "105",
  capturedAt: NOW + 1000
}, NOW + 3000), null, "numeric string was accepted at creation");
assert.strictEqual(reviewEngine.createSetupReview(buyerPlan, {
  symbol: "FPT",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW
}, NOW + 3000), null, "snapshot before confirmation was accepted at creation");
assert.strictEqual(reviewEngine.createSetupReview(buyerPlan, {
  symbol: "FPT",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW + 4000
}, NOW + 3000), null, "future snapshot was accepted at creation");
assert.strictEqual(reviewEngine.createSetupReview(buyerPlan, {
  symbol: "FPT",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW + 1000
}, NOW), null, "review was created before the confirmation transition");
assert.strictEqual(reviewEngine.createSetupReview(buyerPlan, {
  symbol: "FPT",
  timeframe: "5",
  price: 105,
  capturedAt: NOW + 1000
}, NOW + 3000), null, "timeframe mismatch was accepted at creation");
assert.strictEqual(reviewEngine.createSetupReview(buyerPlan, {
  symbol: "FPT",
  price: 105,
  capturedAt: NOW + 1000
}, NOW + 3000), null, "legacy snapshot without timeframe must fail closed at creation");

assert.deepStrictEqual(reviewEngine.normalizeSetupReview(buyerReview), buyerReview, "valid review did not round-trip");
assert.strictEqual(reviewEngine.normalizeSetupReview(null), null);
assert.strictEqual(reviewEngine.normalizeSetupReview({ ...buyerReview, schema_version: "legacy" }), null);
assert.strictEqual(reviewEngine.normalizeSetupReview({ ...buyerReview, reference_price: "105" }), null);
assert.strictEqual(reviewEngine.normalizeSetupReview({
  ...buyerReview,
  observation_target: { type: "price_above", price: "109" }
}), null, "numeric string target survived normalization");
assert.strictEqual(reviewEngine.normalizeSetupReview({
  ...buyerReview,
  failure_condition: { type: "price_below", price: "101" }
}), null, "numeric string failure threshold survived normalization");
assert.strictEqual(reviewEngine.normalizeSetupReview({ ...buyerReview, mfe_percent: "0" }), null);
assert.strictEqual(reviewEngine.normalizeSetupReview({ ...buyerReview, best_price: 106 }), null, "incoherent MFE survived normalization");
assert.strictEqual(reviewEngine.normalizeSetupReview({
  ...buyerReview,
  metric_provenance: {
    ...buyerReview.metric_provenance,
    best_snapshot: { ...buyerReview.metric_provenance.best_snapshot, price: 106 }
  }
}), null, "tampered metric provenance survived normalization");
const legacyMetricReview = { ...buyerReview };
delete legacyMetricReview.metric_provenance;
assert.strictEqual(reviewEngine.normalizeSetupReview(legacyMetricReview).metric_provenance, null);
assert.strictEqual(reviewEngine.normalizeSetupReview({ ...buyerReview, transition: {} }), null);

const newerBuyerReview = {
  ...buyerReview,
  updated_at: new Date(Date.parse(buyerReview.updated_at) + 1000).toISOString()
};
const normalizedReviews = reviewEngine.normalizeSetupReviews([
  buyerReview,
  { bad: true },
  sellerReview,
  newerBuyerReview,
  sellerReview
]);
assert.strictEqual(normalizedReviews.length, 2, "invalid or duplicate reviews survived normalization");
assert.strictEqual(normalizedReviews[0].plan_id, buyerReview.plan_id, "newest review was not sorted first");
assert.strictEqual(normalizedReviews[0].updated_at, newerBuyerReview.updated_at, "newest duplicate review was not retained");

const favorableMove = reviewEngine.evaluateSetupReview(buyerReview, {
  symbol: "FPT",
  timeframe: "D",
  price: 107,
  capturedAt: NOW + 4000
}, NOW + 5000);
assert.strictEqual(favorableMove.changed, true);
assert.strictEqual(favorableMove.reason, "tracking_updated");
assert.strictEqual(favorableMove.review.best_price, 107);
assert.strictEqual(favorableMove.review.worst_price, 105);
assert.strictEqual(favorableMove.review.mfe_percent, 1.9048);
assert.strictEqual(favorableMove.review.mae_percent, 0);
assert.strictEqual(favorableMove.review.metric_provenance.checkpoint_count, 2);
assert.strictEqual(favorableMove.review.metric_provenance.best_snapshot.price, 107);
assert.strictEqual(favorableMove.review.metric_provenance.worst_snapshot.price, 105);
assert.strictEqual(favorableMove.transition, null);

const repeatedMove = reviewEngine.evaluateSetupReview(favorableMove.review, {
  symbol: "FPT",
  timeframe: "1D",
  price: 106,
  capturedAt: NOW + 4000
}, NOW + 6000);
assert.strictEqual(repeatedMove.changed, false, "non-extreme repeated update was not idempotent");
assert.strictEqual(repeatedMove.reason, "tracking");
assert.deepStrictEqual(repeatedMove.review, favorableMove.review);

const adverseMove = reviewEngine.evaluateSetupReview(favorableMove.review, {
  symbol: "FPT",
  timeframe: "1D",
  price: 102,
  capturedAt: NOW + 5000
}, NOW + 6000);
assert.strictEqual(adverseMove.review.best_price, 107);
assert.strictEqual(adverseMove.review.worst_price, 102);
assert.strictEqual(adverseMove.review.mfe_percent, 1.9048);
assert.strictEqual(adverseMove.review.mae_percent, 2.8571);
assert.strictEqual(adverseMove.review.metric_provenance.checkpoint_count, 3);
assert.strictEqual(adverseMove.review.metric_provenance.worst_snapshot.price, 102);

const buyerFollowThrough = reviewEngine.evaluateSetupReview(adverseMove.review, {
  symbol: "FPT",
  timeframe: "1D",
  price: 109,
  capturedAt: NOW + 6000
}, NOW + 7000);
assert.strictEqual(buyerFollowThrough.changed, true);
assert.strictEqual(buyerFollowThrough.reason, "follow_through");
assert.strictEqual(buyerFollowThrough.review.status, "follow_through");
assert.strictEqual(buyerFollowThrough.review.best_price, 109);
assert.strictEqual(buyerFollowThrough.transition.event_id, `buyer-plan-follow_through-${NOW + 6000}`);
assert.deepStrictEqual(buyerFollowThrough.transition.condition, buyerReview.observation_target);

const duplicateTerminal = reviewEngine.evaluateSetupReview(buyerFollowThrough.review, {
  symbol: "FPT",
  timeframe: "1D",
  price: 110,
  capturedAt: NOW + 7000
}, NOW + 8000);
assert.strictEqual(duplicateTerminal.changed, false, "terminal review emitted another update");
assert.strictEqual(duplicateTerminal.reason, "not_tracking");
assert.deepStrictEqual(duplicateTerminal.review, buyerFollowThrough.review);

const terminalReviewHistory = Array.from({ length: 205 }, (_, index) => {
  const planId = `review-terminal-${index}`;
  return {
    ...buyerFollowThrough.review,
    plan_id: planId,
    transition: {
      ...buyerFollowThrough.transition,
      event_id: `${planId}-follow_through-${NOW + 6000}`
    }
  };
});
const retainedTrackingReview = { ...buyerReview, plan_id: "review-retained-tracking" };
const retainedReviewHistory = reviewEngine.normalizeSetupReviews([
  ...terminalReviewHistory,
  retainedTrackingReview
]);
assert.strictEqual(retainedReviewHistory.length, 200, "terminal review history did not honor the shared cap");
assert(
  retainedReviewHistory.some((review) => review.plan_id === retainedTrackingReview.plan_id),
  "tracking review was evicted by terminal history"
);
assert.strictEqual(reviewEngine.normalizeSetupReview({
  ...buyerFollowThrough.review,
  transition: { ...buyerFollowThrough.transition, price: 108 }
}), null, "follow-through transition without a target hit survived normalization");
assert.strictEqual(reviewEngine.normalizeSetupReview({
  ...buyerFollowThrough.review,
  updated_at: buyerFollowThrough.review.expires_at,
  transition: {
    ...buyerFollowThrough.transition,
    event_id: `buyer-plan-follow_through-${Date.parse(buyerFollowThrough.review.expires_at)}`,
    occurred_at: buyerFollowThrough.review.expires_at,
    captured_at: buyerFollowThrough.review.expires_at
  }
}), null, "follow-through transition at expiry survived normalization");

const buyerFailure = reviewEngine.evaluateSetupReview(buyerReview, {
  symbol: "FPT",
  timeframe: "1D",
  price: 100.9,
  capturedAt: NOW + 4000
}, NOW + 5000);
assert.strictEqual(buyerFailure.reason, "failed");
assert.strictEqual(buyerFailure.review.status, "failed");
assert.strictEqual(buyerFailure.review.worst_price, 100.9);
assert.deepStrictEqual(buyerFailure.transition.condition, buyerReview.failure_condition);

const buyerAtFailureBoundary = reviewEngine.evaluateSetupReview(buyerReview, {
  symbol: "FPT",
  timeframe: "1D",
  price: 101,
  capturedAt: NOW + 4000
}, NOW + 5000);
assert.strictEqual(buyerAtFailureBoundary.reason, "tracking_updated", "failure threshold must remain strict");
assert.strictEqual(reviewEngine.normalizeSetupReview({
  ...buyerReview,
  updated_at: buyerReview.expires_at
}), null, "tracking review survived at the expiry boundary");

const sellerFollowThrough = reviewEngine.evaluateSetupReview(sellerReview, {
  symbol: "FPT",
  timeframe: "1D",
  price: 93,
  capturedAt: NOW + 4000
}, NOW + 5000);
assert.strictEqual(sellerFollowThrough.reason, "follow_through");
assert.strictEqual(sellerFollowThrough.review.best_price, 93);
assert.strictEqual(sellerFollowThrough.review.mfe_percent, 4.1237);

const sellerFailure = reviewEngine.evaluateSetupReview(sellerReview, {
  symbol: "FPT",
  timeframe: "1D",
  price: 101.1,
  capturedAt: NOW + 4000
}, NOW + 5000);
assert.strictEqual(sellerFailure.reason, "failed");
assert.strictEqual(sellerFailure.review.worst_price, 101.1);
assert.strictEqual(sellerFailure.review.mae_percent, 4.2268);

const expiresAtMs = Date.parse(balancedUpperReview.expires_at);
const expiryBeatsTarget = reviewEngine.evaluateSetupReview(balancedUpperReview, {
  symbol: "FPT",
  timeframe: "1D",
  price: 999,
  capturedAt: expiresAtMs
}, expiresAtMs);
assert.strictEqual(expiryBeatsTarget.reason, "timed_out", "expiry boundary did not take precedence over target");
assert.strictEqual(expiryBeatsTarget.review.status, "timed_out");
assert.strictEqual(expiryBeatsTarget.review.best_price, balancedUpperReview.best_price, "post-expiry price changed MFE");
assert.strictEqual(expiryBeatsTarget.transition.occurred_at, balancedUpperReview.expires_at);
assert.strictEqual(
  expiryBeatsTarget.transition.event_id,
  `balanced-upper-timed_out-${expiresAtMs}`,
  "timeout event ID is not deterministic"
);
const postExpirySnapshot = reviewEngine.evaluateSetupReview(balancedUpperReview, {
  symbol: "FPT",
  timeframe: "1D",
  price: 999,
  capturedAt: expiresAtMs + 1
}, expiresAtMs + 1);
assert.strictEqual(postExpirySnapshot.reason, "timed_out");
assert.strictEqual(postExpirySnapshot.transition.price, null, "post-expiry price leaked into timeout evidence");
assert.strictEqual(postExpirySnapshot.transition.captured_at, null);
const legacyLateTimeoutAt = expiresAtMs + 1;
const normalizedLegacyLateTimeout = reviewEngine.normalizeSetupReview({
  ...postExpirySnapshot.review,
  transition: {
    event_id: `balanced-upper-timed_out-${legacyLateTimeoutAt}`,
    from_status: "tracking",
    to_status: "timed_out",
    occurred_at: new Date(legacyLateTimeoutAt).toISOString(),
    captured_at: new Date(legacyLateTimeoutAt).toISOString(),
    price: 999,
    condition: null
  }
});
assert.strictEqual(normalizedLegacyLateTimeout.transition.occurred_at, balancedUpperReview.expires_at);
assert.strictEqual(normalizedLegacyLateTimeout.transition.price, null);

const lateEvaluation = reviewEngine.evaluateSetupReview(balancedLowerReview, {
  symbol: "FPT",
  timeframe: "1D",
  price: 96,
  capturedAt: NOW + 4000
}, Date.parse(balancedLowerReview.expires_at));
assert.strictEqual(lateEvaluation.reason, "timed_out", "review did not time out when evaluation passed expiry");
assert.strictEqual(lateEvaluation.review.best_price, 96, "valid pre-expiry snapshot was not included in MFE");

const sweptReview = reviewEngine.expireSetupReview(
  balancedLowerReview,
  Date.parse(balancedLowerReview.expires_at) + DAY_MS
);
assert.strictEqual(sweptReview.reason, "timed_out");
assert.strictEqual(sweptReview.transition.occurred_at, balancedLowerReview.expires_at);
assert.strictEqual(sweptReview.transition.captured_at, null);
assert.strictEqual(sweptReview.transition.price, null);
assert.strictEqual(sweptReview.transition.snapshot_source, "none");
const sweptWithLastKnown = reviewEngine.expireSetupReview(
  balancedLowerReview,
  Date.parse(balancedLowerReview.expires_at) + DAY_MS,
  { symbol: "FPT", timeframe: "1D", price: 96, capturedAt: NOW + 4000 }
);
assert.strictEqual(sweptWithLastKnown.review.best_price, 96);
assert.strictEqual(sweptWithLastKnown.transition.snapshot_source, "last_known");
const sweptWithWrongTimeframe = reviewEngine.expireSetupReview(
  balancedLowerReview,
  Date.parse(balancedLowerReview.expires_at) + DAY_MS,
  { symbol: "FPT", timeframe: "5", price: 96, capturedAt: NOW + 4000 }
);
assert.strictEqual(sweptWithWrongTimeframe.transition.price, null, "review expiry retained evidence from another timeframe");
assert.strictEqual(sweptWithWrongTimeframe.transition.snapshot_source, "none");
const evaluatedWithoutSnapshot = reviewEngine.evaluateSetupReview(
  balancedLowerReview,
  null,
  Date.parse(balancedLowerReview.expires_at) + DAY_MS
);
assert.deepStrictEqual(evaluatedWithoutSnapshot.review, sweptReview.review);

const mismatch = reviewEngine.evaluateSetupReview(buyerReview, {
  symbol: "ACB",
  timeframe: "1D",
  price: 106,
  capturedAt: NOW + 4000
}, NOW + 5000);
assert.strictEqual(mismatch.reason, "symbol_mismatch");
const timeframeMismatch = reviewEngine.evaluateSetupReview(buyerReview, {
  symbol: "FPT",
  timeframe: "5m",
  price: 106,
  capturedAt: NOW + 4000
}, NOW + 5000);
assert.strictEqual(timeframeMismatch.reason, "timeframe_mismatch");
const missingTimeframe = reviewEngine.evaluateSetupReview(buyerReview, {
  symbol: "FPT",
  price: 106,
  capturedAt: NOW + 4000
}, NOW + 5000);
assert.strictEqual(missingTimeframe.reason, "invalid_snapshot");
const numericString = reviewEngine.evaluateSetupReview(buyerReview, {
  symbol: "FPT",
  timeframe: "1D",
  price: "106",
  capturedAt: NOW + 4000
}, NOW + 5000);
assert.strictEqual(numericString.reason, "invalid_snapshot");
const future = reviewEngine.evaluateSetupReview(buyerReview, {
  symbol: "FPT",
  timeframe: "1D",
  price: 106,
  capturedAt: NOW + 6000
}, NOW + 5000);
assert.strictEqual(future.reason, "future_snapshot");
const stale = reviewEngine.evaluateSetupReview(favorableMove.review, {
  symbol: "FPT",
  timeframe: "1D",
  price: 106,
  capturedAt: NOW + 3999
}, NOW + 5000);
assert.strictEqual(stale.reason, "stale_snapshot");

const intradayWatching = watchingPlan("buyers", "intraday-watching", {
  timeframe: "15",
  anchorTimestamp: "2026-07-23T08:00:00.000Z"
});
const scorecard = reviewEngine.buildSetupScorecard(
  [intradayWatching, buyerPlan, sellerPlan, balancedUpperPlan],
  [buyerFollowThrough.review, sellerFailure.review, expiryBeatsTarget.review]
);
assert.deepStrictEqual({
  total: scorecard.total,
  watching_plans: scorecard.watching_plans,
  resolved_plans: scorecard.resolved_plans,
  review_count: scorecard.review_count,
  tracking_reviews: scorecard.tracking_reviews,
  follow_through: scorecard.follow_through,
  failed: scorecard.failed,
  timed_out: scorecard.timed_out
}, {
  total: 4,
  watching_plans: 1,
  resolved_plans: 3,
  review_count: 3,
  tracking_reviews: 0,
  follow_through: 1,
  failed: 1,
  timed_out: 1
});
const expectedAverageMfe = Math.round((
  buyerFollowThrough.review.mfe_percent
  + sellerFailure.review.mfe_percent
  + expiryBeatsTarget.review.mfe_percent
) / 3 * 10000) / 10000;
const expectedAverageMae = Math.round((
  buyerFollowThrough.review.mae_percent
  + sellerFailure.review.mae_percent
  + expiryBeatsTarget.review.mae_percent
) / 3 * 10000) / 10000;
assert.strictEqual(scorecard.average_mfe, expectedAverageMfe);
assert.strictEqual(scorecard.average_mae, expectedAverageMae);
assert.strictEqual(scorecard.resolved_reviews, 3);
assert.strictEqual(scorecard.follow_through_rate, 0.3333);
assert.deepStrictEqual(
  reviewEngine.buildSetupOutcomeMetrics(["follow_through", "failed", "timed_out", "tracking"]),
  { follow_through: 1, failed: 1, timed_out: 1, resolved_reviews: 3, follow_through_rate: 0.3333 }
);
assert.deepStrictEqual(scorecard.by_timeframe["15"], {
  total: 1,
  watching_plans: 1,
  resolved_plans: 0,
  review_count: 0,
  tracking_reviews: 0,
  follow_through: 0,
  failed: 0,
  timed_out: 0,
  resolved_reviews: 0,
  follow_through_rate: null,
  average_mfe: 0,
  average_mae: 0
});
assert.strictEqual(scorecard.by_timeframe["1D"].total, 3);
assert.strictEqual(scorecard.by_timeframe["1D"].resolved_plans, 3);
assert.strictEqual(scorecard.by_timeframe["1D"].review_count, 3);

const emptyScorecard = reviewEngine.buildSetupScorecard(null, null);
assert.deepStrictEqual(emptyScorecard, {
  total: 0,
  watching_plans: 0,
  resolved_plans: 0,
  review_count: 0,
  tracking_reviews: 0,
  follow_through: 0,
  failed: 0,
  timed_out: 0,
  resolved_reviews: 0,
  follow_through_rate: null,
  average_mfe: 0,
  average_mae: 0,
  by_timeframe: {}
});

console.log("Setup review engine regression passed");
