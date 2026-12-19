const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const content = fs.readFileSync(path.join(root, "content.js"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const setupEngine = require("../setup-plan-engine.js");
const reviewEngine = require("../setup-review-engine.js");
const qualityEngine = require("../setup-quality-engine.js");
const alertPolicy = require("../alert-policy.js");
const candleDataEngine = require("../candle-data-engine.js");
const privacyEngine = require("../privacy-engine.js");
const { createRadarController, normalizeSettings } = require("../radar-engine.js");

const contentEntry = manifest.content_scripts.find((entry) => entry.js?.includes("content.js"));
assert(contentEntry, "content script entry is missing");
assert(
  contentEntry.js.indexOf("setup-plan-engine.js") < contentEntry.js.indexOf("content.js"),
  "setup plan engine must load before content.js"
);
assert(
  contentEntry.js.indexOf("setup-plan-engine.js") < contentEntry.js.indexOf("setup-review-engine.js")
    && contentEntry.js.indexOf("setup-review-engine.js") < contentEntry.js.indexOf("setup-quality-engine.js")
    && contentEntry.js.indexOf("setup-quality-engine.js") < contentEntry.js.indexOf("content.js"),
  "setup review and quality engines must load after the plan engine and before content.js"
);
assert(content.includes('const SETUP_PLANS_STORAGE_KEY = "finpilotSetupPlans"'), "setup storage key is missing");
assert(content.includes('const SETUP_REVIEWS_STORAGE_KEY = "finpilotSetupReviews"'), "setup review storage key is missing");
assert(content.includes('const SETUP_QUALITY_STORAGE_KEY = "finpilotSetupQualityRecords"'), "setup quality storage key is missing");
assert(content.includes("fp-setup-track"), "widget setup tracking button is missing");
assert(content.includes("fp-signal-track"), "Battle Beacon setup tracking button is missing");
assert(content.includes('onSnapshot: handleRadarSnapshot'), "Radar snapshots are not wired to setup evaluation");
assert(content.includes('state.chatView === "plans"'), "tracked setup center is missing");
assert(content.includes("handleSetupPlanAlert"), "setup transition alert handler is missing");
assert(content.includes('type: "FINPILOT_SETUP_MUTATE"'), "setup mutations are not serialized by the background service worker");
assert(content.includes("changes[RADAR_SETTINGS_STORAGE_KEY]"), "Radar settings are not synchronized across tabs");

const handlerStart = content.indexOf("  async function handleRadarSnapshot(");
const handlerEnd = content.indexOf("\n  async function handleRadarAlert(", handlerStart);
assert(handlerStart >= 0 && handlerEnd > handlerStart, "could not isolate setup snapshot integration");
const timeframeNormalizerStart = content.indexOf("  function normalizeSetupTimeframeIdentity(");
const timeframeNormalizerEnd = content.indexOf("\n  async function trackCurrentWidgetSetup(", timeframeNormalizerStart);
assert(timeframeNormalizerStart >= 0 && timeframeNormalizerEnd > timeframeNormalizerStart, "could not isolate setup timeframe normalization");

const now = Date.parse("2026-07-24T02:00:00.000Z");
const plan = setupEngine.createSetupPlan({
  id: "integration-fpt",
  source: "widget",
  symbol: "FPT",
  timeframe: "1D",
  selected: {
    symbol: "FPT",
    timeframe: "1D",
    timestamp: "2026-07-23T07:00:00.000Z",
    open: 100,
    high: 104,
    low: 98,
    close: 102
  },
  battle: {
    available: true,
    state: "buyer_dominant",
    side: "buyers",
    label: "Bên mua tạm chiếm ưu thế",
    observation: "Thân nến tăng và đóng gần vùng cao.",
    interpretation: "Chỉ xác nhận khi giá vượt đỉnh nến.",
    confidence: "medium",
    confirmation: { label: "Vượt đỉnh nến 104" },
    invalidation: { label: "Đóng dưới nửa thân nến 101" }
  }
}, now);
assert(plan, "integration setup could not be created");

const storage = {
  finpilotSetupPlans: [plan],
  finpilotSetupReviews: [],
  finpilotSetupQualityRecords: [qualityEngine.createSetupQualityRecord(plan, {
    symbol: "FPT",
    timeframe: "1D",
    price: plan.anchor.close,
    capturedAt: plan.created_at
  }, now)].filter(Boolean),
  finpilotAlertHistory: [],
  finpilotAlertSettings: { emailEnabled: false },
  finpilotAlertEmailStatuses: {},
  finpilotSetupLifecycleHealth: null
};
const state = {
  setupPlans: setupEngine.normalizeSetupPlans(storage.finpilotSetupPlans),
  setupReviews: [],
  setupQualityRecords: qualityEngine.normalizeSetupQualityRecords(storage.finpilotSetupQualityRecords),
  radarAlerts: [],
  radarAlertHistory: [],
  radarUnread: 0,
  chatOpen: false,
  chatView: "chat"
};
const backgroundSource = fs.readFileSync(path.join(root, "background.js"), "utf8");
const noopListener = { addListener() {} };
const clone = (value) => value === undefined ? undefined : structuredClone(value);
const backgroundSandbox = {
  console,
  AbortController,
  URL,
  TextDecoder,
  Intl,
  setTimeout,
  clearTimeout,
  FinPilotAlertPolicy: alertPolicy,
  FinPilotCandleDataEngine: candleDataEngine,
  FinPilotSetupPlanEngine: setupEngine,
  FinPilotSetupReviewEngine: reviewEngine,
  FinPilotSetupQualityEngine: qualityEngine,
  FinPilotPrivacyEngine: privacyEngine,
  fetch: async () => { throw new Error("network is not expected"); },
  chrome: {
    runtime: { onMessage: noopListener, onConnect: noopListener, onStartup: noopListener, onInstalled: noopListener },
    alarms: { onAlarm: noopListener, create() {} },
    storage: {
      onChanged: noopListener,
      local: {
        get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((key) => [key, clone(storage[key])])),
        set: async (values) => Object.assign(storage, clone(values))
      }
    }
  }
};
vm.createContext(backgroundSandbox);
vm.runInContext(backgroundSource, backgroundSandbox, { filename: "background.js" });
const sandbox = {
  console,
  globalThis: {
    FinPilotSetupPlanEngine: setupEngine,
    FinPilotSetupReviewEngine: reviewEngine,
    FinPilotSetupQualityEngine: qualityEngine
  },
  state,
  MAX_SETUP_PLANS: 50,
  MAX_SETUP_REVIEWS: 50,
  MAX_SETUP_QUALITY_RECORDS: 100,
  DEFAULT_TIMEFRAME: "1D",
  SETUP_PLANS_STORAGE_KEY: "finpilotSetupPlans",
  SETUP_REVIEWS_STORAGE_KEY: "finpilotSetupReviews",
  SETUP_QUALITY_STORAGE_KEY: "finpilotSetupQualityRecords",
  RADAR_HISTORY_STORAGE_KEY: "finpilotAlertHistory",
  normalizeTicker: (value) => String(value || "").replace(/^[A-Z]+:/i, "").trim().toUpperCase(),
  sendRuntimeMessage: async (message) => {
    if (message?.type !== "FINPILOT_SETUP_MUTATE") return { ok: false, error: "unexpected message" };
    try {
      const result = await backgroundSandbox.mutateSetupFromContent(message.action, message.payload);
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  },
  chrome: {
    storage: {
      local: {
        async get(keys) {
          return Object.fromEntries(keys.map((key) => [key, JSON.parse(JSON.stringify(storage[key]))]));
        },
        async set(values) {
          Object.assign(storage, JSON.parse(JSON.stringify(values)));
        }
      }
    }
  },
  syncSetupTrackingControls: () => {},
  renderChatPanel: () => {},
  syncLauncherAlertState: () => {},
  syncRadarUnreadCount: () => { state.radarUnread = state.radarAlerts.length; },
  syncRadarAlertHistory: (history) => {
    state.radarAlertHistory = history;
    state.radarAlerts = history;
  },
  showToast: () => {},
  formatPrice: (value) => String(value),
  formatSetupMetricPercent: (value) => `${Number(value).toFixed(2)}%`
};
vm.createContext(sandbox);
vm.runInContext(
  `${content.slice(timeframeNormalizerStart, timeframeNormalizerEnd)}\n${content.slice(handlerStart, handlerEnd)}\nthis.handleRadarSnapshot = handleRadarSnapshot;`,
  sandbox
);

(async () => {
  let clock = now + 1000;
  let currentPrice = 104.2;
  const controller = createRadarController({
    settings: normalizeSettings({ enabled: true }),
    now: () => clock,
    isActive: () => true,
    readSnapshot: () => [{
      symbol: "FPT",
      matched_price: currentPrice,
      volume: 1000000,
      captured_at_ms: clock
    }],
    onSnapshot: sandbox.handleRadarSnapshot
  });

  await controller.sampleNow();
  assert.strictEqual(state.setupPlans[0].status, "confirmed", "Radar snapshot did not confirm the setup");
  assert.strictEqual(storage.finpilotSetupPlans[0].status, "confirmed", "confirmed setup was not persisted");
  assert.strictEqual(state.radarAlerts.length, 1, "setup transition did not create an in-app alert");
  assert.strictEqual(storage.finpilotAlertHistory.length, 1, "setup alert was not persisted");
  assert.strictEqual(state.radarUnread, 1, "setup alert did not update unread state");
  assert.strictEqual(state.radarAlerts[0].setup_plan_id, plan.id);
  assert.strictEqual(state.radarAlerts[0].email_status, "pending", "setup alert was not persisted before email routing");
  assert.strictEqual(state.setupReviews.length, 1, "confirmed setup did not start a Setup Coach review");
  assert.strictEqual(state.setupReviews[0].status, "tracking");
  assert.strictEqual(storage.finpilotSetupReviews.length, 1, "Setup Coach review was not persisted");
  assert.strictEqual(state.setupQualityRecords.length, 1, "Setup Quality record was not kept in state");
  assert.strictEqual(storage.finpilotSetupQualityRecords[0].latest_plan_status, "confirmed");
  assert.strictEqual(storage.finpilotSetupQualityRecords[0].latest_review_status, "tracking");
  assert.deepStrictEqual(
    storage.finpilotSetupQualityRecords[0].evidence.map((item) => item.stage),
    ["watching", "plan_transition", "review_created"],
    "Setup Quality evidence did not capture the tracked and confirmed lifecycle"
  );

  clock += 1000;
  currentPrice = 105;
  await controller.sampleNow();
  assert.strictEqual(state.radarAlerts.length, 1, "terminal setup emitted a duplicate alert");
  assert.strictEqual(storage.finpilotAlertHistory.length, 1, "duplicate setup alert was persisted");

  clock += 1000;
  currentPrice = 108;
  await controller.sampleNow();
  assert.strictEqual(state.setupReviews[0].status, "follow_through", "Setup Coach did not detect follow-through");
  assert.strictEqual(state.radarAlerts.length, 2, "Setup Coach follow-through did not create an alert");
  assert.strictEqual(state.radarAlerts[0].setup_review_status, "follow_through");
  assert.strictEqual(storage.finpilotAlertHistory.length, 2, "Setup Coach alert was not persisted");
  assert.strictEqual(storage.finpilotSetupQualityRecords[0].latest_review_status, "follow_through");
  assert.strictEqual(
    storage.finpilotSetupQualityRecords[0].evidence.filter((item) => item.stage === "review_transition").length,
    1,
    "Setup Quality evidence did not capture the review outcome"
  );

  const sellerPlan = setupEngine.createSetupPlan({
    id: "integration-acb",
    source: "battle_beacon",
    selected: {
      symbol: "ACB",
      timeframe: "1D",
      timestamp: "2026-07-23T07:00:00.000Z",
      open: 100,
      high: 104,
      low: 98,
      close: 102
    },
    battle: {
      state: "seller_dominant",
      side: "sellers",
      label: "Bên bán tạm chiếm ưu thế",
      observation: "Giá đóng gần vùng thấp.",
      interpretation: "Setup bị bác bỏ nếu giá vượt lại vùng giữa nến.",
      confidence: "medium"
    }
  }, clock);
  const expiringPlan = setupEngine.createSetupPlan({
    id: "integration-vnm",
    source: "widget",
    expiresAt: clock + 1000,
    selected: {
      symbol: "VNM",
      timeframe: "1D",
      timestamp: "2026-07-23T07:00:00.000Z",
      open: 100,
      high: 104,
      low: 98,
      close: 102
    },
    battle: {
      state: "contested",
      side: "balanced",
      label: "Hai bên đang giằng co",
      observation: "Giá còn nằm trong biên nến.",
      interpretation: "Chờ giá thoát biên hoặc setup hết hạn.",
      confidence: "medium"
    }
  }, clock);
  state.setupPlans = setupEngine.normalizeSetupPlans([sellerPlan, expiringPlan, ...state.setupPlans]);
  storage.finpilotSetupPlans = JSON.parse(JSON.stringify(state.setupPlans));
  const sellerSnapshot = { symbol: "ACB", price: 101.2, capturedAt: clock + 500 };
  await Promise.all([
    sandbox.handleRadarSnapshot(sellerSnapshot),
    sandbox.handleRadarSnapshot(sellerSnapshot)
  ]);
  assert.strictEqual(state.setupPlans.find((item) => item.id === sellerPlan.id).status, "invalidated");
  assert.strictEqual(state.radarAlerts.filter((item) => item.setup_plan_id === sellerPlan.id).length, 1, "concurrent tabs emitted a duplicate setup transition");
  await sandbox.handleRadarSnapshot({ symbol: "VNM", price: 101, capturedAt: clock + 2000 });
  assert.strictEqual(state.setupPlans.find((item) => item.id === expiringPlan.id).status, "expired");
  assert.strictEqual(state.radarAlerts.length, 4, "plan and review lifecycle alerts were not all emitted");
  assert.strictEqual(storage.finpilotAlertHistory.length, 4, "full Setup Coach alert lifecycle was not persisted");
  assert.strictEqual(storage.finpilotSetupQualityRecords.length, 3, "quality records were not created for all setup outcomes");

  const reloaded = setupEngine.normalizeSetupPlans(storage.finpilotSetupPlans);
  assert.strictEqual(reloaded.length, 3);
  assert.strictEqual(reloaded.find((item) => item.id === plan.id).status, "confirmed", "confirmed setup did not survive storage reload");
  assert.strictEqual(reloaded.find((item) => item.id === sellerPlan.id).status, "invalidated", "invalidated setup did not survive storage reload");
  assert.strictEqual(reloaded.find((item) => item.id === expiringPlan.id).status, "expired", "expired setup did not survive storage reload");
  const reloadedReviews = reviewEngine.normalizeSetupReviews(storage.finpilotSetupReviews);
  assert.strictEqual(reloadedReviews.length, 1, "Setup Coach review did not survive storage reload");
  assert.strictEqual(reloadedReviews[0].status, "follow_through");

  const qualitySummary = qualityEngine.buildSetupQualitySummary(reloaded, reloadedReviews, storage.finpilotSetupQualityRecords);
  assert.strictEqual(qualitySummary.total, 3);
  assert.strictEqual(qualitySummary.confirmed, 1);
  assert.strictEqual(qualitySummary.invalidated, 1);
  assert.strictEqual(qualitySummary.expired, 1);
  assert(qualitySummary.evidence_count >= 6, "quality summary did not count lifecycle evidence");
  const qualityExport = qualityEngine.buildSetupQualityExport(
    reloaded,
    reloadedReviews,
    storage.finpilotSetupQualityRecords,
    clock + 3000
  );
  const replay = qualityEngine.replaySetupQualityExport(qualityExport);
  assert.strictEqual(replay.ok, true, `quality replay failed: ${JSON.stringify(replay)}`);

  const createConcurrentPlan = (id, symbol, anchorTimestamp) => setupEngine.createSetupPlan({
    id,
    source: "widget",
    selected: {
      symbol,
      timeframe: "1D",
      timestamp: anchorTimestamp,
      open: 100,
      high: 104,
      low: 98,
      close: 102
    },
    battle: {
      state: "buyer_dominant",
      side: "buyers",
      label: "Buyers hold",
      observation: "Closed candle remains constructive.",
      interpretation: "Wait for deterministic confirmation.",
      confidence: "medium",
      confirmation: { type: "price_above", price: 104, label: "Above 104" },
      invalidation: { type: "price_below", price: 101, label: "Below 101" }
    }
  }, clock + 4000);
  const concurrentPlans = [
    createConcurrentPlan("concurrent-hpg", "HPG", "2026-07-23T08:00:00.000Z"),
    createConcurrentPlan("concurrent-mwg", "MWG", "2026-07-23T08:15:00.000Z")
  ];
  assert(concurrentPlans.every(Boolean), "concurrent setup fixtures are invalid");
  storage.finpilotSetupPlans = [];
  storage.finpilotSetupReviews = [];
  storage.finpilotSetupQualityRecords = [];
  await Promise.all(concurrentPlans.map((concurrentPlan) => backgroundSandbox.mutateSetupFromContent(
    "create_plan",
    { plan: concurrentPlan, now: clock + 5000 }
  )));
  assert.deepStrictEqual(
    storage.finpilotSetupPlans.map((item) => item.id).sort(),
    ["concurrent-hpg", "concurrent-mwg"],
    "serialized background setup mutations lost a concurrent create"
  );
  assert.strictEqual(storage.finpilotSetupQualityRecords.length, 2, "concurrent setup creation lost quality evidence");

  controller.stop();
  console.log("Setup plan integration regression passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
