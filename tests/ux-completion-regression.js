"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "content.js"), "utf8");
const styles = fs.readFileSync(path.join(root, "styles.css"), "utf8");

function extractFunction(name) {
  const match = new RegExp(`\\b(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(source);
  if (!match) throw new Error(`Missing function ${name}`);
  const start = match.index;
  const bodyStart = source.indexOf("{", start);
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let index = bodyStart; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = null;
      continue;
    }
    if (["'", '"', "`"].includes(character)) {
      quote = character;
      continue;
    }
    if (character === "{") depth += 1;
    if (character === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`Unclosed function ${name}`);
}

function compile(names, globals) {
  const context = vm.createContext({ ...globals, result: null });
  new vm.Script(`${names.map(extractFunction).join("\n")}\nresult = { ${names.join(", ")} };`).runInContext(context);
  return { context, functions: context.result };
}

assert(source.includes('const F0_ONBOARDING_STORAGE_KEY = "finpilotF0Onboarding"'), "F0 onboarding persistence key is missing");
assert(source.includes('role="dialog" aria-modal="true"'), "F0 onboarding is not exposed as a modal dialog");
assert(source.includes("Bước 1 · Đọc nến") && source.includes("Bước 2 · Theo dõi setup") && source.includes("Bước 3 · Radar"), "F0 onboarding does not contain exactly three product steps");
assert(source.includes('aria-haspopup="menu"') && source.includes('role="menuitem"'), "Panel menu ARIA contract is missing");
assert(source.includes('["ArrowDown", "ArrowUp", "Home", "End"]'), "Panel menu keyboard navigation is missing");
assert(source.includes("trapDialogFocus"), "Dialog focus trap is missing");
assert(source.includes('const RADAR_ALERT_UI_STORAGE_KEY = "finpilotAlertUiState"'), "Alert UI state persistence key is missing");
assert(source.includes("fp-alert-filter") && source.includes("fp-alert-read") && source.includes("fp-alert-snooze"), "Alert read/filter/snooze controls are missing");
assert(source.includes('action: "create_plan"'), "Setup creation is not delegated to the serialized background mutation path");
assert(!source.includes("setInterval(syncDockHost, 300)"), "High-frequency dock DOM polling is still present");
assert(source.includes("state.dockObserver = new MutationObserver") && source.includes("scheduleDockSync(500)"), "Dock tracking was not converted to observer/debounce");
assert(source.includes('updateSourceBadge("Demo", "demo"') && source.includes('return "SSI live"'), "Demo and real source badges are not distinct");
assert(styles.includes(".fp-onboarding-dialog") && styles.includes(".fp-alert-filters"), "Onboarding or alert UX styles are missing");
assert(styles.includes(".fp-chat-menu-item:focus-visible"), "Visible keyboard focus styling is missing");
const onboardingLayerRules = [...styles.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((match) => match[1].trim() === "#finpilot-extension-root .fp-onboarding-layer")
  .map((match) => match[2]).join("\n");
assert(/pointer-events:\s*auto\s*;/.test(onboardingLayerRules), "Onboarding must accept pointer events instead of inheriting pointer-events: none from the root");
assert(source.includes('class="fp-onboarding-close" type="button" aria-label="Đóng hướng dẫn"'), "Onboarding must expose a labelled close button");
assert(source.includes('target.closest(".fp-onboarding-skip, .fp-onboarding-close")'), "Close must use the same dismissal path as Skip");

(async () => {
  const onboardingWrites = [];
  const onboardingState = {
    chatMode: "f0",
    onboarding: { loaded: false, open: false, step: 0, completed: false }
  };
  let storedOnboarding = null;
  const onboarding = compile([
    "loadF0Onboarding",
    "advanceF0Onboarding",
    "completeF0Onboarding"
  ], {
    state: onboardingState,
    F0_ONBOARDING_STORAGE_KEY: "finpilotF0Onboarding",
    F0_ONBOARDING_VERSION: 1,
    renderF0Onboarding() {},
    showToast() {},
    getRoot: () => null,
    window: { setTimeout() {} },
    chrome: {
      storage: {
        local: {
          get: async () => ({ finpilotF0Onboarding: storedOnboarding }),
          set: async (value) => onboardingWrites.push(value)
        }
      }
    },
    console
  }).functions;
  await onboarding.loadF0Onboarding();
  assert.strictEqual(onboardingState.onboarding.open, true, "First-run F0 onboarding did not open");
  await onboarding.advanceF0Onboarding(1);
  assert.strictEqual(onboardingState.onboarding.step, 1, "Next did not advance onboarding");
  await onboarding.advanceF0Onboarding(-1);
  assert.strictEqual(onboardingState.onboarding.step, 0, "Back did not return to the first step");
  await onboarding.advanceF0Onboarding(1);
  await onboarding.advanceF0Onboarding(1);
  await onboarding.advanceF0Onboarding(1);
  assert.strictEqual(onboardingState.onboarding.open, false, "Finishing onboarding did not close it");
  assert.strictEqual(onboardingWrites[0].finpilotF0Onboarding.version, 1, "Onboarding schema version was not persisted");
  onboardingState.onboarding.open = true;
  await onboarding.completeF0Onboarding("skipped");
  assert.strictEqual(onboardingState.onboarding.open, false, "Skip/Close did not close onboarding");
  assert.strictEqual(onboardingWrites[1].finpilotF0Onboarding.completion_reason, "skipped", "Skip/Close must persist dismissal");
  storedOnboarding = { version: 1, completed: true };
  onboardingState.onboarding.completed = false;
  await onboarding.loadF0Onboarding();
  assert.strictEqual(onboardingState.onboarding.open, false, "Completed onboarding opened again");

  const failedFixtureState = { data: { stale: true }, dataReady: true, demoFixtureStatus: "ready" };
  const fixtureStatuses = [];
  const fixture = compile(["loadDemoFixture"], {
    state: failedFixtureState,
    loadMockData: async () => { throw new Error("missing fixture"); },
    validateData() {},
    setDataState: (status) => fixtureStatuses.push(status),
    console: { warn() {} }
  }).functions;
  assert.strictEqual(await fixture.loadDemoFixture(), false, "Invalid demo fixture did not fail closed");
  assert.strictEqual(failedFixtureState.data, null, "Invalid demo fixture data remained available");
  assert.strictEqual(failedFixtureState.demoFixtureStatus, "unavailable", "Invalid demo fixture status is ambiguous");
  assert.deepStrictEqual(fixtureStatuses, ["loading", "error"], "Fixture failure changed the whole UI boot contract");

  let setupWriteCount = 0;
  let quotaToast = "";
  const setupButton = { disabled: true };
  const quotaPlan = {
    id: "quota-plan",
    symbol: "FPT",
    timeframe: "1D",
    anchor: { timestamp: "2026-07-29T07:00:00.000Z", close: 100 }
  };
  const quotaHarness = compile(["createAndStoreSetupPlan"], {
    state: { setupPlans: [], setupQualityRecords: [] },
    globalThis: {
      FinPilotSetupPlanEngine: {
        STRATEGY_VERSION: "setup-coach-v2",
        createSetupPlan: () => quotaPlan,
        normalizeSetupPlans: (plans) => plans,
        assessSetupPlanQuota: () => ({ can_create: false, active_count: 200, limit: 200 })
      },
      FinPilotSetupQualityEngine: null
    },
    findWatchingSetupPlan: () => null,
    queueSetupPlanStorageMutation: async (callback) => callback(),
    readStoredSetupPlans: async () => [{ id: "existing" }],
    readStoredSetupQualityRecords: async () => [],
    syncSetupTrackButton() {},
    syncSetupTrackingControls() {},
    renderChatPanel() {},
    ensureRadarForSetupPlans: async () => false,
    sendRuntimeMessage: async (message) => {
      assert.strictEqual(message?.type, "FINPILOT_SETUP_MUTATE");
      assert.strictEqual(message?.action, "create_plan");
      return {
        ok: true,
        result: {
          created: false,
          quotaBlocked: true,
          quota: { can_create: false, active_count: 200, limit: 200 },
          plan: null,
          plans: [],
          reviews: [],
          qualityRecords: []
        }
      };
    },
    formatSetupPlanTimeframe: (value) => value,
    showToast: (title) => { quotaToast = title; },
    SETUP_PLANS_STORAGE_KEY: "finpilotSetupPlans",
    SETUP_QUALITY_STORAGE_KEY: "finpilotSetupQualityRecords",
    chrome: { storage: { local: { set: async () => { setupWriteCount += 1; } } } },
    console
  }).functions;
  const blockedPlan = await quotaHarness.createAndStoreSetupPlan({
    symbol: "FPT",
    timeframe: "1D",
    selected: { timestamp: quotaPlan.anchor.timestamp }
  }, setupButton);
  assert.strictEqual(blockedPlan, null, "Setup quota still allowed a new active plan");
  assert.strictEqual(setupWriteCount, 0, "Setup quota path wrote storage or deleted an existing plan");
  assert.strictEqual(setupButton.disabled, false, "Setup quota path left the UI control disabled");
  assert.match(quotaToast, /giới hạn setup/, "Setup quota did not explain how to recover capacity");

  const writes = [];
  let rejectWrite = false;
  const alertState = {
    radarAlerts: [
      { event_id: "strong-1", severity: "strong" },
      { event_id: "attention-1", severity: "attention" }
    ],
    radarAlertUi: { readEventIds: [], snoozedUntil: {}, filter: "all" },
    radarUnread: 0,
    radarSnoozeTimer: null,
    chatOpen: false,
    chatView: "alerts"
  };
  const alertHarness = compile([
    "normalizeRadarAlertUiState",
    "serializeRadarAlertUiState",
    "isRadarAlertRead",
    "isRadarAlertSnoozed",
    "countUnreadRadarAlerts",
    "filterRadarAlerts",
    "syncRadarUnreadCount",
    "scheduleRadarSnoozeRefresh",
    "updateRadarAlertUi",
    "setRadarAlertFilter",
    "setRadarAlertRead",
    "markAllRadarAlertsRead",
    "setRadarAlertSnoozed"
  ], {
    state: alertState,
    RADAR_ALERT_UI_STORAGE_KEY: "finpilotAlertUiState",
    RADAR_SNOOZE_DURATION_MS: 60 * 60 * 1000,
    syncLauncherAlertState() {},
    renderChatPanel() {},
    showToast() {},
    getRoot: () => null,
    window: {
      clearTimeout() {},
      setTimeout() { return 1; }
    },
    chrome: {
      storage: {
        local: {
          set: async (value) => {
            if (rejectWrite) throw new Error("storage unavailable");
            writes.push(value);
          }
        }
      }
    },
    console: { warn() {} }
  }).functions;

  alertHarness.syncRadarUnreadCount();
  assert.strictEqual(alertState.radarUnread, 2, "Unread count did not derive from persisted alert state");
  await alertHarness.setRadarAlertRead("strong-1", true);
  assert.strictEqual(alertState.radarUnread, 1, "Mark-as-read did not update unread count");
  await alertHarness.setRadarAlertSnoozed("attention-1", true);
  assert.strictEqual(alertState.radarUnread, 0, "Snoozed alert still contributed to the launcher badge");
  await alertHarness.setRadarAlertFilter("snoozed");
  assert.deepStrictEqual(alertHarness.filterRadarAlerts().map((item) => item.event_id), ["attention-1"], "Snoozed filter returned the wrong alert set");
  assert.strictEqual(writes.at(-1).finpilotAlertUiState.schema_version, "finpilot-alert-ui-v1", "Alert UI schema was not persisted");

  const previousFilter = alertState.radarAlertUi.filter;
  rejectWrite = true;
  await alertHarness.setRadarAlertFilter("strong");
  assert.strictEqual(alertState.radarAlertUi.filter, previousFilter, "Failed alert UI persistence did not roll state back");

  console.log("UX completion regression passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
