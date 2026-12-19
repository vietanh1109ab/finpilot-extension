const assert = require("assert");
const engine = require("../setup-plan-engine.js");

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
    confirmation: { label: "This text must not define the numeric rule: 999999" },
    invalidation: { label: "This text must not define the numeric rule: 1" },
    selected_bar: selected(),
    ...overrides
  };
}

function create(side, overrides = {}, now = NOW) {
  const setupBattle = battle(side);
  if (overrides.timeframe) setupBattle.selected_bar.timeframe = overrides.timeframe;
  if (overrides.symbol) setupBattle.selected_bar.symbol = overrides.symbol;
  if (overrides.anchorTimestamp) setupBattle.selected_bar.timestamp = overrides.anchorTimestamp;
  return engine.createSetupPlan({
    battle: setupBattle,
    id: `${side}-${now}`,
    source: "widget",
    ...overrides
  }, now);
}

assert.strictEqual(engine.SCHEMA_VERSION, "finpilot-setup-plan-v2");
assert.deepStrictEqual(engine.STATUS, {
  WATCHING: "watching",
  CONFIRMED: "confirmed",
  INVALIDATED: "invalidated",
  EXPIRED: "expired",
  CANCELLED: "cancelled"
});
assert.deepStrictEqual(engine.EVALUATION_MODE, { SPOT: "spot", BAR_CLOSE: "bar_close" });
assert.strictEqual(engine.STRATEGY_VERSION, "setup-coach-v2");
assert.strictEqual(engine.MAX_STORED_PLANS, 200);
assert.strictEqual(engine.MAX_ACTIVE_PLANS, 200);
assert.strictEqual(engine.SCHEMA_MIGRATION_REGISTRY["finpilot-setup-plan-v1"].to, engine.SCHEMA_VERSION);
assert.strictEqual(globalThis.FinPilotSetupPlanEngine, engine, "UMD global export differs from module.exports");

const buyers = create("buyers");
assert(buyers, "buyers setup was not created");
assert.strictEqual(buyers.status, "watching");
assert.strictEqual(buyers.schema_version, engine.SCHEMA_VERSION);
assert.strictEqual(buyers.source, "widget");
assert.strictEqual(buyers.activation_at, new Date(NOW).toISOString());
assert.strictEqual(buyers.evaluation_mode, "spot");
assert.strictEqual(buyers.strategy_version, engine.STRATEGY_VERSION);
assert.match(buyers.input_digest, /^fnv1a32:[a-z0-9]+$/);
assert.deepStrictEqual(buyers.anchor, {
  timestamp: "2026-07-23T07:00:00.000Z",
  open: 100,
  high: 104,
  low: 98,
  close: 102
});
assert.deepStrictEqual(buyers.conditions, {
  confirmation: { type: "price_above", price: 104, label: "Giá vượt 104" },
  invalidation: { type: "price_below", price: 101, label: "Giá xuống dưới 101" }
});
assert.deepStrictEqual(buyers.journal, {
  intended_action: "long",
  entry_zone: null,
  stop_price: 101,
  target_price: null,
  position_size: null,
  risk_percent: null,
  tags: [],
  note: "",
  skip_reason: ""
});
assert.strictEqual(buyers.archived_at, null);
assert.strictEqual(buyers.transition, null);
assert.strictEqual(Date.parse(buyers.expires_at) - NOW, 14 * DAY_MS, "daily expiry changed");
assert.deepStrictEqual(create("buyers"), buyers, "setup creation is not deterministic for the same input/now");

const sellers = create("sellers", { source: "battle_beacon" });
assert.strictEqual(sellers.source, "battle_beacon");
assert.deepStrictEqual(sellers.conditions, {
  confirmation: { type: "price_below", price: 98, label: "Giá xuống dưới 98" },
  invalidation: { type: "price_above", price: 101, label: "Giá vượt 101" }
});

const balanced = create("balanced");
assert.deepStrictEqual(balanced.conditions, {
  confirmation: { type: "price_outside", lower: 98, upper: 104, label: "Giá thoát khỏi biên 98-104" },
  invalidation: null
});

const explicitBattleConditions = engine.createSetupPlan({
  id: "explicit-battle-conditions",
  source: "widget",
  selected: selected(),
  battle: battle("balanced", {
    confirmation: { type: "price_above", price: 103.5, label: "Giữ trên vùng vừa vượt 103.5" },
    invalidation: { type: "price_below", price: 99.5, label: "Đóng lại dưới 99.5" }
  })
}, NOW);
assert.deepStrictEqual(explicitBattleConditions.conditions, {
  confirmation: {
    type: "price_above",
    price: 103.5,
    label: "Giá vượt 103,5",
    source_label: "Giữ trên vùng vừa vượt 103.5"
  },
  invalidation: {
    type: "price_below",
    price: 99.5,
    label: "Giá xuống dưới 99,5",
    source_label: "Đóng lại dưới 99.5"
  }
}, "machine-readable Candle Battle levels were not preserved");
assert(!buyers.conditions.confirmation.label.includes("999999"), "condition labels were incorrectly parsed from free text");

assert.strictEqual(engine.createSetupPlan({
  battle: battle("buyers"),
  symbol: "ACB"
}, NOW), null, "symbol override must not conflict with the selected candle");
assert.strictEqual(engine.createSetupPlan({
  battle: battle("buyers"),
  timeframe: "1W"
}, NOW), null, "timeframe override must not conflict with the selected candle");

const expiryPlans = [
  create("buyers", { id: "expiry-intraday", timeframe: "15" }),
  create("buyers", { id: "expiry-daily", timeframe: "1D" }),
  create("buyers", { id: "expiry-weekly", timeframe: "1W" }),
  create("buyers", { id: "expiry-monthly", timeframe: "1M" })
];
const expiryDurations = expiryPlans.map((plan) => Date.parse(plan.expires_at) - NOW);
assert(expiryDurations[0] < expiryDurations[1], "intraday expiry must be shorter than daily");
assert(expiryDurations[1] < expiryDurations[2], "daily expiry must be shorter than weekly");
assert(expiryDurations[2] < expiryDurations[3], "weekly expiry must be shorter than monthly");
assert.strictEqual(expiryDurations[0], 6 * HOUR_MS);
const expiryFor = (timeframe) => Date.parse(create("buyers", {
  id: `expiry-boundary-${timeframe}`,
  timeframe
}).expires_at) - NOW;
assert.strictEqual(expiryFor("16"), DAY_MS);
assert.strictEqual(expiryFor("60"), DAY_MS);
assert.strictEqual(expiryFor("61"), 3 * DAY_MS);
assert.strictEqual(expiryFor("240"), 3 * DAY_MS);
assert.strictEqual(expiryFor("241"), 7 * DAY_MS);
assert.strictEqual(expiryFor("30m"), DAY_MS, "minute alias was not normalized");
assert.strictEqual(expiryFor("D"), 14 * DAY_MS, "daily alias was not normalized");
assert.strictEqual(expiryFor("W"), 90 * DAY_MS, "weekly alias was not normalized");
assert.strictEqual(expiryFor("M"), 365 * DAY_MS, "monthly alias was not normalized");

const explicitExpiry = engine.createSetupPlan({
  battle: battle("buyers"),
  id: "explicit-expiry",
  expiresAt: NOW + 2 * DAY_MS
}, NOW);
assert.strictEqual(explicitExpiry.expires_at, new Date(NOW + 2 * DAY_MS).toISOString());
assert.strictEqual(engine.createSetupPlan({ battle: battle("buyers"), expiresAt: NOW }, NOW), null);
assert.strictEqual(engine.createSetupPlan({ battle: battle("buyers", { confidence: "certain" }) }, NOW), null);
assert.strictEqual(engine.createSetupPlan({ battle: battle("buyers"), source: "unknown" }, NOW), null);
assert.strictEqual(engine.createSetupPlan({ battle: battle("buyers"), id: "invalid id" }, NOW), null);

assert.deepStrictEqual(engine.normalizeSetupPlan(buyers), buyers, "valid plan did not round-trip");
const legacyPlan = { ...buyers };
delete legacyPlan.activation_at;
delete legacyPlan.evaluation_mode;
delete legacyPlan.strategy_version;
delete legacyPlan.input_digest;
assert.deepStrictEqual(engine.normalizeSetupPlan(legacyPlan), buyers, "legacy v1 plan did not receive safe defaults");
const migratedV1 = engine.normalizeSetupPlan({
  ...buyers,
  schema_version: "finpilot-setup-plan-v1",
  strategy_version: "setup-coach-v1",
  input_digest: undefined,
  journal: undefined,
  archived_at: undefined
});
assert.strictEqual(migratedV1.schema_version, engine.SCHEMA_VERSION, "v1 plan was not migrated to v2");
assert.strictEqual(migratedV1.strategy_version, "setup-coach-v1", "migration must preserve the original strategy");
assert.strictEqual(migratedV1.journal.intended_action, "long");
assert.deepStrictEqual(engine.migrateSetupPlan({
  ...buyers,
  schema_version: "finpilot-setup-plan-v1",
  input_digest: undefined
}), {
  ...buyers,
  input_digest: undefined
}, "registered v1 migration did not produce the v2 candidate");
assert.strictEqual(engine.migrateSetupPlan({ ...buyers, schema_version: "legacy" }), null);
assert.strictEqual(engine.normalizeSetupPlan(null), null);
assert.strictEqual(engine.normalizeSetupPlan({ ...buyers, schema_version: "legacy" }), null);
assert.strictEqual(engine.normalizeSetupPlan({
  ...buyers,
  conditions: { ...buyers.conditions, confirmation: { type: "price_above", price: "104" } }
}), null, "numeric strings must not pass condition normalization");
const relabeledPlan = engine.normalizeSetupPlan({
  ...buyers,
  input_digest: undefined,
  conditions: {
    ...buyers.conditions,
    confirmation: { type: "price_above", price: 104, label: "Displayed threshold 999" }
  }
});
assert.strictEqual(relabeledPlan.conditions.confirmation.label, "Giá vượt 104", "display label must be derived from the numeric threshold");
assert.strictEqual(relabeledPlan.conditions.confirmation.source_label, "Displayed threshold 999");
assert.strictEqual(engine.normalizeSetupPlan({ ...buyers, anchor: { ...buyers.anchor, high: 99 } }), null);
assert.strictEqual(engine.normalizeSetupPlan({ ...buyers, input_digest: "fnv1a32:tampered" }), null);
assert.strictEqual(engine.normalizeSetupPlan({ ...buyers, transition: {} }), null);

const storedPlans = Array.from({ length: 55 }, (_, index) => create("buyers", {
  id: `stored-${index}`,
  anchorTimestamp: new Date(Date.parse("2026-01-01T07:00:00.000Z") + index * HOUR_MS).toISOString()
}, NOW + index * 1000));
const normalizedPlans = engine.normalizeSetupPlans([
  storedPlans[10],
  { bad: true },
  ...storedPlans,
  storedPlans[54]
]);
assert.strictEqual(normalizedPlans.length, 55, "active setup plans were discarded by retention");
assert.strictEqual(normalizedPlans[0].id, "stored-54", "newest setup plan is not first");
assert.strictEqual(normalizedPlans.at(-1).id, "stored-0", "oldest active setup plan is wrong");
assert.strictEqual(new Set(normalizedPlans.map((plan) => plan.id)).size, 55, "duplicate setup IDs survived normalization");
assert.deepStrictEqual(engine.assessSetupPlanQuota(normalizedPlans), {
  limit: 200,
  input_count: 55,
  valid_count: 55,
  unique_count: 55,
  invalid_count: 0,
  active_count: 55,
  terminal_count: 0,
  remaining_active_slots: 145,
  can_create: true,
  status: "quota_available"
});

const duplicateAnchorPlans = engine.normalizeSetupPlans([
  create("buyers", { id: "same-anchor-old" }, NOW),
  create("buyers", { id: "same-anchor-new" }, NOW + 1000)
]);
assert.strictEqual(duplicateAnchorPlans.length, 1, "duplicate watching plans survived identity normalization");
assert.strictEqual(duplicateAnchorPlans[0].id, "same-anchor-new", "newest duplicate watching plan was not retained");
const fullQuota = engine.assessSetupPlanQuota(Array.from({ length: 200 }, (_, index) => create("buyers", {
  id: `quota-${index}`,
  anchorTimestamp: new Date(Date.parse("2025-01-01T07:00:00.000Z") + index * HOUR_MS).toISOString()
}, NOW + index)));
assert.strictEqual(fullQuota.can_create, false);
assert.strictEqual(fullQuota.status, "quota_full");
assert.strictEqual(fullQuota.remaining_active_slots, 0);

const scheduledActivation = create("buyers", {
  id: "scheduled-activation",
  activationAt: NOW + 5000
});
const beforeActivation = engine.evaluateSetupPlan(scheduledActivation, {
  symbol: "FPT",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW + 4000
}, NOW + 4000);
assert.strictEqual(beforeActivation.reason, "pre_activation_snapshot");
const afterActivation = engine.evaluateSetupPlan(scheduledActivation, {
  symbol: "FPT",
  timeframe: "D",
  price: 105,
  capturedAt: NOW + 5000
}, NOW + 5000);
assert.strictEqual(afterActivation.reason, "confirmed");

const barClosePlan = create("buyers", {
  id: "bar-close-plan",
  evaluationMode: "bar_close"
});
const openBar = engine.evaluateSetupPlan(barClosePlan, {
  symbol: "FPT",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW + 2000,
  isBarClosed: false,
  barTimestamp: NOW + 1000
}, NOW + 2000);
assert.strictEqual(openBar.reason, "bar_not_closed");
const anchorTimeBar = engine.evaluateSetupPlan(barClosePlan, {
  symbol: "FPT",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW + 2000,
  isBarClosed: true,
  barTimestamp: NOW
}, NOW + 2000);
assert.strictEqual(anchorTimeBar.reason, "pre_activation_bar");
const closedBar = engine.evaluateSetupPlan(barClosePlan, {
  symbol: "FPT",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW + 3000,
  isBarClosed: true,
  barTimestamp: NOW + 2000
}, NOW + 3000);
assert.strictEqual(closedBar.reason, "confirmed");
assert.strictEqual(closedBar.transition.snapshot_source, "bar_close");
assert.strictEqual(closedBar.transition.bar_timestamp, new Date(NOW + 2000).toISOString());

const buyerConfirmation = engine.evaluateSetupPlan(buyers, {
  symbol: "FPT",
  timeframe: "1D",
  price: 104.1,
  capturedAt: NOW + 1000
}, NOW + 2000);
assert.strictEqual(buyerConfirmation.changed, true);
assert.strictEqual(buyerConfirmation.reason, "confirmed");
assert.strictEqual(buyerConfirmation.plan.status, "confirmed");
assert.deepStrictEqual(buyerConfirmation.transition, {
  from_status: "watching",
  to_status: "confirmed",
  occurred_at: new Date(NOW + 1000).toISOString(),
  captured_at: new Date(NOW + 1000).toISOString(),
  price: 104.1,
  snapshot_source: "spot",
  bar_timestamp: null,
  condition: { type: "price_above", price: 104, label: "Giá vượt 104" }
});

const journalUpdate = engine.updateSetupJournal(buyers, {
  entry_zone: { lower: 101, upper: 103 },
  target_price: 110,
  position_size: 500,
  risk_percent: 1.5,
  tags: ["breakout", "swing", "breakout"],
  note: "Chờ nến đóng giữ trên vùng xác nhận."
}, NOW + 500);
assert.strictEqual(journalUpdate.changed, true);
assert.deepStrictEqual(journalUpdate.plan.journal.entry_zone, { lower: 101, upper: 103 });
assert.strictEqual(journalUpdate.plan.journal.target_price, 110);
assert.deepStrictEqual(journalUpdate.plan.journal.tags, ["breakout", "swing"]);
assert.strictEqual(engine.updateSetupJournal(buyers, { risk_percent: "1.5" }, NOW + 500).changed, false);

const cancelled = engine.cancelSetupPlan(buyers, NOW + 600);
assert.strictEqual(cancelled.changed, true);
assert.strictEqual(cancelled.plan.status, "cancelled");
assert.strictEqual(cancelled.transition.snapshot_source, "user_action");
assert.strictEqual(engine.buildSetupAlert(cancelled.plan, cancelled.transition, null), null, "manual cancellation must not create a market alert");
const archived = engine.archiveSetupPlan(cancelled.plan, NOW + 700);
assert.strictEqual(archived.changed, true);
assert.strictEqual(archived.plan.archived_at, new Date(NOW + 700).toISOString());
assert.strictEqual(engine.archiveSetupPlan(buyers, NOW + 700).changed, false, "watching setup must be cancelled before archive");

const retainedWatching = create("buyers", {
  id: "retained-watching",
  anchorTimestamp: "2025-12-31T07:00:00.000Z"
}, NOW - 1000);
const terminalHistory = Array.from({ length: 205 }, (_, index) => {
  const plan = create("buyers", {
    id: `terminal-${index}`,
    anchorTimestamp: new Date(Date.parse("2026-02-01T07:00:00.000Z") + index * HOUR_MS).toISOString()
  }, NOW + index * 100);
  return engine.evaluateSetupPlan(plan, {
    symbol: "FPT",
    timeframe: "1D",
    price: 105,
    capturedAt: NOW + 200000 + index
  }, NOW + 200000 + index).plan;
});
const retainedHistory = engine.normalizeSetupPlans([...terminalHistory, retainedWatching]);
assert.strictEqual(retainedHistory.length, 200, "terminal setup history did not honor the shared cap");
assert(retainedHistory.some((plan) => plan.id === retainedWatching.id), "watching setup was evicted by terminal history");

const sellerConfirmation = engine.evaluateSetupPlan(sellers, {
  symbol: "FPT",
  timeframe: "1D",
  price: 97.9,
  captured_at_ms: NOW + 1000
}, NOW + 2000);
assert.strictEqual(sellerConfirmation.plan.status, "confirmed");
assert.strictEqual(sellerConfirmation.transition.condition.type, "price_below");

const sellerInvalidation = engine.evaluateSetupPlan(sellers, {
  symbol: "FPT",
  timeframe: "1D",
  price: 101.1,
  capturedAt: NOW + 1000
}, NOW + 2000);
assert.strictEqual(sellerInvalidation.plan.status, "invalidated");

const overlappingConditions = engine.normalizeSetupPlan({
  ...buyers,
  conditions: {
    confirmation: { type: "price_above", price: 100 },
    invalidation: { type: "price_below", price: 110 }
  }
});
assert.strictEqual(overlappingConditions, null, "overlapping confirmation/invalidation thresholds must fail closed");

const balancedInside = engine.evaluateSetupPlan(balanced, {
  symbol: "FPT",
  timeframe: "1D",
  price: 101,
  capturedAt: NOW + 1000
}, NOW + 2000);
assert.strictEqual(balancedInside.changed, false);
assert.strictEqual(balancedInside.reason, "watching");
const balancedOutside = engine.evaluateSetupPlan(balanced, {
  symbol: "FPT",
  timeframe: "1D",
  price: 104.1,
  capturedAt: NOW + 1000
}, NOW + 2000);
assert.strictEqual(balancedOutside.plan.status, "confirmed");

const expiringBalanced = engine.createSetupPlan({
  battle: battle("balanced"),
  id: "balanced-expiry",
  expiresAt: NOW + HOUR_MS
}, NOW);
const expired = engine.evaluateSetupPlan(expiringBalanced, {
  symbol: "FPT",
  timeframe: "1D",
  price: 101,
  capturedAt: NOW + HOUR_MS
}, NOW + HOUR_MS);
assert.strictEqual(expired.changed, true);
assert.strictEqual(expired.plan.status, "expired");
assert.strictEqual(expired.transition.condition, null);

const lateMatchingSnapshot = engine.evaluateSetupPlan(explicitExpiry, {
  symbol: "FPT",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW + 2 * DAY_MS
}, NOW + 2 * DAY_MS);
assert.strictEqual(lateMatchingSnapshot.plan.status, "expired", "a post-expiry price match must not confirm the setup");
assert.strictEqual(lateMatchingSnapshot.transition.occurred_at, explicitExpiry.expires_at);
assert.strictEqual(lateMatchingSnapshot.transition.price, 105, "expiry-boundary snapshot was discarded");

const lateExpiry = engine.evaluateSetupPlan(explicitExpiry, {
  symbol: "FPT",
  timeframe: "1D",
  price: 102,
  capturedAt: NOW + DAY_MS
}, NOW + 3 * DAY_MS);
assert.strictEqual(lateExpiry.transition.occurred_at, explicitExpiry.expires_at, "late detection changed expiry occurrence time");
assert.strictEqual(lateExpiry.transition.captured_at, new Date(NOW + DAY_MS).toISOString());
assert.strictEqual(lateExpiry.transition.snapshot_source, "last_known");

const sweptExpiry = engine.expireSetupPlan(explicitExpiry, NOW + 3 * DAY_MS);
assert.strictEqual(sweptExpiry.reason, "expired");
assert.strictEqual(sweptExpiry.transition.occurred_at, explicitExpiry.expires_at);
assert.strictEqual(sweptExpiry.transition.captured_at, null);
assert.strictEqual(sweptExpiry.transition.price, null);
assert.strictEqual(sweptExpiry.transition.snapshot_source, "none");
const sweptWithWrongTimeframe = engine.expireSetupPlan(
  explicitExpiry,
  NOW + 3 * DAY_MS,
  { symbol: "FPT", timeframe: "5", price: 103, capturedAt: NOW + DAY_MS }
);
assert.strictEqual(sweptWithWrongTimeframe.transition.price, null, "expiry retained evidence from another timeframe");
assert.strictEqual(sweptWithWrongTimeframe.transition.snapshot_source, "none");
const normalizedLegacyLateExpiry = engine.normalizeSetupPlan({
  ...sweptExpiry.plan,
  transition: {
    from_status: "watching",
    to_status: "expired",
    occurred_at: new Date(NOW + 3 * DAY_MS).toISOString(),
    captured_at: new Date(NOW + 3 * DAY_MS).toISOString(),
    price: 105,
    condition: null
  }
});
assert.strictEqual(normalizedLegacyLateExpiry.transition.occurred_at, explicitExpiry.expires_at);
assert.strictEqual(normalizedLegacyLateExpiry.transition.price, null);

const symbolMismatch = engine.evaluateSetupPlan(buyers, {
  symbol: "ACB",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW + 1000
}, NOW + 2000);
assert.deepStrictEqual(symbolMismatch, {
  plan: buyers,
  transition: null,
  changed: false,
  reason: "symbol_mismatch"
});
const timeframeMismatch = engine.evaluateSetupPlan(buyers, {
  symbol: "FPT",
  timeframe: "5m",
  price: 105,
  capturedAt: NOW + 1000
}, NOW + 2000);
assert.strictEqual(timeframeMismatch.changed, false);
assert.strictEqual(timeframeMismatch.reason, "timeframe_mismatch");
const missingTimeframe = engine.evaluateSetupPlan(buyers, {
  symbol: "FPT",
  price: 105,
  capturedAt: NOW + 1000
}, NOW + 2000);
assert.strictEqual(missingTimeframe.reason, "invalid_snapshot", "legacy snapshot without timeframe must fail closed");
const staleSnapshot = engine.evaluateSetupPlan(buyers, {
  symbol: "FPT",
  timeframe: "1D",
  price: 105,
  capturedAt: NOW - 1
}, NOW + 2000);
assert.strictEqual(staleSnapshot.changed, false);
assert.strictEqual(staleSnapshot.reason, "stale_snapshot");

const duplicateTransition = engine.evaluateSetupPlan(
  buyerConfirmation.plan,
  { symbol: "FPT", timeframe: "1D", price: 106, capturedAt: NOW + 3000 },
  NOW + 4000
);
assert.strictEqual(duplicateTransition.changed, false);
assert.strictEqual(duplicateTransition.transition, null);
assert.strictEqual(duplicateTransition.reason, "not_watching");
assert.deepStrictEqual(duplicateTransition.plan, buyerConfirmation.plan);

const alert = engine.buildSetupAlert(
  buyerConfirmation.plan,
  buyerConfirmation.transition,
  { symbol: "FPT", timeframe: "1D", price: 104.1, capturedAt: NOW + 1000 }
);
assert(alert, "confirmed setup alert was not built");
assert.strictEqual(alert.event_id, `${buyers.id}-confirmed-${NOW + 1000}`);
assert.strictEqual(alert.symbol, "FPT");
assert.strictEqual(alert.detected_at, new Date(NOW + 1000).toISOString());
assert.strictEqual(alert.severity, "strong");
assert.strictEqual(alert.signal_type, "setup_confirmed");
assert.strictEqual(alert.source, "Setup Plan");
assert.strictEqual(alert.setup_plan_id, buyers.id);
assert.strictEqual(alert.setup_plan_status, "confirmed");
assert.deepStrictEqual(alert.market_snapshot, {
  price: 104.1,
  captured_at_ms: NOW + 1000,
  timeframe: "1D",
  anchor_timestamp: buyers.anchor.timestamp,
  activation_at: buyers.activation_at,
  evaluation_mode: "spot",
  snapshot_source: "spot"
});
assert.strictEqual(alert.triggered_rules.length, 1);
assert.strictEqual(alert.triggered_rules[0].type, "setup_price_above");
assert(!alert.triggered_rules.some((rule) => ["volume_spike", "price_move"].includes(rule.type)));
assert(!Object.prototype.hasOwnProperty.call(alert.market_snapshot, "volume"), "setup alert invented volume");
assert(!Object.prototype.hasOwnProperty.call(alert.market_snapshot, "change_percent"), "setup alert invented price change");

const expiredAlert = engine.buildSetupAlert(
  expired.plan,
  expired.transition,
  { symbol: "FPT", timeframe: "1D", price: 101, capturedAt: NOW + HOUR_MS }
);
assert.strictEqual(expiredAlert.severity, "attention");
assert.strictEqual(expiredAlert.triggered_rules[0].type, "setup_expired");
const sweptExpiredAlert = engine.buildSetupAlert(sweptExpiry.plan, sweptExpiry.transition, null);
assert.strictEqual(sweptExpiredAlert.market_snapshot.price, null);
assert.strictEqual(sweptExpiredAlert.market_snapshot.snapshot_source, "none");
const detectedExpiredAlert = engine.buildSetupAlert(
  sweptExpiry.plan,
  sweptExpiry.transition,
  { symbol: "FPT", timeframe: "1D", price: 103, capturedAt: NOW + 3 * DAY_MS }
);
assert.strictEqual(detectedExpiredAlert.market_snapshot.price, 103);
assert.strictEqual(detectedExpiredAlert.market_snapshot.snapshot_source, "detection");
assert.strictEqual(engine.buildSetupAlert(buyers, null, { symbol: "FPT", price: 100 }), null);
assert.strictEqual(engine.buildSetupAlert(
  buyerConfirmation.plan,
  { ...buyerConfirmation.transition, price: 999 },
  { symbol: "FPT", timeframe: "1D", price: 104.1, capturedAt: NOW + 1000 }
), null, "alert accepted a transition that differs from the stored plan transition");
assert.strictEqual(engine.buildSetupAlert(
  buyerConfirmation.plan,
  buyerConfirmation.transition,
  { symbol: "FPT", timeframe: "1D", price: 777, capturedAt: NOW + 1000 }
), null, "alert accepted a market snapshot price that differs from the transition");
assert.strictEqual(engine.buildSetupAlert(
  buyerConfirmation.plan,
  buyerConfirmation.transition,
  { symbol: "FPT", timeframe: "1D", price: 104.1, capturedAt: NOW + 2000 }
), null, "alert accepted a snapshot timestamp that differs from the transition");
assert.strictEqual(engine.buildSetupAlert(
  buyerConfirmation.plan,
  buyerConfirmation.transition,
  { symbol: "FPT", timeframe: "5", price: 104.1, capturedAt: NOW + 1000 }
), null, "alert accepted a snapshot from another timeframe");

console.log("Setup plan engine regression passed");
