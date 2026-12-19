const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const alertPolicy = require("../alert-policy.js");
const privacyEngine = require("../privacy-engine.js");
const source = fs.readFileSync(path.resolve(__dirname, "..", "background.js"), "utf8");
const store = {
  finpilot_ai_api_key: "test-key",
  finpilotPrivacyConsentV1: privacyEngine.createConsent({ ai: true }, 1000),
  finpilotExperienceMode: "f0",
  finpilotAiCache: {},
  finpilotChatCache: {}
};
let fetchCount = 0;
let fetchDelayMs = 0;
const requestBodies = [];
const noopListener = { addListener() {} };
const clone = (value) => value === undefined ? undefined : structuredClone(value);
const sandbox = {
  console,
  AbortController,
  URL,
  TextDecoder,
  FinPilotAlertPolicy: alertPolicy,
  FinPilotPrivacyEngine: privacyEngine,
  setTimeout: (callback, delay) => {
    if (delay === 8000 || delay === 15000 || delay === 30000) {
      return 0;
    }
    return setTimeout(callback, 0);
  },
  clearTimeout: (timeout) => clearTimeout(timeout),
  fetch: async (_url, options) => {
    fetchCount += 1;
    if (fetchDelayMs) {
      await new Promise((resolve) => setTimeout(resolve, fetchDelayMs));
    }
    const request = JSON.parse(options.body);
    requestBodies.push(request);
    const isAnalysis = request.response_format?.type === "json_object";
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{
          message: {
            content: isAnalysis
              ? JSON.stringify({
                  sentiment: "neutral",
                  tieu_de: "Kiểm tra cache",
                  phan_tich: `Phân tích ${fetchCount}`,
                  hanh_dong_f0: "Theo dõi thêm.",
                  tu_khoa: ["cache"]
                })
              : `Câu trả lời ${fetchCount}`
          }
        }]
      })
    };
  },
  chrome: {
    runtime: {
      onMessage: noopListener,
      onConnect: noopListener,
      onStartup: noopListener,
      onInstalled: noopListener
    },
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
vm.runInContext(source, sandbox);

function analysisPayload(close = 100) {
  return {
    symbol: "FPT",
    clicked_candle: { timestamp: 1000, open: 99, high: 101, low: 98, close, volume: 10000 },
    battle_context: { timeframe: "1D" }
  };
}

function chatPayload(price = 100, question = "Giải thích tín hiệu") {
  return {
    question,
    symbol: "FPT",
    market_snapshot: { price, volume: 10000 },
    conversation_context: { answer_style: "f0" }
  };
}

function createPort() {
  const messages = [];
  return {
    messages,
    postMessage(message) {
      messages.push(message);
    },
    onDisconnect: { addListener() {} }
  };
}

async function main() {
  const first = await sandbox.analyzeWithAi(analysisPayload(100), "FPT|1000|1D");
  assert.strictEqual(first.cached, false, "first widget analysis should call AI");
  const firstFetchCount = fetchCount;
  const cached = await sandbox.analyzeWithAi(analysisPayload(100), "FPT|1000|1D");
  assert.strictEqual(cached.cached, true, "same immutable payload should hit cache");
  assert.strictEqual(fetchCount, firstFetchCount, "cache hit unexpectedly called AI");

  await sandbox.analyzeWithAi(analysisPayload(101), "FPT|1000|1D");
  assert.strictEqual(fetchCount, firstFetchCount + 1, "mutable OHLCV difference must change the cache key");

  store.finpilotAiCache = {};
  fetchDelayMs = 5;
  const coalescedFetchStart = fetchCount;
  const [coalescedFirst, coalescedSecond] = await Promise.all([
    sandbox.analyzeWithAi(analysisPayload(102), "coalesce-widget", "coalesced-analysis-first"),
    sandbox.analyzeWithAi(analysisPayload(102), "coalesce-widget", "coalesced-analysis-second")
  ]);
  assert.strictEqual(fetchCount, coalescedFetchStart + 1, "identical widget requests were not coalesced");
  assert.strictEqual(coalescedFirst.request_id, "coalesced-analysis-first", "first coalesced analysis lost its subscriber id");
  assert.strictEqual(coalescedSecond.request_id, "coalesced-analysis-second", "second coalesced analysis lost its subscriber id");

  const widgetCacheKey = Object.keys(store.finpilotAiCache)[0];
  store.finpilotAiCache[widgetCacheKey].saved_at_ms = Date.now() - (5 * 60 * 1000) - 1;
  const ttlFetchStart = fetchCount;
  await sandbox.analyzeWithAi(analysisPayload(102), "coalesce-widget");
  assert.strictEqual(fetchCount, ttlFetchStart + 1, "expired widget cache entry was reused");

  store.finpilotChatCache = {};
  fetchDelayMs = 0;
  const chatFetchStart = fetchCount;
  await sandbox.answerChatWithAi("candle", chatPayload(100), "chat-same-key");
  const chatCached = await sandbox.answerChatWithAi("candle", chatPayload(100), "chat-same-key");
  assert.strictEqual(chatCached.cached, true, "non-stream chat did not reuse fresh cache");
  assert.strictEqual(fetchCount, chatFetchStart + 1, "fresh chat cache called AI twice");
  await sandbox.answerChatWithAi("candle", chatPayload(101), "chat-same-key");
  assert.strictEqual(fetchCount, chatFetchStart + 2, "market payload difference did not invalidate chat cache");

  store.finpilotChatCache = {};
  fetchDelayMs = 5;
  const crossModeFetchStart = fetchCount;
  const nonStream = sandbox.answerChatWithAi("candle", chatPayload(103), "stream-shared-key", "stream-shared-owner");
  await new Promise((resolve) => setTimeout(resolve, 0));
  const port = createPort();
  const stream = sandbox.streamChatWithAi("candle", chatPayload(103), "stream-shared-key", port, "stream-shared-waiter");
  await Promise.all([nonStream, stream]);
  assert.strictEqual(fetchCount, crossModeFetchStart + 1, "stream and non-stream requests did not share one in-flight request");
  assert(port.messages.some((message) => message.type === "done"), "coalesced stream did not receive the completed answer");

  const oversizedQuestion = "x".repeat(2001);
  const limitFetchStart = fetchCount;
  await assert.rejects(
    () => sandbox.answerChatWithAi("general", chatPayload(100, oversizedQuestion), "too-long"),
    /2000/
  );
  assert.strictEqual(fetchCount, limitFetchStart, "oversized question reached the AI endpoint");

  const oversizedPayload = { ...analysisPayload(104), blob: "x".repeat(300001) };
  await assert.rejects(
    () => sandbox.analyzeWithAi(oversizedPayload, "payload-too-large"),
    /300000/
  );
  assert.strictEqual(fetchCount, limitFetchStart, "oversized payload reached the AI endpoint");

  store.finpilotChatCache = {};
  store.finpilotExperienceMode = "advanced";
  await sandbox.answerChatWithAi("general", chatPayload(100, "Kiểm tra chế độ Pro"), "style-pro");
  const proRequest = requestBodies.at(-1);
  assert.match(
    proRequest.messages[0].content,
    /Chế độ Pro/,
    "non-stream chat did not apply the stored Pro style"
  );
  assert.strictEqual(proRequest.max_tokens, 500, "Pro general chat did not receive the larger token budget");
  const preparedProPayload = await sandbox.applyStoredExperienceModeToPayload(chatPayload(100, "Stream Pro"));
  const proStreamRequest = sandbox.buildChatRequestBody("general", preparedProPayload, "Stream Pro", true);
  assert.match(
    proStreamRequest.messages[0].content,
    /Chế độ Pro/,
    "stream chat request did not apply the stored Pro style"
  );
  assert.strictEqual(proStreamRequest.max_tokens, 500, "Pro stream chat did not receive the larger token budget");
  store.finpilotAiCache = {};
  await sandbox.analyzeWithAi(analysisPayload(110), "widget-pro-style");
  const proWidgetRequest = requestBodies.at(-1);
  assert.match(
    proWidgetRequest.messages[0].content,
    /Chế độ Pro/,
    "widget AI did not apply the stored Pro style"
  );
  assert.match(
    proWidgetRequest.messages[1].content,
    /"answer_style":"advanced"/,
    "widget AI payload did not carry the enforced Pro style"
  );

  store.finpilotChatCache = {};
  store.finpilotExperienceMode = "f0";
  const forgedAdvancedPayload = chatPayload(100, "Kiểm tra fail closed");
  forgedAdvancedPayload.conversation_context.answer_style = "advanced";
  await sandbox.answerChatWithAi("general", forgedAdvancedPayload, "style-f0");
  const f0Request = requestBodies.at(-1);
  assert.match(f0Request.messages[0].content, /Chế độ F0/, "stored F0 style was not applied");
  assert.doesNotMatch(f0Request.messages[0].content, /Chế độ Pro/, "payload overrode the stored F0 mode");
  assert.strictEqual(f0Request.max_tokens, 320, "F0 general chat did not receive the compact token budget");
  const restrictedFetchStart = fetchCount;
  await assert.rejects(
    () => sandbox.answerChatWithAi("prediction", chatPayload(100, "Dựng ba kịch bản"), "f0-prediction"),
    /chế độ Pro/
  );
  assert.strictEqual(fetchCount, restrictedFetchStart, "F0 prediction reached the AI endpoint");

  console.log("Background AI cache regression passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
