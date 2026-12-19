const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const radarEngine = require("../radar-engine.js");

const source = fs.readFileSync(path.resolve(__dirname, "..", "content.js"), "utf8");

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

function compile(globals) {
  const context = vm.createContext({ ...globals, result: null });
  new vm.Script(`${extractFunction("isDuplicateRadarAlert")}\n${extractFunction("insertRadarAlertHistory")}\n${extractFunction("patchRadarAlertEmailStatus")}\n${extractFunction("handleRadarAlert")}\nresult = handleRadarAlert;`).runInContext(context);
  return context.result;
}

function createHarness(initialHistory = []) {
  let history = initialHistory.map((item) => ({ ...item }));
  let mutationTail = Promise.resolve();
  const calls = { launcher: 0, toast: 0, render: 0, email: 0 };
  const state = {
    radarSettings: { emailEnabled: false, cooldownMinutes: 45 },
    radarAlerts: history,
    radarUnread: 0,
    chatOpen: false,
    chatView: "chat"
  };
  const mutateStoredRadarHistory = (mutator) => {
    const run = async () => {
      history = await mutator(history.map((item) => ({ ...item })));
      return history.map((item) => ({ ...item }));
    };
    mutationTail = mutationTail.then(run, run);
    return mutationTail;
  };
  const handleRadarAlert = compile({
    state,
    mutateStoredRadarHistory,
    insertRadarAlertHistory: async (alert) => {
      const current = history.map((item) => ({ ...item }));
      const duplicate = current.some((item) => (
        item.event_id === alert.event_id
        || (item.symbol === alert.symbol && item.signal_type === alert.signal_type)
      ));
      if (duplicate) return { inserted: false, history: current };
      history = [{ ...alert }, ...current];
      return { inserted: true, history: history.map((item) => ({ ...item })) };
    },
    patchRadarAlertEmailStatus: async (eventId, status, error) => ({
      history: history.map((item) => item.event_id === eventId
        ? { ...item, email_status: status, email_error: error }
        : item)
    }),
    syncRadarAlertHistory: (next) => { state.radarAlerts = next; },
    syncLauncherAlertState: () => { calls.launcher += 1; },
    syncRadarUnreadCount: () => {
      state.radarUnread = state.radarAlerts.length;
      calls.launcher += 1;
    },
    showToast: () => { calls.toast += 1; },
    renderChatPanel: () => { calls.render += 1; },
    sendRuntimeMessage: async (message) => {
      if (message?.type === "FINPILOT_ALERT_HISTORY_MUTATE") {
        const run = async () => {
          if (message.action === "insert") {
            const alert = message.payload.alert;
            const duplicate = history.some((item) => (
              item.event_id === alert.event_id
              || (item.symbol === alert.symbol && item.signal_type === alert.signal_type)
            ));
            if (!duplicate) history = [{ ...alert }, ...history];
            return { ok: true, result: { inserted: !duplicate, history: history.map((item) => ({ ...item })) } };
          }
          history = history.map((item) => item.event_id === message.payload.eventId
            ? { ...item, email_status: message.payload.status, email_error: message.payload.error || "" }
            : item);
          return { ok: true, result: { updated: true, history: history.map((item) => ({ ...item })) } };
        };
        mutationTail = mutationTail.then(run, run);
        return mutationTail;
      }
      calls.email += 1;
      return { ok: true, result: { sent: true } };
    },
    FinPilotRadarEngine: radarEngine,
    console
  });
  return { calls, handleRadarAlert, state, getHistory: () => history };
}

function alertFixture() {
  return {
    event_id: "radar:FPT:buying_pressure:price_move+volume_spike:100",
    symbol: "FPT",
    detected_at: "2026-07-24T00:44:59.999Z",
    severity: "strong",
    signal_type: "buying_pressure",
    triggered_rules: [
      { type: "price_move", label: "Giá tăng nhanh" },
      { type: "volume_spike", label: "Khối lượng tăng" }
    ]
  };
}

(async () => {
  const alert = alertFixture();
  const duplicate = createHarness([{ ...alert, email_status: "local" }]);
  await duplicate.handleRadarAlert(alert);
  assert.strictEqual(duplicate.getHistory().length, 1, "A duplicate event_id was appended to history");
  assert.strictEqual(duplicate.state.radarUnread, 0, "A duplicate event increased unread count");
  assert.strictEqual(duplicate.calls.toast, 0, "A duplicate event displayed another toast");

  const concurrent = createHarness();
  await Promise.all([
    concurrent.handleRadarAlert(alert),
    concurrent.handleRadarAlert({ ...alert })
  ]);
  assert.strictEqual(concurrent.getHistory().length, 1, "Concurrent tabs stored the same Radar event twice");
  assert.strictEqual(concurrent.state.radarUnread, 1, "Concurrent duplicate alerts increased unread more than once");
  assert.strictEqual(concurrent.calls.toast, 1, "Concurrent duplicate alerts displayed more than one toast");
  assert.strictEqual(concurrent.calls.email, 0, "Email was sent while email alerts were disabled");

  const crossBucket = createHarness([alert]);
  await crossBucket.handleRadarAlert({
    ...alert,
    event_id: "radar:FPT:buying_pressure:price_move+volume_spike:101",
    detected_at: "2026-07-24T00:45:00.001Z"
  });
  assert.strictEqual(crossBucket.getHistory().length, 1, "Cooldown boundary stored the same Radar signal twice");
  assert.strictEqual(crossBucket.calls.toast, 0, "Cooldown boundary displayed a duplicate toast");

  const failedState = {
    radarSettings: { emailEnabled: false, cooldownMinutes: 45 },
    radarAlerts: [],
    radarUnread: 0,
    chatOpen: false,
    chatView: "chat"
  };
  let failedToast = 0;
  const failed = compile({
    state: failedState,
    insertRadarAlertHistory: async () => { throw new Error("storage unavailable"); },
    patchRadarAlertEmailStatus: async () => ({ history: [] }),
    syncRadarAlertHistory: (next) => { failedState.radarAlerts = next; },
    syncLauncherAlertState: () => {},
    syncRadarUnreadCount: () => { failedState.radarUnread = failedState.radarAlerts.length; },
    showToast: () => { failedToast += 1; },
    renderChatPanel: () => {},
    sendRuntimeMessage: async (message) => {
      if (message?.type === "FINPILOT_ALERT_HISTORY_MUTATE") throw new Error("storage unavailable");
      return { ok: true };
    },
    FinPilotRadarEngine: radarEngine,
    console: { warn: () => {} }
  });
  await assert.rejects(failed(alert), /storage unavailable/, "Storage failure must reach Radar for retry");
  assert.strictEqual(failedState.radarUnread, 0, "Failed persistence still increased unread count");
  assert.strictEqual(failedToast, 0, "Failed persistence displayed an alert that was not stored");

  console.log("Radar content dedup regression passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
