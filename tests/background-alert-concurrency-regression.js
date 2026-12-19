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
const settings = {
  emailEnabled: true,
  emailMode: "immediate",
  webhookUrl: "https://script.google.com/macros/s/demo/exec",
  email: "demo@example.com",
  sharedSecret: "12345678",
  emailWatchlist: ["FPT", "ACB"],
  emailMinVolumeRatio: 3,
  emailMinPriceMovePct: 0.7,
  emailHourlyLimit: 1,
  emailDailyLimit: 1,
  emailCooldownMinutes: 45
};
const store = {
  finpilotPrivacyConsentV1: privacyEngine.createConsent({ email: true }, 1000),
  finpilotAlertSettings: settings,
  finpilotAlertHistory: [],
  finpilotAlertEmailStatuses: {},
  finpilotAlertEmailLog: [],
  finpilotAlertEmailQueue: {}
};
const createdAlarms = [];
let fetchCount = 0;
let fetchDelayMs = 5;
const noopListener = { addListener() {} };
const clone = (value) => value === undefined ? undefined : structuredClone(value);
const sandbox = {
  console,
  AbortController,
  setTimeout,
  clearTimeout,
  URL,
  TextDecoder,
  FinPilotAlertPolicy: alertPolicy,
  FinPilotCandleDataEngine: candleDataEngine,
  FinPilotSetupPlanEngine: setupPlanEngine,
  FinPilotSetupReviewEngine: setupReviewEngine,
  FinPilotSetupQualityEngine: setupQualityEngine,
  FinPilotPrivacyEngine: privacyEngine,
  fetch: async (_url, options) => {
    fetchCount += 1;
    await new Promise((resolve) => setTimeout(resolve, fetchDelayMs));
    if (String(_url).includes("/statistics/charts/history")) {
      const timestamp = Math.floor((Date.now() - (7 * 60 * 60 * 1000)) / 1000);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            t: [timestamp],
            o: [102],
            h: [103],
            l: [101],
            c: [102],
            v: [1000]
          }
        })
      };
    }
    const request = JSON.parse(options.body);
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        ok: true,
        event_id: request.event.event_id,
        grouped_event_ids: request.event.grouped_event_ids
      })
    };
  },
  chrome: {
    runtime: { onMessage: noopListener, onConnect: noopListener },
    permissions: { contains: async () => true },
    alarms: {
      onAlarm: noopListener,
      create: (name, options) => createdAlarms.push({ name, options })
    },
    storage: {
      local: {
        get: async (keys) => {
          const names = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(names.map((key) => [key, clone(store[key])]));
        },
        set: async (values) => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          Object.assign(store, clone(values));
        }
      }
    }
  }
};

vm.createContext(sandbox);
vm.runInContext(source, sandbox);

function createAlert(symbol, eventId = symbol) {
  return {
    event_id: eventId,
    symbol,
    severity: "strong",
    triggered_rules: [
      { type: "volume_spike", value: 4, label: "Volume" },
      { type: "price_move", value: 1, label: "Price" }
    ],
    market_snapshot: { price: 100 }
  };
}

function createLifecycleFixtures(now) {
  const createdAt = now - (8 * 60 * 60 * 1000);
  const createPlan = (id) => setupPlanEngine.createSetupPlan({
    id,
    source: "widget",
    battle: {
      state: "buyer_dominant",
      side: "buyers",
      label: "buyers setup",
      observation: "Observed OHLCV battle state.",
      interpretation: "Interpretation remains conditional.",
      confidence: "medium",
      selected_bar: {
        symbol: "FPT",
        timeframe: "15",
        timestamp: new Date(createdAt - 60000).toISOString(),
        open: 100,
        high: 104,
        low: 98,
        close: 102
      }
    }
  }, createdAt);
  const expiringPlan = createPlan("background-expiring-plan");
  const reviewPlanResult = setupPlanEngine.evaluateSetupPlan(createPlan("background-review-plan"), {
    symbol: "FPT",
    timeframe: "15",
    price: 105,
    capturedAt: createdAt + 1000
  }, createdAt + 2000);
  const review = setupReviewEngine.createSetupReview(reviewPlanResult.plan, {
    symbol: "FPT",
    timeframe: "15",
    price: 105,
    capturedAt: createdAt + 1000
  }, createdAt + 3000);
  assert(expiringPlan && reviewPlanResult.plan && review, "could not create lifecycle sweep fixtures");
  return { expiringPlan, confirmedPlan: reviewPlanResult.plan, review };
}

async function main() {
  const sendResults = await Promise.all([
    sandbox.routeAlertEmail(createAlert("FPT")),
    sandbox.routeAlertEmail(createAlert("ACB"))
  ]);
  assert.strictEqual(fetchCount, 1, "hourly limit must allow only one concurrent webhook send");
  assert.strictEqual(sendResults.filter((result) => result.sent).length, 1, "only one concurrent alert should be sent");
  assert.strictEqual(sendResults.filter((result) => result.skipped).length, 1, "the second concurrent alert should be rate-limited");
  assert.strictEqual(store.finpilotAlertEmailLog.length, 1, "the persisted email log must retain the sent alert");

  store.finpilotAlertSettings = { ...settings, emailMode: "smart", emailHourlyLimit: 3, emailDailyLimit: 8 };
  store.finpilotAlertEmailQueue = {};
  await Promise.all([
    sandbox.routeAlertEmail(createAlert("FPT", "queue-1")),
    sandbox.routeAlertEmail(createAlert("FPT", "queue-2"))
  ]);
  const queuedEventIds = store.finpilotAlertEmailQueue.FPT.events
    .map((event) => event.event_id)
    .sort();
  assert.deepStrictEqual(
    queuedEventIds,
    ["queue-1", "queue-2"],
    "concurrent queue mutations must not lose events"
  );
  const queueAlarms = createdAlarms.filter((alarm) => alarm.name.startsWith("finpilot-alert-flush:"));
  assert.strictEqual(queueAlarms.length, 2, "each accepted queue mutation should refresh the symbol alarm");

  store.finpilotAlertEmailLog = [];
  const flushFetchStart = fetchCount;
  fetchDelayMs = 30;
  const flush = sandbox.flushQueuedAlertEmail("FPT");
  for (let attempt = 0; attempt < 20 && store.finpilotAlertEmailQueue.FPT.state !== "processing"; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  assert.strictEqual(store.finpilotAlertEmailQueue.FPT.state, "processing", "outbox batch must be claimed before send");
  assert.strictEqual(store.finpilotAlertEmailQueue.FPT.events.length, 2, "claimed events must remain durable while webhook is in flight");
  await flush;
  fetchDelayMs = 5;
  assert.strictEqual(fetchCount, flushFetchStart + 1, "grouped outbox batch should send once");
  assert.strictEqual(store.finpilotAlertEmailQueue.FPT, undefined, "sent batch should be removed only after acknowledgement");
  assert.strictEqual(store.finpilotAlertEmailStatuses["queue-1"].status, "sent", "first grouped event was not finalized");
  assert.strictEqual(store.finpilotAlertEmailStatuses["queue-2"].status, "sent", "second grouped event was not finalized");

  store.finpilotAlertEmailQueue = {};
  store.finpilotAlertEmailStatuses = {};
  const lifecycleResult = await sandbox.routeAlertEmail({
    event_id: "setup-lifecycle-smart",
    symbol: "FPT",
    severity: "attention",
    triggered_rules: [],
    market_snapshot: { price: 105, timeframe: "15" },
    source: "Setup Coach",
    setup_plan_id: "setup-plan-smart",
    setup_plan_status: "confirmed",
    email_status: "pending"
  });
  assert.strictEqual(lifecycleResult.queued, true, "smart mode rejected a setup lifecycle event after sanitization");
  const queuedLifecycle = store.finpilotAlertEmailQueue.FPT.events[0];
  assert.strictEqual(queuedLifecycle.setup_plan_id, "setup-plan-smart", "sanitizer dropped setup plan identity");
  assert.strictEqual(queuedLifecycle.setup_plan_status, "confirmed", "sanitizer dropped setup lifecycle status");
  assert.strictEqual(queuedLifecycle.source, "Setup Coach", "sanitizer dropped setup lifecycle source");

  const crashedEvent = createAlert("ACB", "crash-1");
  const staleLease = Date.now() - 1;
  store.finpilotAlertEmailQueue = {
    ACB: {
      scheduled_at_ms: staleLease,
      state: "processing",
      lease_expires_at_ms: staleLease,
      delivery_event_id: "ACB-stable-grouped",
      claimed_event_ids: ["crash-1"],
      updated_at_ms: staleLease,
      events: [crashedEvent]
    }
  };
  store.finpilotAlertEmailStatuses = {
    "crash-1": { status: "processing", updated_at_ms: staleLease, error: "" }
  };
  store.finpilotAlertHistory = [];
  const recoveryAlarmStart = createdAlarms.length;
  await sandbox.recoverPendingAlertEmails();
  assert(
    createdAlarms.slice(recoveryAlarmStart).some((alarm) => alarm.name === "finpilot-alert-flush:ACB"),
    "startup recovery must recreate an alarm for a stale outbox lease"
  );
  const crashFetchStart = fetchCount;
  await sandbox.flushQueuedAlertEmail("ACB");
  assert.strictEqual(fetchCount, crashFetchStart + 1, "expired lease recovery should retry exactly once");
  assert.strictEqual(store.finpilotAlertEmailQueue.ACB, undefined, "recovered batch was not finalized");
  assert.strictEqual(store.finpilotAlertEmailStatuses["crash-1"].status, "sent", "recovered event was not marked sent");

  const acknowledgedAt = Date.now() - 100;
  store.finpilotAlertEmailQueue = {
    FPT: {
      scheduled_at_ms: acknowledgedAt,
      state: "processing",
      lease_expires_at_ms: acknowledgedAt + 60000,
      delivery_event_id: "FPT-acked-grouped",
      claimed_event_ids: ["acked-1"],
      updated_at_ms: acknowledgedAt,
      events: [createAlert("FPT", "acked-1")]
    }
  };
  store.finpilotAlertEmailStatuses = {
    "acked-1": { status: "sent", updated_at_ms: acknowledgedAt, error: "" }
  };
  store.finpilotAlertEmailLog = [];
  const acknowledgedFetchStart = fetchCount;
  await sandbox.recoverPendingAlertEmails();
  assert.strictEqual(fetchCount, acknowledgedFetchStart, "acknowledged batch was sent again during recovery");
  assert.strictEqual(store.finpilotAlertEmailQueue.FPT, undefined, "acknowledged batch was not cleaned up");
  assert(
    store.finpilotAlertEmailLog.some((item) => item.event_id === "FPT-acked-grouped"),
    "recovery did not rebuild the missing rate-limit log after a persisted acknowledgement"
  );

  store.finpilotAlertSettings = {
    ...settings,
    emailMode: "smart",
    emailHourlyLimit: 100,
    emailDailyLimit: 100,
    emailCooldownMinutes: 0
  };
  const overflowEvents = Array.from({ length: 25 }, (_value, index) => createAlert("FPT", `overflow-${index + 1}`));
  store.finpilotAlertEmailQueue = {
    FPT: {
      scheduled_at_ms: Date.now() - 1,
      state: "queued",
      events: overflowEvents
    }
  };
  store.finpilotAlertEmailStatuses = Object.fromEntries(overflowEvents.map((event) => [
    event.event_id,
    { status: "queued", updated_at_ms: Date.now(), error: "" }
  ]));
  store.finpilotAlertEmailLog = [];
  await sandbox.flushQueuedAlertEmail("FPT");
  assert.strictEqual(store.finpilotAlertEmailQueue.FPT.events.length, 1, "events beyond one webhook batch were dropped");
  await sandbox.flushQueuedAlertEmail("FPT");
  assert.strictEqual(store.finpilotAlertEmailQueue.FPT, undefined, "remaining queued event was not delivered");
  assert(
    overflowEvents.every((event) => ["sent", "skipped", "failed"].includes(store.finpilotAlertEmailStatuses[event.event_id].status)),
    "not every queued event reached a terminal status"
  );

  store.finpilotAlertSettings = { ...settings, emailMode: "immediate", emailHourlyLimit: 10, emailDailyLimit: 20 };
  store.finpilotAlertEmailLog = [];
  store.finpilotAlertEmailStatuses = {};
  const pendingAlert = { ...createAlert("FPT", "pending-1"), email_status: "pending" };
  store.finpilotAlertHistory = [pendingAlert];
  const fetchBeforeRecovery = fetchCount;
  const recovery = sandbox.recoverPendingAlertEmails();
  await new Promise((resolve) => setTimeout(resolve, 1));
  store.finpilotAlertHistory = [createAlert("ACB", "content-write"), pendingAlert];
  await recovery;
  assert.strictEqual(fetchCount, fetchBeforeRecovery + 1, "pending outbox recovery did not send exactly one webhook");
  assert.strictEqual(store.finpilotAlertEmailStatuses["pending-1"].status, "sent", "pending alert status was not persisted separately");
  assert.deepStrictEqual(
    store.finpilotAlertHistory.map((item) => item.event_id),
    ["content-write", "pending-1"],
    "background email status persistence overwrote content alert history"
  );

  store.finpilotAlertEmailStatuses = {};
  store.finpilotAlertEmailLog = [];
  store.finpilotAlertEmailQueue = {};
  const duplicateFetchStart = fetchCount;
  await Promise.all([
    sandbox.routeAlertEmail(createAlert("FPT", "claim-1")),
    sandbox.routeAlertEmail(createAlert("FPT", "claim-1"))
  ]);
  assert.strictEqual(fetchCount, duplicateFetchStart + 1, "durable email claim allowed a duplicate webhook send");

  const lifecycleNow = Date.now();
  const fixtures = createLifecycleFixtures(lifecycleNow);
  store.finpilotSetupPlans = [fixtures.expiringPlan, fixtures.confirmedPlan];
  store.finpilotSetupReviews = [fixtures.review];
  store.finpilotSetupQualityRecords = [];
  store.finpilotAlertHistory = [];
  const sweepResult = await sandbox.sweepSetupLifecycle(lifecycleNow);
  assert.strictEqual(sweepResult.changed, true, "background lifecycle sweep did not persist changes");
  assert.strictEqual(sweepResult.expiredPlans, 1, "background lifecycle sweep did not expire the plan");
  assert.strictEqual(sweepResult.timedOutReviews, 1, "background lifecycle sweep did not time out the review");
  const expiredPlan = store.finpilotSetupPlans.find((plan) => plan.id === fixtures.expiringPlan.id);
  const timedOutReview = store.finpilotSetupReviews.find((review) => review.plan_id === fixtures.confirmedPlan.id);
  assert.strictEqual(expiredPlan.status, "expired", "hidden-tab plan did not expire");
  assert.strictEqual(expiredPlan.transition.snapshot_source, "none", "expiry sweep fabricated a market snapshot");
  assert.strictEqual(timedOutReview.status, "timed_out", "hidden-tab review did not time out");
  assert.strictEqual(timedOutReview.transition.snapshot_source, "last_known", "review sweep lost its verified pre-expiry snapshot");
  assert.strictEqual(timedOutReview.transition.price, 102, "review timeout did not preserve the last verified price");
  assert.strictEqual(store.finpilotAlertHistory.length, 2, "lifecycle sweep did not persist both in-app alerts");
  assert.strictEqual(store.finpilotSetupQualityRecords.length, 2, "lifecycle sweep did not preserve quality evidence");
  const repeatSweep = await sandbox.sweepSetupLifecycle(lifecycleNow + 1000);
  assert.strictEqual(repeatSweep.changed, false, "terminal setup state changed twice");
  assert.strictEqual(store.finpilotAlertHistory.length, 2, "repeat sweep duplicated lifecycle alerts");

  console.log("Background alert concurrency regression passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
