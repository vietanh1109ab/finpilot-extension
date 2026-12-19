"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const alertPolicy = require("../alert-policy.js");
const privacyEngine = require("../privacy-engine.js");
const source = fs.readFileSync(path.resolve(__dirname, "..", "background.js"), "utf8");
const clone = (value) => value === undefined ? undefined : structuredClone(value);
const noopListener = { addListener() {} };
const store = {
  finpilot_ai_api_key: "runtime-test-key",
  finpilotPrivacyConsentV1: privacyEngine.createConsent({ ai: true, news: true, email: true }, Date.now()),
  finpilotExperienceMode: "f0",
  finpilotAiCache: {},
  finpilotChatCache: {}
};

let fetchCount = 0;
let fetchMode = "success";
let fetchDelayMs = 0;
let providerAbortCount = 0;
let notifyFetchStarted = null;
let optionalPermissionGranted = true;
const warnings = [];

const sandbox = {
  AbortController,
  URL,
  TextDecoder,
  setTimeout,
  clearTimeout,
  FinPilotAlertPolicy: alertPolicy,
  FinPilotPrivacyEngine: privacyEngine,
  console: {
    ...console,
    warn(...args) {
      warnings.push(args);
    }
  },
  fetch: async (_url, options) => {
    fetchCount += 1;
    if (notifyFetchStarted) {
      notifyFetchStarted();
      notifyFetchStarted = null;
    }
    if (fetchMode === "pending") {
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => {
          providerAbortCount += 1;
          const error = new Error("aborted with sk-should-never-leak");
          error.name = "AbortError";
          reject(error);
        }, { once: true });
      });
    }
    const request = JSON.parse(options.body);
    if (fetchMode === "delayed") {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, fetchDelayMs);
        options.signal.addEventListener("abort", () => {
          providerAbortCount += 1;
          clearTimeout(timer);
          const error = new Error("provider aborted");
          error.name = "AbortError";
          reject(error);
        }, { once: true });
      });
    }
    const isAnalysis = request.response_format?.type === "json_object";
    return {
      ok: true,
      status: 200,
      body: null,
      json: async () => ({
        usage: { prompt_tokens: 11, completion_tokens: 4, total_tokens: 15 },
        choices: [{
          message: {
            content: isAnalysis
              ? JSON.stringify({
                  sentiment: "neutral",
                  tieu_de: "Runtime hardening",
                  phan_tich: "Dữ liệu hợp lệ.",
                  hanh_dong_f0: "Tiếp tục theo dõi.",
                  tu_khoa: ["runtime"]
                })
              : "Câu trả lời kiểm thử"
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
    permissions: {
      contains: async () => optionalPermissionGranted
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

function chatPayload(question) {
  return {
    question,
    symbol: "FPT",
    market_snapshot: { price: 100, volume: 1000 },
    conversation_context: { answer_style: "f0" }
  };
}

function analysisPayload(close = 100) {
  return {
    symbol: "FPT",
    clicked_candle: { timestamp: 1000, open: 99, high: 101, low: 98, close, volume: 10000 },
    battle_context: { timeframe: "1D" }
  };
}

function createPort() {
  let disconnectListener = null;
  return {
    messages: [],
    postMessage(message) {
      this.messages.push(message);
    },
    onDisconnect: {
      addListener(listener) {
        disconnectListener = listener;
      }
    },
    disconnect() {
      disconnectListener?.();
    }
  };
}

async function waitFor(predicate, message, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(message);
}

async function main() {
  const redacted = sandbox.redactSensitiveValue({
    requestToken: "bridge-token",
    email: "tester@example.com",
    note: "Bearer secret-value sk-1234567890abcdef"
  });
  const redactedText = JSON.stringify(redacted);
  assert(!redactedText.includes("bridge-token"), "request token leaked through redaction");
  assert(!redactedText.includes("tester@example.com"), "email leaked through redaction");
  assert(!redactedText.includes("sk-1234567890abcdef"), "API key leaked through redaction");
  assert(!redactedText.includes("secret-value"), "Authorization value leaked through redaction");

  store.finpilotAiBudgetV1 = { daily_request_limit: 1, daily_token_limit: 100000 };
  store.finpilotAiUsageLedgerV1 = undefined;
  await sandbox.answerChatWithAi("general", chatPayload("Lượt thứ nhất"), "budget-1", "request-budget-1");
  const countAfterFirst = fetchCount;
  await assert.rejects(
    () => sandbox.answerChatWithAi("general", chatPayload("Lượt thứ hai"), "budget-2", "request-budget-2"),
    /giới hạn 1 lượt AI/
  );
  assert.strictEqual(fetchCount, countAfterFirst, "request over daily budget reached the provider");
  assert.strictEqual(store.finpilotAiUsageLedgerV1.totals.requests, 1, "usage ledger did not count the provider request");
  assert.strictEqual(store.finpilotAiUsageLedgerV1.totals.total_tokens, 15, "provider token usage was not persisted");
  assert.strictEqual(store.finpilotAiUsageLedgerV1.events[0].status, "succeeded", "successful request status is wrong");

  store.finpilotAiBudgetV1 = { daily_request_limit: 10, daily_token_limit: 200 };
  store.finpilotAiUsageLedgerV1 = undefined;
  await assert.rejects(
    () => sandbox.reserveAiBudget("token-reservation", "test", 200, 4),
    /giới hạn 200 token AI/
  );
  assert.strictEqual(store.finpilotAiUsageLedgerV1, undefined, "rejected token reservation mutated the ledger");

  store.finpilotAiBudgetV1 = { daily_request_limit: 10, daily_token_limit: 100000 };
  store.finpilotAiUsageLedgerV1 = undefined;
  store.finpilotChatCache = {};
  fetchMode = "pending";
  const fetchStarted = new Promise((resolve) => {
    notifyFetchStarted = resolve;
  });
  const pending = sandbox.answerChatWithAi(
    "general",
    chatPayload("Huỷ yêu cầu này"),
    "cancel-runtime",
    "cancel-runtime-request"
  );
  await fetchStarted;
  const cancellation = sandbox.cancelAiRequest("cancel-runtime-request");
  assert.strictEqual(cancellation.cancelled, true, "active AI request was not cancelled");
  await assert.rejects(() => pending, /được huỷ/);
  await waitFor(
    () => store.finpilotAiUsageLedgerV1?.totals?.cancelled === 1,
    "cancelled provider operation did not finalize its ledger entry"
  );
  assert.strictEqual(store.finpilotAiUsageLedgerV1.totals.cancelled, 1, "cancelled request was not recorded");
  assert.strictEqual(Object.keys(store.finpilotAiUsageLedgerV1.reservations).length, 0, "cancelled reservation was not released");

  store.finpilotAiUsageLedgerV1 = undefined;
  let resolveLateOperation;
  const lateOperationStarted = new Promise((resolve) => {
    notifyFetchStarted = resolve;
  });
  const lateOperation = sandbox.executeBudgetedAiRequest({
    requestId: "late-cancel-request",
    kind: "test",
    maxOutputTokens: 10,
    inputChars: 20,
    timeoutMs: 5000
  }, async () => {
    notifyFetchStarted?.();
    notifyFetchStarted = null;
    return new Promise((resolve) => {
      resolveLateOperation = resolve;
    });
  });
  await lateOperationStarted;
  sandbox.cancelAiRequest("late-cancel-request");
  resolveLateOperation({ value: "late result", usage: { total_tokens: 3 } });
  await assert.rejects(() => lateOperation, /được huỷ/);
  assert.strictEqual(store.finpilotAiUsageLedgerV1.totals.cancelled, 1, "late provider completion was recorded as success");

  const manyReservations = Object.fromEntries(Array.from({ length: 130 }, (_, index) => [
    `usage-${index}`,
    {
      reservation_id: `usage-${index}`,
      request_id_hash: `hash-${index}`,
      kind: "test",
      reserved_tokens: 1,
      input_chars: 1,
      reserved_at_ms: Date.now()
    }
  ]));
  const normalizedReservations = sandbox.normalizeAiUsageLedger({
    day_key: sandbox.getVietnameseDayKey(),
    reservations: manyReservations
  });
  assert.strictEqual(Object.keys(normalizedReservations.reservations).length, 130, "active reservations were truncated below the supported budget limit");

  store.finpilotAiUsageLedgerV1 = undefined;
  store.finpilotChatCache = {};
  const streamFetchStarted = new Promise((resolve) => {
    notifyFetchStarted = resolve;
  });
  const port = createPort();
  const stream = sandbox.streamChatWithAi(
    "general",
    chatPayload("Huỷ stream khi đóng UI"),
    "cancel-stream-runtime",
    port,
    "cancel-stream-request"
  );
  await streamFetchStarted;
  port.disconnect();
  await assert.rejects(() => stream, /được huỷ/);
  await waitFor(
    () => store.finpilotAiUsageLedgerV1?.totals?.cancelled === 1,
    "disconnected stream provider did not finalize its ledger entry"
  );
  assert.strictEqual(store.finpilotAiUsageLedgerV1.totals.cancelled, 1, "port disconnect did not cancel and record the stream");

  fetchMode = "delayed";
  fetchDelayMs = 40;
  providerAbortCount = 0;
  store.finpilotAiBudgetV1 = { daily_request_limit: 20, daily_token_limit: 1000000 };
  store.finpilotAiUsageLedgerV1 = undefined;
  store.finpilotAiCache = {};
  const analysisFetchStart = fetchCount;
  const analysisFirst = sandbox.analyzeWithAi(analysisPayload(110), "shared-analysis", "analysis-first");
  const analysisSecond = sandbox.analyzeWithAi(analysisPayload(110), "shared-analysis", "analysis-second");
  await waitFor(() => fetchCount === analysisFetchStart + 1, "analysis subscribers did not share one provider call");
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.strictEqual(sandbox.cancelAiRequest("analysis-first").cancelled, true, "first analysis subscriber was not cancelled");
  await assert.rejects(() => analysisFirst, /được huỷ/);
  const analysisResult = await analysisSecond;
  assert.strictEqual(analysisResult.request_id, "analysis-second", "remaining analysis subscriber received the wrong request id");
  assert.strictEqual(providerAbortCount, 0, "cancelling one analysis subscriber aborted the provider");
  assert.strictEqual(store.finpilotAiUsageLedgerV1.totals.requests, 1, "coalesced analysis reserved more than one request");

  store.finpilotAiUsageLedgerV1 = undefined;
  store.finpilotChatCache = {};
  const chatFetchStart = fetchCount;
  const chatFirst = sandbox.answerChatWithAi("general", chatPayload("Chat first"), "shared-chat", "chat-first");
  const chatSecond = sandbox.answerChatWithAi("general", chatPayload("Chat first"), "shared-chat", "chat-second");
  await waitFor(() => fetchCount === chatFetchStart + 1, "chat subscribers did not share one provider call");
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.strictEqual(sandbox.cancelAiRequest("chat-second").cancelled, true, "second chat subscriber was not cancelled");
  await assert.rejects(() => chatSecond, /được huỷ/);
  const chatResult = await chatFirst;
  assert.strictEqual(chatResult.request_id, "chat-first", "remaining chat subscriber received the wrong request id");
  assert.strictEqual(providerAbortCount, 0, "cancelling one chat subscriber aborted the provider");
  assert.strictEqual(store.finpilotAiUsageLedgerV1.totals.requests, 1, "coalesced chat reserved more than one request");

  store.finpilotAiUsageLedgerV1 = undefined;
  store.finpilotChatCache = {};
  const waitingFetchStart = fetchCount;
  const owner = sandbox.answerChatWithAi("general", chatPayload("Stream waiting"), "stream-waiting", "stream-owner");
  await waitFor(() => fetchCount === waitingFetchStart + 1, "stream waiting fixture did not start its provider call");
  const waitingPort = createPort();
  const waitingStream = sandbox.streamChatWithAi("general", chatPayload("Stream waiting"), "stream-waiting", waitingPort, "stream-waiter");
  await new Promise((resolve) => setTimeout(resolve, 5));
  waitingPort.disconnect();
  await assert.rejects(() => waitingStream, /được huỷ/);
  await owner;
  assert.strictEqual(providerAbortCount, 0, "cancelling a stream waiter aborted the existing provider");
  assert.strictEqual(fetchCount, waitingFetchStart + 1, "stream waiter created a duplicate provider call");

  store.finpilotAiUsageLedgerV1 = undefined;
  store.finpilotChatCache = {};
  const allCancelFetchStart = fetchCount;
  const allCancelFirst = sandbox.answerChatWithAi("general", chatPayload("Cancel all"), "cancel-all", "cancel-all-first");
  const allCancelSecond = sandbox.answerChatWithAi("general", chatPayload("Cancel all"), "cancel-all", "cancel-all-second");
  await waitFor(() => fetchCount === allCancelFetchStart + 1, "all-cancel fixture did not start its shared provider");
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.strictEqual(sandbox.cancelAiRequest("cancel-all-first").cancelled, true, "first all-cancel subscriber was not cancelled");
  assert.strictEqual(sandbox.cancelAiRequest("cancel-all-second").cancelled, true, "second all-cancel subscriber was not cancelled");
  await assert.rejects(() => allCancelFirst, /được huỷ/);
  await assert.rejects(() => allCancelSecond, /được huỷ/);
  await waitFor(() => store.finpilotAiUsageLedgerV1?.totals?.cancelled === 1, "all-cancel provider did not finalize cancellation");
  assert.strictEqual(providerAbortCount, 1, "all-cancel subscribers did not abort exactly one provider call");
  assert.strictEqual(fetchCount, allCancelFetchStart + 1, "all-cancel subscribers created a duplicate provider call");

  fetchMode = "success";
  optionalPermissionGranted = false;
  const permissionFetchCount = fetchCount;
  await assert.rejects(
    () => sandbox.fetchCafeFNews({ symbol: "FPT", timestamp: new Date().toISOString() }),
    /chưa được cấp quyền mạng/
  );
  assert.strictEqual(fetchCount, permissionFetchCount, "CafeF request ran without optional host permission");

  const permissionsApi = sandbox.chrome.permissions;
  delete sandbox.chrome.permissions;
  await assert.rejects(
    () => sandbox.assertOptionalOriginPermission("https://cafef.vn/*", "CafeF"),
    /không thể xác minh quyền mạng/
  );
  sandbox.chrome.permissions = permissionsApi;

  sandbox.logFinPilotWarning("redaction check", new Error("sk-abcdef1234567890 tester@example.com"), {
    authorization: "Bearer hidden-value"
  });
  const warningText = JSON.stringify(warnings.at(-1));
  assert(!warningText.includes("sk-abcdef1234567890"), "warning log leaked API key");
  assert(!warningText.includes("tester@example.com"), "warning log leaked email");
  assert(!warningText.includes("hidden-value"), "warning log leaked Authorization value");

  console.log("Background AI runtime hardening regression passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
