const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(path.resolve(__dirname, "..", "content.js"), "utf8");
const start = source.indexOf("  function normalizeE2eDebugConfig");
const end = source.indexOf("\n  function validateData", start);
assert(start >= 0 && end > start, "debug hook implementation could not be extracted");

const listeners = [];
const posted = [];
const document = { documentElement: { dataset: {} } };
let renderedMarkers = [];
const root = {
  querySelectorAll(selector) {
    return selector === ".fp-signal-marker" ? renderedMarkers : [];
  }
};
const window = {
  addEventListener(type, listener) {
    if (type === "message") listeners.push(listener);
  },
  postMessage(message) {
    posted.push(message);
  },
  clearInterval() {},
  clearTimeout() {}
};
let storedConfig;
const sandbox = {
  chrome: {
    storage: {
      local: {
        async get() {
          return { finpilotE2eDebug: storedConfig };
        }
      }
    }
  },
  console,
  Date,
  document,
  window,
  parseChatIntent: () => ({ kind: "general_education" }),
  buildGlossaryAnswer: () => "ok",
  extractTickerFromQuery: () => null,
  scanVisibleWatchlistV2: async () => [],
  refreshWsFeedPriceReferences: () => {},
  hasValidSignalVisualMapping: () => true,
  getRoot: () => root,
  renderSignalHeatmap: () => {
    renderedMarkers = sandbox.FinPilotSignalEngine.buildSignalMarkers({}, 500, { maxMarkers: 3 });
  },
  abortSignalSnapshotRequest: () => {},
  FinPilotSignalEngine: {
    buildSignalMarkers: (_payload, _chartWidth, options = {}) => options.minScore === -999 ? [{ id: "probe" }] : []
  },
  state: {
    signalHeatmapEnabled: false,
    signalPayload: null,
    signalInterval: 1,
    signalRefreshTimer: 1,
    signalRefreshQueued: true,
    wsFeedTickCount: 0,
    wsFeedLastTickAt: 0,
    wsFeedTicksBySymbol: new Map(),
    wsFeedPriceRefBySymbol: new Map(),
    wsCandleAggregatorsByTimeframe: new Map()
  }
};
vm.runInNewContext(`${source.slice(start, end)}\nthis.installDebugHooks = installDebugHooks;`, sandbox);

(async () => {
  assert.strictEqual(await sandbox.installDebugHooks(), false, "debug hook enabled without an explicit test config");
  assert.strictEqual(listeners.length, 0, "debug listener was installed by default");

  const token = "a".repeat(64);
  storedConfig = { enabled: true, token, expires_at: Date.now() + 60_000 };
  assert.strictEqual(await sandbox.installDebugHooks(), true, "valid temporary debug config was rejected");
  assert.strictEqual(document.documentElement.dataset.finpilotDebug, "ready");
  assert.strictEqual(listeners.length, 1);

  await listeners[0]({
    source: window,
    data: { source: "finpilot-debug-request", token: "b".repeat(64), type: "classify-intent", request_id: "wrong" }
  });
  assert.strictEqual(posted.length, 0, "wrong-token page message reached the debug RPC");

  await listeners[0]({
    source: window,
    data: { source: "finpilot-debug-request", token, type: "classify-intent", request_id: "valid", query: "RSI là gì?" }
  });
  assert.strictEqual(posted.length, 1, "valid temporary debug request was not answered");
  assert.strictEqual(posted[0].request_id, "valid");
  assert.strictEqual(posted[0].result.intent.kind, "general_education");

  await listeners[0]({
    source: window,
    data: {
      source: "finpilot-debug-request",
      token,
      type: "render-signal-payload",
      request_id: "signal-render",
      payload: {
        request_id: "signals-live",
        visual_mapping: { snapshot_id: "signals-live", positions: [{ index: 1, x_ratio: 0.5 }] }
      }
    }
  });
  assert.strictEqual(posted.length, 2, "valid signal renderer debug request was not answered");
  assert.strictEqual(posted[1].ok, true);
  assert.strictEqual(posted[1].result.marker_count, 1);
  assert.strictEqual(sandbox.state.signalPayload.request_id, "signals-live");

  console.log("debug hooks regression passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
