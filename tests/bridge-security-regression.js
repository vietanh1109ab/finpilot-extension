"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { webcrypto } = require("crypto");

const source = fs.readFileSync(path.resolve(__dirname, "..", "content-isolated.js"), "utf8");
const mainSource = fs.readFileSync(path.resolve(__dirname, "..", "content-main.js"), "utf8");
const listeners = [];
const posted = [];
const signalEvents = [];
const pageObservedMessages = [];
const window = {
  top: null,
  crypto: webcrypto,
  innerWidth: 1280,
  innerHeight: 800,
  addEventListener(type, listener) {
    if (type === "message") listeners.push(listener);
  },
  dispatchEvent(event) {
    if (event.type === "finpilot:tradingview-signals" || event.type === "finpilot:tradingview-bars") {
      pageObservedMessages.push({ type: event.type, detail: event.detail });
    }
  },
  postMessage(message) {
    posted.push(message);
  },
  setTimeout() { return 0; },
  clearTimeout() {}
};
window.top = window;
window.document = {
  visibilityState: "visible",
  querySelectorAll() { return []; }
};
window.CustomEvent = class CustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
};

const sandbox = {
  window,
  document: window.document,
  crypto: webcrypto,
  console,
  CustomEvent: window.CustomEvent,
  setTimeout: window.setTimeout,
  clearTimeout: window.clearTimeout
};
vm.createContext(sandbox);
vm.runInContext(source, sandbox);

function bars() {
  return Array.from({ length: 8 }, (_, index) => ({
    symbol: "FPT",
    timeframe: "1D",
    timestamp: `2026-07-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
    open: 100 + index,
    high: 101 + index,
    low: 99 + index,
    close: 100.5 + index,
    volume: 1000 + index
  }));
}

function deliver(message) {
  let stopped = false;
  const event = {
    data: message,
    source: window,
    stopImmediatePropagation() { stopped = true; },
    stopPropagation() { stopped = true; }
  };
  for (const listener of listeners) {
    listener(event);
    if (stopped) break;
  }
}

async function main() {
  assert(mainSource.includes("function acceptBridgeRequest"), "MAIN bridge replay guard is missing");
  assert(!mainSource.includes("function installClickListener"), "MAIN world still installs an uncredentialed direct click path");
  assert(!mainSource.includes('document.addEventListener("pointerdown"'), "MAIN world still duplicates Alt-click extraction");
  assert(!mainSource.includes("direct-chart-click"), "MAIN world still emits unauthenticated direct click requests");
  assert(!mainSource.includes("function createRequestId"), "MAIN world still creates request IDs outside the isolated bridge");
  assert(mainSource.includes("const requestId = String(message.requestId);"), "MAIN bridge must use the isolated request ID verbatim");
  assert(mainSource.includes("stopBridgeEventPropagation(event)"), "MAIN bridge does not hide request credentials from later page listeners");
  assert(source.includes("responseMatchesRequest"), "isolated bridge does not bind payload credentials to the pending request");
  assert(source.includes("stopBridgeEventPropagation(event)"), "isolated bridge does not hide responses from later page listeners");
  assert(mainSource.includes("WS_BATCH_SCHEMA_VERSION"), "WS batch schema contract is missing");
  assert(mainSource.includes("frameCount: frames.length"), "WS batch frame count is missing");
  assert(mainSource.includes("sequence: wsBatchSequence"), "WS batch sequence is missing");
  assert(mainSource.includes("redactWsDebugSample"), "WS debug redaction is missing");
  const channelStart = mainSource.indexOf("function createSecureChannelId");
  const channelEnd = mainSource.indexOf("\n  function withTimeout", channelStart);
  const channelSource = mainSource.slice(channelStart, channelEnd);
  const createChannelId = vm.runInNewContext(`${channelSource}\ncreateSecureChannelId;`, { crypto: webcrypto });
  assert.match(createChannelId(), /^ws-[a-f0-9]{64}$/i, "WS channel id does not satisfy the consumer contract");
  const createChannelIdWithoutCrypto = vm.runInNewContext(`${channelSource}\ncreateSecureChannelId;`, { crypto: {} });
  assert.strictEqual(createChannelIdWithoutCrypto(), null, "WS channel id did not fail closed without Web Crypto");
  const guardStart = mainSource.indexOf("function acceptBridgeRequest");
  const guardEnd = mainSource.indexOf("\n  function isAllowedRequestSource", guardStart);
  const guardSource = mainSource.slice(guardStart, guardEnd);
  const guard = vm.runInNewContext(`
    const REQUEST_TYPE = "FINPILOT_TV_EXTRACT_REQUEST";
    const HISTORICAL_REQUEST_TYPE = "FINPILOT_TV_HISTORICAL_REQUEST";
    const SIGNAL_REQUEST_TYPE = "FINPILOT_TV_SIGNAL_REQUEST";
    const BRIDGE_REQUEST_TTL_MS = 15000;
    const MAX_TRACKED_BRIDGE_REQUESTS = 240;
    const processedBridgeRequests = new Map();
    ${guardSource}
    acceptBridgeRequest;
  `);
  const guardToken = "ab".repeat(32);
  assert.strictEqual(guard("signals-1", guardToken, 1, "FINPILOT_TV_SIGNAL_REQUEST"), true, "valid MAIN bridge request was rejected");
  assert.strictEqual(guard("signals-1", guardToken, 1, "FINPILOT_TV_SIGNAL_REQUEST"), false, "MAIN bridge accepted a replay");
  assert.strictEqual(guard("signals-1", guardToken, 2, "FINPILOT_TV_SIGNAL_REQUEST"), false, "MAIN bridge accepted a replay with a changed sequence");
  assert.strictEqual(guard("signals-2", "weak-token", 2, "FINPILOT_TV_SIGNAL_REQUEST"), false, "MAIN bridge accepted a weak token");
  assert.strictEqual(guard("signals-3", guardToken, 0, "FINPILOT_TV_SIGNAL_REQUEST"), false, "MAIN bridge accepted an invalid sequence");
  const bridge = window.FinPilotTradingViewBridge;
  assert(bridge, "TradingView bridge was not installed");
  bridge.subscribe((event) => {
    if (event?.type === "signals") signalEvents.push(event.payload);
  });
  window.addEventListener("message", (event) => {
    if (event.data?.source === "finpilot-tv-main") {
      pageObservedMessages.push(event.data);
    }
  });

  const firstId = bridge.requestSignalSnapshot();
  const firstRequest = posted.at(-1);
  assert.match(firstRequest.requestToken, /^[a-f0-9]{64}$/i, "bridge token is not a 256-bit hex token");
  assert(Number.isSafeInteger(firstRequest.requestSequence), "bridge sequence is missing");
  const secondId = bridge.requestSignalSnapshot();
  const secondRequest = posted.at(-1);
  assert.notStrictEqual(firstRequest.requestToken, secondRequest.requestToken, "bridge token repeated");
  assert.notStrictEqual(firstRequest.requestSequence, secondRequest.requestSequence, "bridge sequence repeated");

  const firstResponse = {
    source: "finpilot-tv-main",
    type: "FINPILOT_TV_SIGNAL_BARS",
    requestId: firstId,
    requestToken: firstRequest.requestToken,
    requestSequence: firstRequest.requestSequence,
    payload: {
      requestId: firstId,
      requestToken: firstRequest.requestToken,
      requestSequence: firstRequest.requestSequence,
      symbol: "FPT",
      timeframe: "1D",
      bars: bars()
    }
  };
  deliver({
    ...firstResponse,
    payload: {
      ...firstResponse.payload,
      bars: bars().map((bar) => ({ ...bar, high: 1, low: 2 }))
    }
  });
  assert.strictEqual(signalEvents.length, 0, "invalid OHLCV response was accepted");
  deliver(firstResponse);
  deliver(firstResponse);
  assert.strictEqual(signalEvents.length, 1, "replayed signal response was accepted");
  assert.strictEqual(pageObservedMessages.length, 0, "page listener observed an extension bridge response");

  deliver({
    ...firstResponse,
    requestId: secondId,
    requestToken: secondRequest.requestToken,
    requestSequence: secondRequest.requestSequence + 1,
    payload: {
      ...firstResponse.payload,
      requestId: secondId,
      requestToken: secondRequest.requestToken,
      requestSequence: secondRequest.requestSequence + 1
    }
  });
  assert.strictEqual(signalEvents.length, 1, "response with mismatched sequence was accepted");

  deliver({
    ...firstResponse,
    requestId: secondId,
    requestToken: secondRequest.requestToken,
    requestSequence: secondRequest.requestSequence,
    payload: {
      ...firstResponse.payload,
      requestId: secondId,
      requestToken: secondRequest.requestToken,
      requestSequence: secondRequest.requestSequence
    }
  });
  assert.strictEqual(signalEvents.length, 2, "valid second signal response was rejected");

  const historicalPromise = bridge.requestExtractionForDate({
    symbol: "FPT",
    timeframe: "1D",
    dateKey: "2026-07-08"
  });
  const historicalRequest = posted.at(-1);
  const historicalPayload = {
    requestId: historicalRequest.requestId,
    requestToken: historicalRequest.requestToken,
    requestSequence: historicalRequest.requestSequence,
    symbol: "FPT",
    timeframe: "5",
    clickedBar: { ...bars().at(-1), timeframe: "5" },
    bars: bars().map((bar) => ({ ...bar, timeframe: "5" })),
    diagnostics: {
      historicalRequest: {
        symbol: "FPT",
        requestedTimeframe: "1D",
        timeframe: "5",
        dateKey: "2026-07-08"
      }
    }
  };
  deliver({
    source: "finpilot-tv-main",
    type: "FINPILOT_TV_BARS",
    requestId: historicalRequest.requestId,
    requestToken: historicalRequest.requestToken,
    requestSequence: historicalRequest.requestSequence,
    payload: historicalPayload
  });
  let historicalSettled = false;
  historicalPromise.finally(() => { historicalSettled = true; });
  await Promise.resolve();
  assert.strictEqual(historicalSettled, false, "historical bridge accepted bars from the wrong actual timeframe");

  deliver({
    source: "finpilot-tv-main",
    type: "FINPILOT_TV_BARS",
    requestId: historicalRequest.requestId,
    requestToken: historicalRequest.requestToken,
    requestSequence: historicalRequest.requestSequence,
    payload: {
      ...historicalPayload,
      timeframe: "1D",
      clickedBar: bars().at(-1),
      bars: bars(),
      diagnostics: {
        historicalRequest: {
          symbol: "FPT",
          requestedTimeframe: "1D",
          timeframe: "1D",
          dateKey: "2026-07-08"
        }
      }
    }
  });
  const historicalResult = await historicalPromise;
  assert.strictEqual(historicalResult.timeframe, "1D", "historical bridge relabeled the requested timeframe");
  assert.strictEqual(historicalResult.clicked_candle.timeframe, "1D", "historical candle lost its verified actual timeframe");

  console.log("Bridge security regression passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
