const path = require("path");
const vm = require("vm");

const engine = require(path.resolve(__dirname, "..", "ws-feed-engine.js"));

const failures = [];

function check(condition, message) {
  if (!condition) failures.push(message);
}

const RS = String.fromCharCode(30);

// --- parseFrame: plain JSON quote objects -----------------------------------

const plain = engine.parseFrame(JSON.stringify({
  Symbol: "FPT",
  LastPrice: 121.4,
  ChangePercent: "1.25",
  TotalVol: "1,234,500",
  TotalBidVol: 900000,
  TotalAskVol: 400000,
  EventTime: "2026-07-29T10:00:01+07:00",
  Sequence: 42
}));
check(plain.recognized, "plain JSON frame must be recognized");
check(plain.ticks.length === 1, "plain JSON frame must yield one tick");
check(plain.ticks[0]?.symbol === "FPT", "plain JSON tick symbol mismatch");
check(plain.ticks[0]?.matched_price === 121.4, "plain JSON tick price mismatch");
check(plain.ticks[0]?.change_percent === 1.25, "string percent must be parsed");
check(plain.ticks[0]?.volume === 1234500, "grouped-digit volume must be parsed");
check(plain.ticks[0]?.bid_volume === 900000, "bid volume mismatch");
check(plain.ticks[0]?.ask_volume === 400000, "ask volume mismatch");
check(plain.ticks[0]?.event_time === "2026-07-29T10:00:01+07:00", "event time must be preserved");
check(plain.ticks[0]?.sequence === 42, "feed sequence must be preserved");
check(plain.ticks[0]?.volume_mode === "cumulative", "feed volume semantics must be explicit");

// --- parseFrame: SignalR envelope with record separator and nested JSON string

const signalr = engine.parseFrame(
  JSON.stringify({
    type: 1,
    target: "Broadcast",
    arguments: ["{\"sym\":\"HPG\",\"lp\":28.85,\"vol\":5000000}"]
  }) + RS
);
check(signalr.recognized, "SignalR frame must be recognized");
check(signalr.ticks.length === 1, "SignalR frame must yield one tick");
check(signalr.ticks[0]?.symbol === "HPG", "SignalR nested tick symbol mismatch");
check(signalr.ticks[0]?.matched_price === 28.85, "SignalR nested tick price mismatch");

// Multiple records in one transport frame.
const multi = engine.parseFrame(
  JSON.stringify({ symbol: "VIC", price: 44.1 }) + RS + JSON.stringify({ symbol: "VHM", price: 39.05 }) + RS
);
check(multi.ticks.length === 2, "multi-record frame must yield two ticks");

// --- parseFrame: socket.io digit-prefixed frame ------------------------------

const socketIo = engine.parseFrame('42["quote",{"stockSymbol":"SSI","matchedPrice":30.2,"matchedVolume":120000}]');
check(socketIo.recognized, "socket.io frame must be recognized");
check(socketIo.ticks.length === 1, "socket.io frame must yield one tick");
check(socketIo.ticks[0]?.symbol === "SSI", "socket.io tick symbol mismatch");

// --- parseFrame: arrays of quotes and per-symbol dedupe/merge ----------------

const merged = engine.parseFrame(JSON.stringify([
  { symbol: "MWG", lastPrice: 52.3, totalVol: 800000 },
  { symbol: "MWG", lastPrice: 52.4 }
]));
check(merged.ticks.length === 1, "same-symbol records must merge to one tick");
check(merged.ticks[0]?.matched_price === 52.4, "merge must keep the newest price");
check(merged.ticks[0]?.volume === 800000, "merge must not erase earlier volume");
check(merged.ticks[0]?.volume_mode === "cumulative", "merge must preserve volume semantics");

// --- parseFrame: rejection paths ---------------------------------------------

check(engine.parseFrame("ping").recognized === false, "non-JSON frame must not be recognized");
check(engine.parseFrame("{}").ticks.length === 0, "empty object must yield no ticks");
check(
  engine.parseFrame(JSON.stringify({ symbol: "VN30F2408", lastPrice: 1290 })).ticks.length === 0,
  "derivative-style symbols must be rejected"
);
check(
  engine.parseFrame(JSON.stringify({ symbol: "FPT", lastPrice: -5 })).ticks.length === 0,
  "non-positive prices must be rejected"
);
check(
  engine.parseFrame(JSON.stringify({ heartbeat: true, ts: 12345 })).ticks.length === 0,
  "heartbeat frames must yield no ticks"
);

// Deeply nested containers still resolve, bounded by scan budget.
const nested = engine.parseFrame(JSON.stringify({
  data: { payload: { items: [{ symbol: "ACB", lastPrice: 24.65 }] } }
}));
check(nested.ticks.length === 1, "nested container tick must be found");

// Oversized frames are ignored outright.
check(
  engine.parseFrame("[" + "1,".repeat(300000) + "1]").ticks.length === 0,
  "oversized frame must be ignored"
);

// --- normalizeTick ------------------------------------------------------------

check(engine.normalizeTick(null) === null, "normalizeTick(null) must be null");
check(engine.normalizeTick({ symbol: "fpt", matched_price: "121.4" })?.symbol === "FPT", "normalizeTick must uppercase symbol");
check(engine.normalizeTick({ symbol: "FPT", matched_price: 0 }) === null, "normalizeTick must reject zero price");
check(engine.normalizeTick({ symbol: "TOOLONG", matched_price: 10 }) === null, "normalizeTick must reject invalid symbols");

// --- reconcilePriceScale --------------------------------------------------------

check(engine.reconcilePriceScale(121400, 121.4) === 121.4, "raw VND must snap down to board scale");
check(engine.reconcilePriceScale(121.4, 121.4) === 121.4, "matching scale must pass through");
check(Math.abs(engine.reconcilePriceScale(0.1214, 121.4) - 121.4) < 1e-9, "undersized price must snap up to board scale");
check(engine.reconcilePriceScale(122.6, 121.4) === 122.6, "ordinary intraday move must not be rescaled");
check(engine.reconcilePriceScale(121.4, null) === 121.4, "missing reference must pass value through");
check(engine.reconcilePriceScale(-1, 121.4) === null, "negative price must be rejected");

// --- content-main tap + content.js wiring (static) -----------------------------

const fs = require("fs");
const root = path.resolve(__dirname, "..");
const contentMain = fs.readFileSync(path.join(root, "content-main.js"), "utf8");
const content = fs.readFileSync(path.join(root, "content.js"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

check(contentMain.includes("installWebSocketTap"), "content-main must install the WebSocket tap");
check(contentMain.includes("installSharedWorkerTap"), "content-main must install the SharedWorker tap");
check(contentMain.includes("FINPILOT_WS_FRAMES"), "content-main must forward raw WS frame batches");
check(/new Proxy\(NativeWebSocket/.test(contentMain), "WebSocket tap must wrap via Proxy to preserve native semantics");
check(/new Proxy\(NativeSharedWorker/.test(contentMain), "SharedWorker tap must wrap via Proxy to preserve native semantics");
check(contentMain.includes("__finpilotWsTapInstalled"), "taps must be idempotent");
check(contentMain.includes("worker.port.start()"), "SharedWorker tap must start the port so listeners receive events");
check(content.includes("wireWsFeed"), "content.js must wire the WS feed listener");
check(content.includes("readWsFeedSnapshot"), "radar snapshot must prefer WS feed data");
check(content.includes("reconcilePriceScale"), "content.js must reconcile feed price scale");
check(content.includes("acceptWsFeedBatch"), "content.js must reject malformed or replayed WS batches");
check(content.includes('WS_FEED_BATCH_SCHEMA_VERSION = "finpilot-ws-frame-batch-v1"'), "WS batch schema version is missing from consumer");
check(content.includes("scanAgGridRenderedRowsOnlyV2()"), "DOM board scan must remain as fallback");
check(content.includes('"ws-feed-status"'), "ws-feed-status debug hook is missing");
const mainEntry = manifest.content_scripts.find((entry) => entry.js?.includes("content-main.js"));
const appEntry = manifest.content_scripts.find((entry) => entry.js?.includes("content.js"));
// Chrome refuses to inject one file into both MAIN and ISOLATED worlds, so the
// engine must load ONLY with the ISOLATED top-frame app; MAIN forwards raw text.
check(!mainEntry?.js?.includes("ws-feed-engine.js"), "ws-feed-engine must NOT load in the MAIN world (breaks isolated-world injection)");
check(appEntry?.js?.includes("ws-feed-engine.js"), "ws-feed-engine must load with the top-frame app");

const acceptStart = content.indexOf("function acceptWsFeedBatch");
const acceptEnd = content.indexOf("\n  function ", acceptStart + 20);
const acceptSource = content.slice(acceptStart, acceptEnd);
const acceptWsFeedBatch = vm.runInNewContext(`
  const WS_FEED_BATCH_SCHEMA_VERSION = "finpilot-ws-frame-batch-v1";
  const WS_FEED_MAX_FRAMES_PER_BATCH = 40;
  const state = { wsFeedChannelStates: new WeakMap() };
  ${acceptSource}
  acceptWsFeedBatch;
`);
const sourceWindow = {};
const validBatch = {
  schemaVersion: "finpilot-ws-frame-batch-v1",
  channelId: `ws-${"ab".repeat(32)}`,
  sequence: 1,
  frameCount: 1,
  frames: [JSON.stringify({ symbol: "FPT", lastPrice: 121.4 })],
  capturedAtMs: Date.now()
};
check(acceptWsFeedBatch({ source: sourceWindow }, validBatch) === true, "valid WS batch was rejected");
check(acceptWsFeedBatch({ source: sourceWindow }, validBatch) === false, "replayed WS batch was accepted");
check(
  acceptWsFeedBatch({ source: sourceWindow }, { ...validBatch, channelId: `ws-${"cd".repeat(32)}`, sequence: 2 }) === false,
  "WS channel replacement was accepted"
);
check(
  acceptWsFeedBatch({ source: {} }, { ...validBatch, sequence: 2, frameCount: 2 }) === false,
  "WS frame count mismatch was accepted"
);

if (failures.length) {
  console.error("WS feed regression failed:");
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log("WS feed regression passed");
