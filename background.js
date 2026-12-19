"use strict";

if (typeof importScripts === "function") {
  importScripts(
    "alert-policy.js",
    "setup-plan-engine.js",
    "setup-review-engine.js",
    "setup-quality-engine.js",
    "candle-data-engine.js",
    "privacy-engine.js",
    "dnse-market-data.js"
  );
}

const AI_ENDPOINT = "https://api.deepseek.com/chat/completions";
const AI_MODEL = "deepseek-v4-flash";
const AI_API_KEY_STORAGE_KEY = "finpilot_ai_api_key";
const AI_USAGE_LEDGER_STORAGE_KEY = "finpilotAiUsageLedgerV1";
const AI_BUDGET_STORAGE_KEY = "finpilotAiBudgetV1";
const AI_USAGE_SCHEMA_VERSION = "finpilot-ai-usage-v1";
const AI_USAGE_EVENT_LIMIT = 120;
const AI_USAGE_RESERVATION_LIMIT = 10000;
const AI_RESERVATION_TTL_MS = 2 * 60 * 1000;
const AI_DEFAULT_DAILY_REQUEST_LIMIT = 80;
const AI_DEFAULT_DAILY_TOKEN_LIMIT = 250000;
const PRIVACY_CONSENT_STORAGE_KEY = "finpilotPrivacyConsentV1";
const EXPERIENCE_MODE_STORAGE_KEY = "finpilotExperienceMode";
const CACHE_VERSION = "finpilot-ai-v6";
const CHAT_CACHE_VERSION = "finpilot-chat-v29";
const CAFEF_NEWS_CACHE_VERSION = "finpilot-cafef-news-v4";
const CAFEF_BASE_URL = "https://cafef.vn";
const CAFEF_LOOKBACK_DAYS = 30;
const CAFEF_MAX_NEWS = 5;
const CAFEF_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const CAFEF_HISTORICAL_CACHE_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const CAFEF_SEARCH_TIMEOUT_MS = 3500;
const CAFEF_DETAIL_TIMEOUT_MS = 4500;
const SSI_HISTORY_ENDPOINT = "https://iboard-api.ssi.com.vn/statistics/charts/history";
const SSI_HISTORY_TIMEOUT_MS = 8000;
const SSI_HISTORY_CACHE_KEY = "finpilotSsiHistoryCache";
const SSI_HISTORY_CACHE_VERSION = "finpilot-ssi-history-v2";
const SSI_HISTORY_LIVE_CACHE_TTL_MS = 2 * 60 * 1000;
const SSI_HISTORY_ARCHIVE_CACHE_TTL_MS = 180 * 24 * 60 * 60 * 1000;
// DNSE is an opt-in, read-only market-data source. Credentials live in storage.local
// (never in source, content scripts or MAIN world) and only the service worker signs.
const MARKET_DATA_SETTINGS_STORAGE_KEY = "finpilotMarketDataSettings";
const DNSE_API_KEY_STORAGE_KEY = "finpilotDnseApiKey";
const DNSE_API_SECRET_STORAGE_KEY = "finpilotDnseApiSecret";
const DNSE_HISTORY_CACHE_KEY = "finpilotDnseHistoryCache";
const DNSE_HISTORY_CACHE_VERSION = "finpilot-dnse-history-v1";
const DNSE_HISTORY_TIMEOUT_MS = 8000;
const DNSE_HISTORY_MAX_PAGES = 3;
const ALERT_SETTINGS_STORAGE_KEY = "finpilotAlertSettings";
const ALERT_HISTORY_STORAGE_KEY = "finpilotAlertHistory";
const ALERT_EMAIL_STATUS_STORAGE_KEY = "finpilotAlertEmailStatuses";
const ALERT_EMAIL_QUEUE_STORAGE_KEY = "finpilotAlertEmailQueue";
const ALERT_EMAIL_LOG_STORAGE_KEY = "finpilotAlertEmailLog";
const ALERT_ALARM_PREFIX = "finpilot-alert-flush:";
const ALERT_PENDING_ALARM = "finpilot-alert-pending-recovery";
const ALERT_PENDING_RETRY_MS = 60 * 1000;
const ALERT_OUTBOX_LEASE_MS = 60 * 1000;
const ALERT_QUEUE_MAX_EVENTS = 24;
const ALERT_WEBHOOK_TIMEOUT_MS = 8000;
const SETUP_PLANS_STORAGE_KEY = "finpilotSetupPlans";
const SETUP_REVIEWS_STORAGE_KEY = "finpilotSetupReviews";
const SETUP_QUALITY_STORAGE_KEY = "finpilotSetupQualityRecords";
const SETUP_LIFECYCLE_HEALTH_STORAGE_KEY = "finpilotSetupLifecycleHealth";
const SETUP_LIFECYCLE_SWEEP_ALARM = "finpilot-setup-lifecycle-sweep";
const SETUP_LIFECYCLE_SWEEP_PERIOD_MINUTES = 1;
let alertMutationTail = Promise.resolve();
let setupLifecycleMutationTail = Promise.resolve();
let aiCacheMutationTail = Promise.resolve();
let aiUsageMutationTail = Promise.resolve();
const aiAnalysisInFlight = new Map();
const chatInFlight = new Map();
const activeAiRequests = new Map();
const AI_ANALYSIS_CACHE_TTL_MS = 5 * 60 * 1000;
const AI_MARKET_CHAT_CACHE_TTL_MS = 5 * 60 * 1000;
const AI_GENERAL_CHAT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const AI_MAX_PAYLOAD_CHARS = 300000;
const AI_MAX_QUESTION_CHARS = 2000;
const CHAT_ANSWER_LIMITS = {
  cluster: 2200,
  candle: 2000,
  prediction: 1600,
  lookup: 650,
  general: 1200
};
const VALID_SENTIMENTS = new Set(["panic", "fomo", "neutral"]);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const sender = _sender || {};
  if (message?.type === "FINPILOT_WORKSPACE_OPEN") {
    const url = new URL(chrome.runtime.getURL("workspace.html"));
    const symbol = String(message.symbol || "").toUpperCase();
    if (/^[A-Z][A-Z0-9]{2,11}$/.test(symbol)) url.searchParams.set("symbol", symbol);
    const symbols = Array.isArray(message.symbols) ? [...new Set(message.symbols.filter((item) => typeof item === "string" && /^[A-Z][A-Z0-9]{2,11}$/.test(item)))].slice(0, 60) : [];
    if (symbols.length) url.searchParams.set("symbols", symbols.join(","));
    chrome.tabs.create({ url: url.href }).then(() => sendResponse({ ok: true })).catch((error) => sendResponse({ ok: false, error: publicErrorMessage(error) }));
    return true;
  }
  if (message?.type === "FINPILOT_AI_CANCEL") {
    sendResponse({ ok: true, result: cancelAiRequest(message.requestId) });
    return false;
  }

  if (message?.type === "FINPILOT_AI_USAGE_GET") {
    getAiUsageSnapshot()
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({ ok: false, error: publicErrorMessage(error) }));
    return true;
  }

  if (message?.type === "FINPILOT_AI_ANALYZE") {
    analyzeWithAi(message.payload, message.cacheKey, message.requestId)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({
        ok: false,
        error: publicErrorMessage(error)
      }));
    return true;
  }

  if (message?.type === "FINPILOT_AI_TEST") {
    testAiConnection(message.requestId)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({
        ok: false,
        error: publicErrorMessage(error)
      }));
    return true;
  }

  if (message?.type === "FINPILOT_CHAT") {
    answerChatWithAi(message.mode, message.payload, message.cacheKey, message.requestId)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({
        ok: false,
        error: publicErrorMessage(error)
      }));
    return true;
  }

  if (message?.type === "FINPILOT_CAFEF_NEWS") {
    fetchCafeFNews(message.payload)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({
        ok: false,
        error: publicErrorMessage(error)
      }));
    return true;
  }

  if (message?.type === "FINPILOT_DNSE_TEST") {
    // Only extension pages (Options) may probe DNSE: content-script senders carry the page
    // origin, and letting a page-triggered path burn an account's quota is not acceptable.
    if (sender.origin && !String(sender.origin).startsWith("chrome-extension://")) {
      sendResponse({ ok: false, error: "Chỉ trang cài đặt của extension được kiểm tra kết nối DNSE." });
      return true;
    }
    testDnseConnection()
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({
        ok: false,
        error: publicErrorMessage(error)
      }));
    return true;
  }

  if (message?.type === "FINPILOT_SSI_HISTORY") {
    fetchMarketHistory(message.payload)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({
        ok: false,
        error: publicErrorMessage(error)
      }));
    return true;
  }

  if (message?.type === "FINPILOT_ALERT_SEND") {
    routeAlertEmail(message.payload)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({
        ok: false,
        error: publicErrorMessage(error)
      }));
    return true;
  }

  if (message?.type === "FINPILOT_SETUP_MUTATE") {
    mutateSetupFromContent(message.action, message.payload)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({ ok: false, error: publicErrorMessage(error) }));
    return true;
  }

  if (message?.type === "FINPILOT_ALERT_HISTORY_MUTATE") {
    mutateAlertHistoryFromContent(message.action, message.payload)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({ ok: false, error: publicErrorMessage(error) }));
    return true;
  }

  if (message?.type === "FINPILOT_ALERT_TEST") {
    sendAlertWebhook(message.payload, true)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({
        ok: false,
        error: publicErrorMessage(error)
      }));
    return true;
  }

  return false;
});

chrome.alarms?.onAlarm?.addListener((alarm) => {
  if (alarm?.name === SETUP_LIFECYCLE_SWEEP_ALARM) {
    triggerSetupLifecycleSweep();
    return;
  }
  if (alarm?.name === ALERT_PENDING_ALARM) {
    void recoverPendingAlertEmails();
    return;
  }
  if (!alarm?.name?.startsWith(ALERT_ALARM_PREFIX)) {
    return;
  }
  const symbol = alarm.name.slice(ALERT_ALARM_PREFIX.length);
  void flushQueuedAlertEmail(symbol);
});

chrome.runtime.onStartup?.addListener(() => {
  void recoverPendingAlertEmails();
  ensureSetupLifecycleSweep();
  triggerSetupLifecycleSweep();
});

chrome.runtime.onInstalled?.addListener(() => {
  void recoverPendingAlertEmails();
  ensureSetupLifecycleSweep();
  triggerSetupLifecycleSweep();
});

chrome.storage?.onChanged?.addListener((changes, areaName) => {
  if (areaName === "local" && changes[ALERT_HISTORY_STORAGE_KEY]) {
    schedulePendingAlertRecovery(250);
  }
  if (areaName === "local" && changes[SETUP_PLANS_STORAGE_KEY]) {
    triggerSetupLifecycleSweep();
  }
});

if (typeof importScripts === "function") {
  schedulePendingAlertRecovery(1000);
  ensureSetupLifecycleSweep();
  triggerSetupLifecycleSweep();
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "finpilot-chat-stream") {
    return;
  }

  port.onMessage.addListener((message) => {
    if (message?.type !== "FINPILOT_CHAT_STREAM") {
      return;
    }

    streamChatWithAi(message.mode, message.payload, message.cacheKey, port, message.requestId)
      .catch((error) => {
        postPortMessage(port, {
          type: "error",
          error: publicErrorMessage(error)
        });
      });
  });
});

async function getConfiguredAiApiKey() {
  const stored = await chrome.storage.local.get([AI_API_KEY_STORAGE_KEY]);
  return String(stored?.[AI_API_KEY_STORAGE_KEY] || "").trim();
}

function createAiRequestId(rawRequestId, prefix = "ai") {
  const supplied = String(rawRequestId || "").trim().slice(0, 120);
  if (
    /^[A-Za-z0-9_-]{1,120}$/.test(supplied)
    && !["__proto__", "constructor", "prototype"].includes(supplied)
  ) {
    return supplied;
  }
  if (globalThis.crypto?.randomUUID) {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function redactSensitiveText(value) {
  return String(value || "")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[REDACTED_API_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._~+\-/=]+/gi, "Bearer [REDACTED]")
    .replace(/([?&](?:key|token|secret|signature|auth)=)[^&#\s]+/gi, "$1[REDACTED]")
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]")
    .slice(0, 500);
}

function redactSensitiveValue(value, depth = 0) {
  if (depth > 3 || value === null || value === undefined) {
    return value;
  }
  if (typeof value === "string") {
    return redactSensitiveText(value);
  }
  if (typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 12).map((item) => redactSensitiveValue(item, depth + 1));
  }
  const result = {};
  for (const [key, entry] of Object.entries(value).slice(0, 24)) {
    if (/api.?key|authorization|shared.?secret|webhook.?url|recipient|email|request.?token|access.?token|refresh.?token|cookie/i.test(key)) {
      result[key] = "[REDACTED]";
      continue;
    }
    result[key] = redactSensitiveValue(entry, depth + 1);
  }
  return result;
}

function safeErrorForLog(error) {
  return redactSensitiveValue({
    name: error?.name || "Error",
    message: error?.message || String(error || "Unknown error")
  });
}

function logFinPilotWarning(scope, error, context = {}) {
  console.warn(`[FinPilot] ${scope}`, redactSensitiveValue(context), safeErrorForLog(error));
}

function publicErrorMessage(error) {
  const message = redactSensitiveText(error?.message || String(error || "Unknown error"));
  return message || "Yêu cầu thất bại.";
}

function getVietnameseDayKey(timestamp = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(timestamp));
}

function normalizeAiBudget(value) {
  const source = value && typeof value === "object" ? value : {};
  const requestLimit = Number(source.daily_request_limit);
  const tokenLimit = Number(source.daily_token_limit);
  return {
    daily_request_limit: Number.isInteger(requestLimit) && requestLimit > 0
      ? Math.min(requestLimit, 10000)
      : AI_DEFAULT_DAILY_REQUEST_LIMIT,
    daily_token_limit: Number.isInteger(tokenLimit) && tokenLimit > 0
      ? Math.min(tokenLimit, 10000000)
      : AI_DEFAULT_DAILY_TOKEN_LIMIT
  };
}

function normalizeAiUsageLedger(value, now = Date.now()) {
  const source = value && typeof value === "object" ? value : {};
  const dayKey = getVietnameseDayKey(now);
  const sourceTotals = source.day_key === dayKey && source.totals && typeof source.totals === "object"
    ? source.totals
    : {};
  const reservations = source.day_key === dayKey && source.reservations && typeof source.reservations === "object"
    ? source.reservations
    : {};
  const activeReservations = Object.fromEntries(Object.entries(reservations)
    .filter(([, reservation]) => Number(reservation?.reserved_at_ms) > now - AI_RESERVATION_TTL_MS)
    .slice(-AI_USAGE_RESERVATION_LIMIT)
    .map(([key, reservation]) => {
      const reservationId = /^(?:req|usage)-[a-z0-9-]+$/i.test(String(reservation?.reservation_id || ""))
        ? String(reservation.reservation_id)
        : `req-${hashText(key)}`;
      return [reservationId, {
        reservation_id: reservationId,
        request_id_hash: String(reservation?.request_id_hash || hashText(key)).slice(0, 32),
        kind: String(reservation?.kind || "ai").replace(/[^a-z0-9_-]/gi, "").slice(0, 32),
        reserved_tokens: Math.max(0, Number(reservation?.reserved_tokens) || 0),
        input_chars: Math.max(0, Number(reservation?.input_chars) || 0),
        reserved_at_ms: Math.max(0, Number(reservation?.reserved_at_ms) || 0)
      }];
    }));
  return {
    schema_version: AI_USAGE_SCHEMA_VERSION,
    day_key: dayKey,
    totals: {
      requests: Math.max(0, Number(sourceTotals.requests) || 0),
      prompt_tokens: Math.max(0, Number(sourceTotals.prompt_tokens) || 0),
      completion_tokens: Math.max(0, Number(sourceTotals.completion_tokens) || 0),
      total_tokens: Math.max(0, Number(sourceTotals.total_tokens) || 0),
      succeeded: Math.max(0, Number(sourceTotals.succeeded) || 0),
      failed: Math.max(0, Number(sourceTotals.failed) || 0),
      cancelled: Math.max(0, Number(sourceTotals.cancelled) || 0)
    },
    reservations: activeReservations,
    events: (Array.isArray(source.events) ? source.events : [])
      .slice(-AI_USAGE_EVENT_LIMIT)
      .map((event) => ({
        request_id_hash: String(event?.request_id_hash || hashText(event?.request_id || "legacy")).slice(0, 32),
        kind: String(event?.kind || "ai").replace(/[^a-z0-9_-]/gi, "").slice(0, 32),
        status: ["succeeded", "failed", "cancelled"].includes(event?.status) ? event.status : "failed",
        prompt_tokens: Math.max(0, Number(event?.prompt_tokens) || 0),
        completion_tokens: Math.max(0, Number(event?.completion_tokens) || 0),
        total_tokens: Math.max(0, Number(event?.total_tokens) || 0),
        at_ms: Math.max(0, Number(event?.at_ms) || 0)
      }))
  };
}

function serializeAiUsageMutation(operation) {
  const current = aiUsageMutationTail.then(operation);
  aiUsageMutationTail = current.catch(() => undefined);
  return current;
}

function estimateAiTokens(inputChars, outputChars = 0) {
  return Math.max(1, Math.ceil(Math.max(0, Number(inputChars) || 0) / 4) + Math.ceil(Math.max(0, Number(outputChars) || 0) / 4));
}

function estimateAiReservationTokens(inputChars, maxOutputTokens = 0) {
  return Math.max(
    1,
    Math.ceil(Math.max(0, Number(inputChars) || 0) / 4)
      + Math.ceil(Math.max(0, Number(maxOutputTokens) || 0))
  );
}

function normalizeProviderUsage(usage, fallbackInputChars, fallbackOutputChars, reservedTokens) {
  const promptTokens = Math.max(0, Number(usage?.prompt_tokens ?? usage?.input_tokens) || 0);
  const completionTokens = Math.max(0, Number(usage?.completion_tokens ?? usage?.output_tokens) || 0);
  const totalTokens = Math.max(0, Number(usage?.total_tokens) || promptTokens + completionTokens || estimateAiTokens(fallbackInputChars, fallbackOutputChars));
  if (promptTokens || completionTokens || usage?.total_tokens) {
    return { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens };
  }
  const estimated = Math.min(Math.max(1, estimateAiTokens(fallbackInputChars, fallbackOutputChars)), Math.max(1, reservedTokens));
  return { prompt_tokens: Math.min(estimated, Math.ceil(Math.max(0, Number(fallbackInputChars) || 0) / 4)), completion_tokens: Math.max(0, estimated - Math.ceil(Math.max(0, Number(fallbackInputChars) || 0) / 4)), total_tokens: estimated };
}

async function readAiBudgetState() {
  const stored = await chrome.storage.local.get([AI_USAGE_LEDGER_STORAGE_KEY, AI_BUDGET_STORAGE_KEY]);
  const ledger = normalizeAiUsageLedger(stored?.[AI_USAGE_LEDGER_STORAGE_KEY]);
  const budget = normalizeAiBudget(stored?.[AI_BUDGET_STORAGE_KEY]);
  return { ledger, budget };
}

async function reserveAiBudget(requestId, kind, maxOutputTokens, inputChars) {
  return serializeAiUsageMutation(async () => {
    const { ledger, budget } = await readAiBudgetState();
    const reservedTokens = estimateAiReservationTokens(inputChars, maxOutputTokens);
    const reservedRequests = Object.keys(ledger.reservations).length;
    const reservedTotalTokens = Object.values(ledger.reservations)
      .reduce((sum, item) => sum + Math.max(0, Number(item?.reserved_tokens) || 0), 0);
    if (ledger.totals.requests + reservedRequests + 1 > budget.daily_request_limit) {
      throw new Error(`Đã chạm giới hạn ${budget.daily_request_limit} lượt AI hôm nay.`);
    }
    if (ledger.totals.total_tokens + reservedTotalTokens + reservedTokens > budget.daily_token_limit) {
      throw new Error(`Đã chạm giới hạn ${budget.daily_token_limit} token AI hôm nay.`);
    }
    const reservationId = createAiRequestId(null, "usage");
    const reservation = {
      reservation_id: reservationId,
      request_id_hash: hashText(requestId),
      kind: String(kind || "ai").slice(0, 32),
      reserved_tokens: reservedTokens,
      input_chars: Math.max(0, Number(inputChars) || 0),
      reserved_at_ms: Date.now()
    };
    ledger.reservations[reservationId] = reservation;
    await chrome.storage.local.set({ [AI_USAGE_LEDGER_STORAGE_KEY]: ledger });
    return reservation;
  });
}

async function finalizeAiBudget(reservation, status, usage, outputChars = 0) {
  if (!reservation) return;
  await serializeAiUsageMutation(async () => {
    const stored = await chrome.storage.local.get([AI_USAGE_LEDGER_STORAGE_KEY]);
    const ledger = normalizeAiUsageLedger(stored?.[AI_USAGE_LEDGER_STORAGE_KEY]);
    delete ledger.reservations[reservation.reservation_id];
    const normalized = normalizeProviderUsage(usage, reservation.input_chars, outputChars, reservation.reserved_tokens);
    ledger.totals.requests += 1;
    ledger.totals.prompt_tokens += normalized.prompt_tokens;
    ledger.totals.completion_tokens += normalized.completion_tokens;
    ledger.totals.total_tokens += normalized.total_tokens;
    if (status === "succeeded") ledger.totals.succeeded += 1;
    else if (status === "cancelled") ledger.totals.cancelled += 1;
    else ledger.totals.failed += 1;
    ledger.events.push({
      request_id_hash: reservation.request_id_hash,
      kind: reservation.kind,
      status,
      prompt_tokens: normalized.prompt_tokens,
      completion_tokens: normalized.completion_tokens,
      total_tokens: normalized.total_tokens,
      at_ms: Date.now()
    });
    ledger.events = ledger.events.slice(-AI_USAGE_EVENT_LIMIT);
    await chrome.storage.local.set({ [AI_USAGE_LEDGER_STORAGE_KEY]: ledger });
  });
}

async function getAiUsageSnapshot() {
  const { ledger, budget } = await readAiBudgetState();
  const reservedTokens = Object.values(ledger.reservations)
    .reduce((sum, item) => sum + Math.max(0, Number(item?.reserved_tokens) || 0), 0);
  return {
    schema_version: ledger.schema_version,
    day_key: ledger.day_key,
    budget,
    totals: ledger.totals,
    in_flight: Object.keys(ledger.reservations).length,
    reserved_tokens: reservedTokens,
    remaining_requests: Math.max(0, budget.daily_request_limit - ledger.totals.requests - Object.keys(ledger.reservations).length),
    remaining_tokens: Math.max(0, budget.daily_token_limit - ledger.totals.total_tokens - reservedTokens)
  };
}

function createActiveAiRequest(requestId, timeoutMs) {
  const id = String(requestId || "").slice(0, 120);
  if (activeAiRequests.has(id)) {
    throw new Error("Mã yêu cầu AI đang được sử dụng.");
  }
  const controller = new AbortController();
  const entry = { controller, cancelled: false, timed_out: false };
  activeAiRequests.set(id, entry);
  const timeout = setTimeout(() => {
    entry.timed_out = true;
    controller.abort();
  }, timeoutMs);
  return {
    id,
    signal: controller.signal,
    wasCancelled: () => entry.cancelled,
    wasTimedOut: () => entry.timed_out,
    close: () => {
      clearTimeout(timeout);
      if (activeAiRequests.get(id) === entry) activeAiRequests.delete(id);
    }
  };
}

function cancelAiRequest(rawRequestId) {
  const requestId = String(rawRequestId || "").trim().slice(0, 120);
  const entry = activeAiRequests.get(requestId);
  if (!entry) return { cancelled: false, request_id: requestId, reason: "not_found" };
  if (typeof entry.cancel === "function") {
    return {
      cancelled: Boolean(entry.cancel()),
      request_id: requestId
    };
  }
  entry.cancelled = true;
  entry.controller.abort();
  return { cancelled: true, request_id: requestId };
}

async function executeBudgetedAiRequest(meta, operation) {
  const active = createActiveAiRequest(meta.requestId, meta.timeoutMs);
  let reservation;
  try {
    reservation = await reserveAiBudget(meta.requestId, meta.kind, meta.maxOutputTokens, meta.inputChars);
  } catch (error) {
    active.close();
    throw error;
  }
  try {
    const outcome = await operation(active.signal);
    if (active.signal.aborted) {
      const abortError = new Error("AI request completed after cancellation.");
      abortError.name = "AbortError";
      abortError.usage = outcome?.usage;
      throw abortError;
    }
    const outputChars = typeof outcome?.value === "string"
      ? outcome.value.length
      : JSON.stringify(outcome?.value ?? "").length;
    await finalizeAiBudget(reservation, "succeeded", outcome?.usage, outputChars);
    return outcome?.value;
  } catch (error) {
    const status = active.wasCancelled() ? "cancelled" : "failed";
    await finalizeAiBudget(reservation, status, error?.usage);
    if (error?.name === "AbortError" || active.signal.aborted) {
      if (active.wasCancelled()) throw new Error("Yêu cầu AI đã được huỷ.");
      if (active.wasTimedOut()) throw new Error("AI phản hồi quá lâu. Hãy thử lại.");
    }
    throw error;
  } finally {
    active.close();
  }
}

async function assertExternalConsent(scope) {
  const stored = await chrome.storage.local.get([PRIVACY_CONSENT_STORAGE_KEY]);
  if (!globalThis.FinPilotPrivacyEngine) {
    throw new Error("Privacy engine chưa sẵn sàng.");
  }
  globalThis.FinPilotPrivacyEngine.assertConsent(stored?.[PRIVACY_CONSENT_STORAGE_KEY], scope);
}

async function assertOptionalOriginPermission(origins, label) {
  if (!chrome.permissions?.contains) {
    throw new Error(`${label || "Dịch vụ ngoài"} không thể xác minh quyền mạng. Hãy tải lại extension rồi thử lại.`);
  }
  const requested = Array.isArray(origins) ? origins.filter(Boolean) : [origins].filter(Boolean);
  const grants = await Promise.all(requested.map((origin) => chrome.permissions.contains({ origins: [origin] })));
  if (grants.some((granted) => !granted)) {
    throw new Error(`${label || "Dịch vụ ngoài"} chưa được cấp quyền mạng. Mở Options và cấp quyền trước khi thử lại.`);
  }
}

async function testAiConnection(rawRequestId) {
  await assertExternalConsent("ai");
  const apiKey = await getConfiguredAiApiKey();
  if (!apiKey) {
    throw new Error("Chưa có API key");
  }

  const requestId = createAiRequestId(rawRequestId, "ai-test");
  const requestBody = {
    model: AI_MODEL,
    messages: [{ role: "user", content: "Trả lời duy nhất: OK" }],
    thinking: { type: "disabled" },
    max_tokens: 8,
    stream: false
  };
  const result = await executeBudgetedAiRequest({
    requestId,
    kind: "connection_test",
    maxOutputTokens: requestBody.max_tokens,
    inputChars: JSON.stringify(requestBody).length,
    timeoutMs: 10000
  }, async (signal) => {
    const response = await fetch(AI_ENDPOINT, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(requestBody),
      signal
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error("API key không hợp lệ");
      }
      throw new Error(`AI chưa phản hồi (${response.status})`);
    }
    const data = await response.json();
    if (!data?.choices?.[0]?.message?.content) {
      throw new Error("AI trả về dữ liệu không hợp lệ");
    }
    return { value: { connected: true }, usage: data?.usage };
  });
  return { ...result, request_id: requestId };
}

function ensureSetupLifecycleSweep() {
  chrome.alarms?.create(SETUP_LIFECYCLE_SWEEP_ALARM, {
    when: Date.now() + 1000,
    periodInMinutes: SETUP_LIFECYCLE_SWEEP_PERIOD_MINUTES
  });
}

function triggerSetupLifecycleSweep() {
  void sweepSetupLifecycle().catch((error) => {
    void persistSetupLifecycleHealth({
      reason: "sweep_failed",
      error: publicErrorMessage(error)
    }).catch(() => undefined);
    logFinPilotWarning("Setup lifecycle sweep failed", error);
  });
}

function sweepSetupLifecycle(now) {
  return serializeSetupLifecycleMutation(async () => {
    const result = await sweepSetupLifecycleUnlocked(now);
    // While Radar is off the sweep is parked; keep the last real health instead of
    // overwriting it with a "nothing due" heartbeat.
    if (result?.reason !== "radar_disabled") {
      await persistSetupLifecycleHealth(result, now);
    }
    return result;
  });
}

function serializeSetupLifecycleMutation(operation) {
  const current = setupLifecycleMutationTail.then(operation);
  setupLifecycleMutationTail = current.catch(() => undefined);
  return current;
}

async function persistSetupLifecycleHealth(result = {}, checkedAtInput = Date.now()) {
  const checkedAt = Number.isFinite(Number(checkedAtInput)) ? Number(checkedAtInput) : Date.now();
  const degraded = result?.reason === "data_unavailable" || result?.reason === "sweep_failed";
  const previous = await chrome.storage.local.get([SETUP_LIFECYCLE_HEALTH_STORAGE_KEY]);
  const prior = previous?.[SETUP_LIFECYCLE_HEALTH_STORAGE_KEY] || {};
  const health = {
    schema_version: "finpilot-setup-lifecycle-health-v1",
    status: degraded ? "degraded" : "healthy",
    reason: String(result?.reason || (result?.changed ? "updated" : "nothing_due")).slice(0, 80),
    error: degraded ? String(result?.error || "SSI history is temporarily unavailable").slice(0, 240) : "",
    checked_at: new Date(checkedAt).toISOString(),
    last_success_at: degraded ? (prior.last_success_at || null) : new Date(checkedAt).toISOString(),
    deferred_plans: Math.max(0, Number(result?.deferredPlansDueToData) || 0),
    deferred_reviews: Math.max(0, Number(result?.deferredReviewsDueToData) || 0)
  };
  await chrome.storage.local.set({ [SETUP_LIFECYCLE_HEALTH_STORAGE_KEY]: health });
  return health;
}

function mutateSetupFromContent(action, payload = {}) {
  return serializeSetupLifecycleMutation(() => mutateSetupFromContentUnlocked(action, payload));
}

async function mutateSetupFromContentUnlocked(action, payload = {}) {
  const planEngine = globalThis.FinPilotSetupPlanEngine;
  const reviewEngine = globalThis.FinPilotSetupReviewEngine;
  const qualityEngine = globalThis.FinPilotSetupQualityEngine;
  if (!planEngine?.normalizeSetupPlans || !reviewEngine?.normalizeSetupReviews) {
    throw new Error("Setup Coach engine is unavailable");
  }
  if (action === "evaluate_snapshot") {
    return evaluateSetupSnapshotUnlocked(payload, planEngine, reviewEngine, qualityEngine);
  }

  const stored = await chrome.storage.local.get([
    SETUP_PLANS_STORAGE_KEY,
    SETUP_REVIEWS_STORAGE_KEY,
    SETUP_QUALITY_STORAGE_KEY
  ]);
  const plans = planEngine.normalizeSetupPlans(stored?.[SETUP_PLANS_STORAGE_KEY] || []);
  const reviews = reviewEngine.normalizeSetupReviews(stored?.[SETUP_REVIEWS_STORAGE_KEY] || []);
  let qualityRecords = qualityEngine?.normalizeSetupQualityRecords
    ? qualityEngine.normalizeSetupQualityRecords(stored?.[SETUP_QUALITY_STORAGE_KEY] || [])
    : [];
  const now = Number.isFinite(Number(payload?.now)) ? Number(payload.now) : Date.now();

  if (action === "create_plan") {
    const plan = planEngine.normalizeSetupPlan?.(payload?.plan);
    if (!plan || plan.status !== "watching") {
      throw new Error("Setup plan is invalid");
    }
    const duplicate = plans.find((item) => (
      item.status === "watching"
      && item.symbol === plan.symbol
      && item.timeframe === plan.timeframe
      && Date.parse(item.anchor?.timestamp || "") === Date.parse(plan.anchor?.timestamp || "")
    )) || null;
    if (duplicate) {
      return { created: false, plan: duplicate, plans, reviews, qualityRecords };
    }
    const quota = planEngine.assessSetupPlanQuota?.(plans);
    if (quota?.can_create === false) {
      return { created: false, quotaBlocked: true, quota, plan: null, plans, reviews, qualityRecords };
    }
    const nextPlans = planEngine.normalizeSetupPlans([plan, ...plans]);
    if (qualityEngine?.upsertSetupQualityRecord) {
      qualityRecords = qualityEngine.upsertSetupQualityRecord(qualityRecords, plan, null, now);
    }
    if (qualityEngine?.appendSetupEvidence) {
      qualityRecords = qualityEngine.appendSetupEvidence(qualityRecords, {
        plan,
        review: null,
        stage: "watching",
        transition: null,
        snapshot: {
          symbol: plan.symbol,
          timeframe: plan.timeframe,
          price: plan.anchor?.close,
          capturedAt: plan.created_at
        }
      }, now);
    }
    await chrome.storage.local.set({
      [SETUP_PLANS_STORAGE_KEY]: nextPlans,
      [SETUP_QUALITY_STORAGE_KEY]: qualityRecords
    });
    return { created: true, plan, plans: nextPlans, reviews, qualityRecords };
  }

  const planId = String(payload?.planId || "").trim();
  const planIndex = plans.findIndex((item) => item.id === planId);
  if (planIndex < 0) {
    throw new Error("Setup no longer exists");
  }
  if (action === "cancel_or_archive") {
    const result = plans[planIndex].status === "watching"
      ? planEngine.cancelSetupPlan(plans[planIndex], now)
      : planEngine.archiveSetupPlan(plans[planIndex], now);
    if (!result?.changed || !result.plan) {
      throw new Error("Setup state did not change");
    }
    plans[planIndex] = result.plan;
    const nextPlans = planEngine.normalizeSetupPlans(plans);
    await chrome.storage.local.set({ [SETUP_PLANS_STORAGE_KEY]: nextPlans });
    return { plans: nextPlans, reviews, qualityRecords, plan: result.plan };
  }
  if (action === "update_journal") {
    const result = planEngine.updateSetupJournal(plans[planIndex], payload?.patch, now);
    if (!result?.changed || !result.plan) {
      throw new Error("Setup journal is invalid or unchanged");
    }
    plans[planIndex] = result.plan;
    const nextPlans = planEngine.normalizeSetupPlans(plans);
    await chrome.storage.local.set({ [SETUP_PLANS_STORAGE_KEY]: nextPlans });
    return { plans: nextPlans, reviews, qualityRecords, plan: result.plan };
  }
  if (action === "set_feedback") {
    if (!qualityEngine?.upsertSetupQualityRecord || !qualityEngine?.setSetupFeedback) {
      throw new Error("Setup Quality engine is unavailable");
    }
    const review = reviews.find((item) => item.plan_id === planId) || null;
    qualityRecords = qualityEngine.upsertSetupQualityRecord(qualityRecords, plans[planIndex], review, now);
    const current = qualityRecords.find((item) => item.plan_id === planId) || null;
    const selectedFeedback = String(payload?.feedback || "").trim();
    const nextFeedback = current?.feedback === selectedFeedback ? null : selectedFeedback;
    qualityRecords = qualityEngine.setSetupFeedback(qualityRecords, planId, nextFeedback, now);
    await chrome.storage.local.set({ [SETUP_QUALITY_STORAGE_KEY]: qualityRecords });
    return { plans, reviews, qualityRecords, feedback: nextFeedback };
  }
  throw new Error(`Unsupported setup mutation: ${String(action || "")}`);
}

async function evaluateSetupSnapshotUnlocked(payload, planEngine, reviewEngine, qualityEngine) {
  const snapshot = payload?.snapshot && typeof payload.snapshot === "object" ? payload.snapshot : null;
  const evaluatedAt = Number.isFinite(Number(payload?.evaluatedAt)) ? Number(payload.evaluatedAt) : Date.now();
  const symbol = normalizeCafeFTicker(snapshot?.symbol);
  const timeframe = normalizeSetupTimeframeIdentity(snapshot?.timeframe);
  if (!snapshot || !symbol || !timeframe) {
    throw new Error("Setup snapshot is missing symbol or timeframe");
  }
  const stored = await chrome.storage.local.get([
    SETUP_PLANS_STORAGE_KEY,
    SETUP_REVIEWS_STORAGE_KEY,
    SETUP_QUALITY_STORAGE_KEY,
    ALERT_HISTORY_STORAGE_KEY
  ]);
  const plans = planEngine.normalizeSetupPlans(stored?.[SETUP_PLANS_STORAGE_KEY] || []);
  const reviews = reviewEngine.normalizeSetupReviews(stored?.[SETUP_REVIEWS_STORAGE_KEY] || []);
  let qualityRecords = qualityEngine?.normalizeSetupQualityRecords
    ? qualityEngine.normalizeSetupQualityRecords(stored?.[SETUP_QUALITY_STORAGE_KEY] || [])
    : [];
  const history = Array.isArray(stored?.[ALERT_HISTORY_STORAGE_KEY])
    ? stored[ALERT_HISTORY_STORAGE_KEY].filter((item) => item && typeof item === "object").slice(0, 100)
    : [];
  const alerts = [];
  let changed = false;
  let qualityChanged = false;

  for (let index = 0; index < reviews.length; index += 1) {
    const review = reviews[index];
    if (review.status !== "tracking" || review.symbol !== symbol || review.timeframe !== timeframe) {
      continue;
    }
    const result = reviewEngine.evaluateSetupReview(review, snapshot, evaluatedAt);
    if (!result?.changed || !result.review) {
      continue;
    }
    reviews[index] = result.review;
    changed = true;
    if (result.transition) {
      const alert = buildSetupReviewLifecycleAlert(result.review, result.transition);
      if (alert) alerts.push({ ...alert, email_status: "pending" });
      if (qualityEngine?.upsertSetupQualityRecord && qualityEngine?.appendSetupEvidence) {
        const plan = plans.find((item) => item.id === result.review.plan_id) || null;
        qualityRecords = qualityEngine.upsertSetupQualityRecord(qualityRecords, plan, result.review, evaluatedAt);
        qualityRecords = qualityEngine.appendSetupEvidence(qualityRecords, {
          plan,
          review: result.review,
          snapshot,
          transition: result.transition,
          stage: "review_transition"
        }, evaluatedAt);
        qualityChanged = true;
      }
    }
  }

  for (let index = 0; index < plans.length; index += 1) {
    const plan = plans[index];
    if (plan.status !== "watching" || plan.symbol !== symbol || plan.timeframe !== timeframe) {
      continue;
    }
    const result = planEngine.evaluateSetupPlan(plan, snapshot, evaluatedAt);
    if (!result?.changed || !result.plan || !result.transition) {
      continue;
    }
    if (qualityEngine?.upsertSetupQualityRecord && qualityEngine?.appendSetupEvidence) {
      qualityRecords = qualityEngine.upsertSetupQualityRecord(qualityRecords, result.plan, null, evaluatedAt);
      qualityRecords = qualityEngine.appendSetupEvidence(qualityRecords, {
        plan: result.plan,
        review: null,
        snapshot,
        transition: result.transition,
        stage: "plan_transition"
      }, evaluatedAt);
      qualityChanged = true;
    }
    plans[index] = result.plan;
    changed = true;
    const alert = planEngine.buildSetupAlert(result.plan, result.transition, snapshot);
    if (alert) alerts.push({ ...alert, email_status: "pending" });
  }

  if (reviewEngine?.createSetupReview) {
    const reviewedPlanIds = new Set(reviews.map((review) => review.plan_id));
    for (const plan of plans) {
      if (plan.status !== "confirmed" || reviewedPlanIds.has(plan.id) || plan.symbol !== symbol || plan.timeframe !== timeframe) {
        continue;
      }
      const review = reviewEngine.createSetupReview(plan, snapshot, evaluatedAt);
      if (!review) continue;
      reviews.unshift(review);
      reviewedPlanIds.add(plan.id);
      changed = true;
      if (qualityEngine?.upsertSetupQualityRecord && qualityEngine?.appendSetupEvidence) {
        qualityRecords = qualityEngine.upsertSetupQualityRecord(qualityRecords, plan, review, evaluatedAt);
        qualityRecords = qualityEngine.appendSetupEvidence(qualityRecords, {
          plan,
          review,
          snapshot,
          transition: null,
          stage: "review_created"
        }, evaluatedAt);
        qualityChanged = true;
      }
    }
  }

  if (!changed) {
    return { changed: false, plans, reviews, qualityRecords, alerts: [], history };
  }
  const knownEventIds = new Set(history.map((item) => item?.event_id).filter(Boolean));
  const newAlerts = alerts.filter((alert) => alert.event_id && !knownEventIds.has(alert.event_id) && knownEventIds.add(alert.event_id));
  const nextHistory = [...newAlerts, ...history].slice(0, 100);
  const storageUpdate = {
    [SETUP_PLANS_STORAGE_KEY]: planEngine.normalizeSetupPlans(plans),
    [SETUP_REVIEWS_STORAGE_KEY]: reviewEngine.normalizeSetupReviews(reviews),
    [ALERT_HISTORY_STORAGE_KEY]: nextHistory
  };
  if (qualityChanged) {
    storageUpdate[SETUP_QUALITY_STORAGE_KEY] = qualityRecords;
  }
  await chrome.storage.local.set(storageUpdate);
  for (const alert of newAlerts) {
    void routeAlertEmail(alert).catch((error) => logFinPilotWarning("Setup snapshot email delivery failed", error));
  }
  return {
    changed: true,
    plans: storageUpdate[SETUP_PLANS_STORAGE_KEY],
    reviews: storageUpdate[SETUP_REVIEWS_STORAGE_KEY],
    qualityRecords,
    alerts: newAlerts,
    history: nextHistory
  };
}

function mutateAlertHistoryFromContent(action, payload = {}) {
  return serializeSetupLifecycleMutation(async () => {
    const stored = await chrome.storage.local.get([ALERT_HISTORY_STORAGE_KEY]);
    const history = Array.isArray(stored?.[ALERT_HISTORY_STORAGE_KEY])
      ? stored[ALERT_HISTORY_STORAGE_KEY].filter((item) => item && typeof item === "object").slice(0, 100)
      : [];
    if (action === "insert") {
      const alert = payload?.alert && typeof payload.alert === "object" ? payload.alert : null;
      if (!alert?.event_id) throw new Error("Alert event_id is required");
      const cooldownMs = Math.max(60 * 1000, Math.min(Number(payload?.cooldownMs) || 15 * 60 * 1000, 24 * 60 * 60 * 1000));
      const duplicate = history.some((item) => isDuplicateStoredAlert(item, alert, cooldownMs));
      const next = duplicate ? history : [alert, ...history].slice(0, 100);
      if (!duplicate) await chrome.storage.local.set({ [ALERT_HISTORY_STORAGE_KEY]: next });
      return { inserted: !duplicate, history: next };
    }
    if (action === "patch_email_status") {
      const eventId = String(payload?.eventId || "").trim();
      const allowedStatuses = new Set(["local", "pending", "queued", "sent", "skipped", "failed"]);
      const status = allowedStatuses.has(payload?.status) ? payload.status : "failed";
      const next = history.map((item) => item.event_id === eventId
        ? { ...item, email_status: status, email_error: String(payload?.error || "").slice(0, 240) }
        : item);
      await chrome.storage.local.set({ [ALERT_HISTORY_STORAGE_KEY]: next });
      return { updated: true, history: next };
    }
    throw new Error(`Unsupported alert history mutation: ${String(action || "")}`);
  });
}

function isDuplicateStoredAlert(existing, candidate, cooldownMs) {
  if (existing?.event_id && existing.event_id === candidate?.event_id) return true;
  const existingAt = Date.parse(existing?.detected_at || "");
  const candidateAt = Date.parse(candidate?.detected_at || "");
  if (!Number.isFinite(existingAt) || !Number.isFinite(candidateAt) || Math.abs(candidateAt - existingAt) >= cooldownMs) {
    return false;
  }
  return alertFingerprint(existing) === alertFingerprint(candidate);
}

function alertFingerprint(alert) {
  const rules = (Array.isArray(alert?.triggered_rules) ? alert.triggered_rules : [])
    .map((rule) => `${String(rule?.type || "")}:${Number.isFinite(Number(rule?.value)) ? Number(rule.value) : ""}`)
    .sort()
    .join("|");
  return `${normalizeCafeFTicker(alert?.symbol)}|${String(alert?.signal_type || "")}|${rules}`;
}

function normalizeSetupTimeframeIdentity(timeframe) {
  const raw = String(timeframe || "").trim();
  const minute = raw.match(/^(\d{1,4})$/)?.[1] || raw.match(/^(\d{1,4})m$/)?.[1];
  if (minute && Number(minute) > 0) return String(Number(minute));
  const upper = raw.toUpperCase();
  if (upper === "D" || upper === "1D") return "1D";
  if (upper === "W" || upper === "1W") return "1W";
  if (upper === "M" || upper === "1M") return "1M";
  return null;
}

async function sweepSetupLifecycleUnlocked(nowInput, attempt = 0) {
  const planEngine = globalThis.FinPilotSetupPlanEngine;
  const reviewEngine = globalThis.FinPilotSetupReviewEngine;
  const qualityEngine = globalThis.FinPilotSetupQualityEngine;
  if (!planEngine?.expireSetupPlan || !reviewEngine?.expireSetupReview) {
    return { changed: false, expiredPlans: 0, timedOutReviews: 0, reason: "engine_unavailable" };
  }
  const now = Number.isFinite(Number(nowInput)) ? Number(nowInput) : Date.now();
  const stored = await chrome.storage.local.get([
    SETUP_PLANS_STORAGE_KEY,
    SETUP_REVIEWS_STORAGE_KEY,
    SETUP_QUALITY_STORAGE_KEY,
    ALERT_HISTORY_STORAGE_KEY,
    ALERT_SETTINGS_STORAGE_KEY
  ]);
  // Radar off is the single source of truth for monitoring: parking the sweep keeps
  // plan/review transitions and alert history consistent with the toggle the user sees.
  const alertSettings = stored?.[ALERT_SETTINGS_STORAGE_KEY] || {};
  if (alertSettings.enabled === false) {
    return {
      changed: false,
      expiredPlans: 0,
      evaluatedPlans: 0,
      timedOutReviews: 0,
      evaluatedReviews: 0,
      createdReviews: 0,
      reason: "radar_disabled"
    };
  }
  const plans = planEngine.normalizeSetupPlans(stored?.[SETUP_PLANS_STORAGE_KEY] || []);
  const reviews = reviewEngine.normalizeSetupReviews(stored?.[SETUP_REVIEWS_STORAGE_KEY] || []);
  let qualityRecords = qualityEngine?.normalizeSetupQualityRecords
    ? qualityEngine.normalizeSetupQualityRecords(stored?.[SETUP_QUALITY_STORAGE_KEY] || [])
    : null;
  const history = Array.isArray(stored?.[ALERT_HISTORY_STORAGE_KEY])
    ? stored[ALERT_HISTORY_STORAGE_KEY].filter((item) => item && typeof item === "object").slice(0, 100)
    : [];
  const alerts = [];
  let expiredPlans = 0;
  let evaluatedPlans = 0;
  let timedOutReviews = 0;
  let evaluatedReviews = 0;
  let createdReviews = 0;
  let backgroundDataErrors = 0;
  let deferredPlansDueToData = 0;
  let deferredReviewsDueToData = 0;
  const historyRequests = new Map();
  const transitionSnapshotsByPlanId = new Map();

  for (let index = 0; index < plans.length; index += 1) {
    const plan = plans[index];
    if (plan.status !== "watching") {
      continue;
    }
    const expiresAt = Date.parse(plan.expires_at);
    const replayCutoff = Math.min(now, expiresAt);
    let snapshots = [];
    try {
      snapshots = await fetchClosedSetupSnapshots(plan, replayCutoff, historyRequests);
    } catch (error) {
      backgroundDataErrors += 1;
      deferredPlansDueToData += 1;
      continue;
    }
    let transitionResult = null;
    let transitionSnapshot = null;
    for (const snapshot of snapshots) {
      const result = planEngine.evaluateSetupPlan(plan, snapshot, snapshot.capturedAt);
      if (!result?.changed || !result.plan || !result.transition) {
        continue;
      }
      transitionResult = result;
      transitionSnapshot = snapshot;
      break;
    }
    const result = transitionResult || (
      now >= expiresAt
        ? planEngine.expireSetupPlan(plan, now, null)
        : null
    );
    if (!result?.changed || !result.plan || !result.transition) {
      continue;
    }
    plans[index] = result.plan;
    if (transitionSnapshot) {
      transitionSnapshotsByPlanId.set(result.plan.id, transitionSnapshot);
    }
    if (result.plan.status === "expired") {
      expiredPlans += 1;
    } else {
      evaluatedPlans += 1;
    }
    if (qualityRecords && qualityEngine?.appendSetupEvidence) {
      qualityRecords = qualityEngine.appendSetupEvidence(qualityRecords, {
        plan: result.plan,
        review: null,
        snapshot: transitionSnapshot,
        transition: result.transition,
        stage: "plan_transition"
      }, now);
    }
    const alert = planEngine.buildSetupAlert?.(result.plan, result.transition, transitionSnapshot);
    if (alert) {
      alerts.push({ ...alert, email_status: "pending" });
    }
  }

  const planMap = new Map(plans.map((plan) => [plan.id, plan]));
  if (reviewEngine?.createSetupReview) {
    const reviewedPlanIds = new Set(reviews.map((review) => review.plan_id));
    for (const plan of plans) {
      if (plan.status !== "confirmed" || reviewedPlanIds.has(plan.id)) {
        continue;
      }
      const transitionSnapshot = transitionSnapshotsByPlanId.get(plan.id)
        || setupPlanTransitionSnapshot(plan);
      const snapshot = transitionSnapshot
        || await fetchLatestClosedSetupSnapshot(plan, now, historyRequests).catch(() => null);
      if (!snapshot) {
        continue;
      }
      const review = reviewEngine.createSetupReview(plan, snapshot, snapshot.capturedAt ?? now);
      if (!review) {
        continue;
      }
      reviews.unshift(review);
      reviewedPlanIds.add(plan.id);
      createdReviews += 1;
      if (qualityRecords && qualityEngine?.upsertSetupQualityRecord && qualityEngine?.appendSetupEvidence) {
        qualityRecords = qualityEngine.upsertSetupQualityRecord(qualityRecords, plan, review, now);
        qualityRecords = qualityEngine.appendSetupEvidence(qualityRecords, {
          plan,
          review,
          snapshot,
          transition: null,
          stage: "review_created"
        }, now);
      }
    }
  }
  for (let index = 0; index < reviews.length; index += 1) {
    let currentReview = reviews[index];
    if (currentReview.status !== "tracking") {
      continue;
    }
    const plan = planMap.get(currentReview.plan_id) || null;
    const expiresAt = Date.parse(currentReview.expires_at);
    const replayCutoff = Math.min(now, expiresAt);
    const replayAfter = Date.parse(currentReview.updated_at);
    let replaySucceeded = true;
    let reviewChanged = false;
    let transitionResult = null;
    let transitionSnapshot = null;
    let lastSnapshot = setupReviewLastKnownSnapshot(currentReview);

    if (plan && replayAfter < replayCutoff) {
      let snapshots = [];
      try {
        snapshots = await fetchClosedSetupSnapshots(plan, replayCutoff, historyRequests);
      } catch (error) {
        backgroundDataErrors += 1;
        deferredReviewsDueToData += 1;
        replaySucceeded = false;
      }
      if (replaySucceeded) {
        for (const snapshot of snapshots) {
          if (snapshot.capturedAt <= replayAfter) {
            continue;
          }
          lastSnapshot = snapshot;
          const result = reviewEngine.evaluateSetupReview(currentReview, snapshot, snapshot.capturedAt);
          if (!result?.changed || !result.review) {
            continue;
          }
          currentReview = result.review;
          reviews[index] = currentReview;
          reviewChanged = true;
          if (result.transition) {
            transitionResult = result;
            transitionSnapshot = snapshot;
            break;
          }
        }
      }
    }

    if (transitionResult) {
      evaluatedReviews += 1;
      alerts.push(buildSetupReviewLifecycleAlert(transitionResult.review, transitionResult.transition));
      if (plan && qualityRecords && qualityEngine?.appendSetupEvidence) {
        qualityRecords = qualityEngine.appendSetupEvidence(qualityRecords, {
          plan,
          review: transitionResult.review,
          snapshot: transitionSnapshot,
          transition: transitionResult.transition,
          stage: "review_transition"
        }, now);
      }
      continue;
    }
    if (!replaySucceeded) {
      continue;
    }
    if (currentReview.status === "tracking" && now >= expiresAt) {
      const result = reviewEngine.expireSetupReview(currentReview, now, lastSnapshot);
      if (!result?.changed || !result.review || !result.transition) {
        continue;
      }
      reviews[index] = result.review;
      timedOutReviews += 1;
      if (plan && qualityRecords && qualityEngine?.appendSetupEvidence) {
        qualityRecords = qualityEngine.appendSetupEvidence(qualityRecords, {
          plan,
          review: result.review,
          snapshot: lastSnapshot,
          transition: result.transition,
          stage: "review_transition"
        }, now);
      }
      alerts.push(buildSetupReviewLifecycleAlert(result.review, result.transition));
      continue;
    }
    if (reviewChanged) {
      evaluatedReviews += 1;
    }
  }

  if (!expiredPlans && !evaluatedPlans && !timedOutReviews && !evaluatedReviews && !createdReviews) {
    return {
      changed: false,
      expiredPlans: 0,
      evaluatedPlans: 0,
      timedOutReviews: 0,
      evaluatedReviews: 0,
      createdReviews: 0,
      backgroundDataErrors,
      deferredPlansDueToData,
      deferredReviewsDueToData,
      reason: backgroundDataErrors ? "data_unavailable" : "nothing_due"
    };
  }

  const knownEventIds = new Set(history.map((item) => item?.event_id).filter(Boolean));
  const newAlerts = alerts.filter((alert) => {
    if (!alert?.event_id || knownEventIds.has(alert.event_id)) {
      return false;
    }
    knownEventIds.add(alert.event_id);
    return true;
  });
  const storageUpdate = {
    [SETUP_PLANS_STORAGE_KEY]: planEngine.normalizeSetupPlans(plans),
    [SETUP_REVIEWS_STORAGE_KEY]: reviewEngine.normalizeSetupReviews(reviews),
    [ALERT_HISTORY_STORAGE_KEY]: [...newAlerts, ...history].slice(0, 100)
  };
  if (qualityRecords) {
    storageUpdate[SETUP_QUALITY_STORAGE_KEY] = qualityRecords;
  }
  const latest = await chrome.storage.local.get([
    SETUP_PLANS_STORAGE_KEY,
    SETUP_REVIEWS_STORAGE_KEY,
    SETUP_QUALITY_STORAGE_KEY,
    ALERT_HISTORY_STORAGE_KEY
  ]);
  if (setupLifecycleStorageDigest(latest) !== setupLifecycleStorageDigest(stored)) {
    if (attempt < 2) {
      return sweepSetupLifecycleUnlocked(now, attempt + 1);
    }
    return { changed: false, expiredPlans: 0, timedOutReviews: 0, reason: "concurrent_storage_change" };
  }
  await chrome.storage.local.set(storageUpdate);
  for (const alert of newAlerts) {
    void routeAlertEmail(alert).catch((error) => {
      logFinPilotWarning("Setup lifecycle email delivery failed", error);
    });
  }
  return {
    changed: true,
    expiredPlans,
    evaluatedPlans,
    timedOutReviews,
    evaluatedReviews,
    createdReviews,
    backgroundDataErrors,
    deferredPlansDueToData,
    deferredReviewsDueToData,
    alerts: newAlerts.length
  };
}

function setupReviewLastKnownSnapshot(review) {
  const checkpoint = review?.metric_provenance?.last_snapshot;
  const capturedAt = Date.parse(checkpoint?.captured_at || "");
  const updatedAt = Date.parse(review?.updated_at || "");
  const price = Number(checkpoint?.price);
  if (!review?.symbol || !Number.isFinite(capturedAt) || capturedAt !== updatedAt || !Number.isFinite(price) || price <= 0) {
    return null;
  }
  return {
    symbol: review.symbol,
    timeframe: review.timeframe,
    price,
    capturedAt,
    source: "setup_review_metric_provenance"
  };
}

function setupPlanTransitionSnapshot(plan) {
  const transition = plan?.transition;
  const price = Number(transition?.price);
  const capturedAt = Date.parse(transition?.captured_at || transition?.occurred_at || "");
  if (!plan?.symbol || !Number.isFinite(price) || price <= 0 || !Number.isFinite(capturedAt)) {
    return null;
  }
  return {
    symbol: plan.symbol,
    timeframe: plan.timeframe,
    price,
    capturedAt,
    isBarClosed: true,
    barTimestamp: transition?.bar_timestamp || null,
    source: transition?.snapshot_source || "setup_plan_transition"
  };
}

async function fetchLatestClosedSetupSnapshot(plan, now, requestCache = new Map()) {
  const snapshots = await fetchClosedSetupSnapshots(plan, now, requestCache);
  return snapshots[snapshots.length - 1] || null;
}

async function fetchClosedSetupSnapshots(plan, cutoffInput, requestCache = new Map()) {
  const symbol = normalizeCafeFTicker(plan?.symbol);
  const timeframe = normalizeSsiHistoryResolution(plan?.timeframe);
  const cutoff = Number(cutoffInput);
  const activationAt = Date.parse(plan?.activation_at || "");
  if (!symbol || !Number.isFinite(cutoff) || !Number.isFinite(activationAt)) {
    return [];
  }
  if (!timeframe) {
    throw new Error(`Khung ${String(plan?.timeframe || "")} chưa được SSI history background hỗ trợ.`);
  }
  const targetDateKey = vietnamDateKey(cutoff);
  const key = `${symbol}|${timeframe}|${targetDateKey}|${cutoff}|${activationAt}`;
  if (!requestCache.has(key)) {
    requestCache.set(key, fetchSsiHistory({
      symbol,
      timeframe,
      dateKey: targetDateKey,
      targetTimestamp: new Date(cutoff).toISOString()
    }, {
      includeLifecycleHistory: true,
      historyStartTimestamp: new Date(activationAt).toISOString()
    }));
  }
  const history = await requestCache.get(key);
  const bars = Array.isArray(history?.lifecycle_history)
    ? history.lifecycle_history
    : Array.isArray(history?.analysis_history) ? history.analysis_history : [];
  const closed = bars
    .map((bar) => {
      const barTimestamp = Date.parse(bar?.timestamp || "");
      const endTime = Date.parse(bar?.end_time || "");
      const close = Number(bar?.close);
      return { bar, barTimestamp, endTime, close };
    })
    .filter(({ barTimestamp, endTime, close }) => (
      Number.isFinite(barTimestamp)
      && Number.isFinite(endTime)
      && Number.isFinite(close)
      && close > 0
      && barTimestamp > activationAt
      && endTime <= cutoff
    ))
    .sort((left, right) => left.endTime - right.endTime || left.barTimestamp - right.barTimestamp);
  const seen = new Set();
  const snapshots = [];
  for (const item of closed) {
    const dedupeKey = `${item.barTimestamp}|${item.endTime}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    snapshots.push({
      symbol,
      timeframe: plan.timeframe,
      price: item.close,
      capturedAt: item.endTime,
      isBarClosed: true,
      barTimestamp: item.bar.timestamp,
      source: "ssi_history_background",
      candle: item.bar
    });
  }
  return snapshots;
}

function setupLifecycleStorageDigest(stored) {
  return hashText(stableStringify({
    plans: stored?.[SETUP_PLANS_STORAGE_KEY] || [],
    reviews: stored?.[SETUP_REVIEWS_STORAGE_KEY] || [],
    quality: stored?.[SETUP_QUALITY_STORAGE_KEY] || [],
    history: stored?.[ALERT_HISTORY_STORAGE_KEY] || []
  }));
}

function buildSetupReviewLifecycleAlert(review, transition) {
  const status = review?.status;
  const signalType = `setup_review_${status}`;
  const statusLabels = {
    follow_through: "Setup có diễn biến tiếp nối",
    failed: "Setup mất điều kiện sau xác nhận",
    timed_out: "Hậu kiểm setup đã hết thời gian"
  };
  const conditionLabel = transition?.condition
    ? `${transition.condition.type === "price_above" ? "Giá vượt" : "Giá xuống dưới"} ${transition.condition.price}`
    : "Hết cửa sổ hậu kiểm";
  return {
    event_id: transition.event_id,
    symbol: review.symbol,
    detected_at: transition.occurred_at,
    severity: status === "follow_through" ? "strong" : "attention",
    signal_type: signalType,
    signal_label: statusLabels[status] || "Hậu kiểm setup cập nhật",
    triggered_rules: [{ type: signalType, label: conditionLabel }],
    market_snapshot: {
      price: transition.price,
      captured_at: transition.captured_at,
      timeframe: review.timeframe,
      mfe_percent: review.mfe_percent,
      mae_percent: review.mae_percent,
      snapshot_source: transition.snapshot_source
    },
    source: "Setup Coach",
    setup_plan_id: review.plan_id,
    setup_review_status: review.status,
    email_status: "pending"
  };
}

function routeAlertEmail(payload) {
  return serializeAlertMutation(() => routeAlertEmailWithClaim(payload));
}

async function routeAlertEmailWithClaim(payload) {
  const event = sanitizeAlertPayload(payload);
  const now = Date.now();
  const statuses = await readAlertEmailStatuses();
  const existing = statuses[event.event_id];
  if (isFinalAlertEmailStatus(existing?.status)) {
    return resultFromAlertEmailStatus(existing, true);
  }
  if (existing?.status === "queued") {
    schedulePendingAlertRecovery(ALERT_PENDING_RETRY_MS);
    return resultFromAlertEmailStatus(existing, true);
  }
  if (existing?.status === "processing" && now - Number(existing.updated_at_ms || 0) < ALERT_PENDING_RETRY_MS) {
    schedulePendingAlertRecovery(ALERT_PENDING_RETRY_MS);
    return { sent: false, pending: true, duplicate: true, reason: "Email alert is already processing" };
  }

  await writeAlertEmailStatus(statuses, event.event_id, "processing", "", now);
  schedulePendingAlertRecovery(ALERT_PENDING_RETRY_MS);
  try {
    const result = await routeAlertEmailUnlocked(event);
    const nextStatus = result?.queued
      ? "queued"
      : result?.sent
        ? "sent"
        : result?.skipped
          ? "skipped"
          : "failed";
    if (nextStatus === "sent") {
      await persistSentAlertEmailState([event], {
        symbol: event.symbol,
        sent_at_ms: Date.now(),
        event_id: event.event_id
      });
    } else {
      await writeAlertEmailStatus(
        statuses,
        event.event_id,
        nextStatus,
        result?.reason || result?.error || "",
        Date.now()
      );
    }
    return result;
  } catch (error) {
    await writeAlertEmailStatus(statuses, event.event_id, "failed", publicErrorMessage(error || "Email alert failed"), Date.now());
    throw error;
  }
}

async function routeAlertEmailUnlocked(payload) {
  const stored = await chrome.storage.local.get([ALERT_SETTINGS_STORAGE_KEY]);
  const settings = stored?.[ALERT_SETTINGS_STORAGE_KEY] || {};
  if (!settings.emailEnabled) {
    return { sent: false, skipped: true, reason: "Email cảnh báo đang tắt" };
  }
  const decision = globalThis.FinPilotAlertPolicy.evaluateEmailEligibility(payload, settings);
  if (!decision.eligible) {
    return { sent: false, skipped: true, reason: decision.reason };
  }
  if (decision.policy.emailMode === "immediate") {
    return sendAlertWithRateLimitUnlocked(payload, settings);
  }
  return queueAlertEmailUnlocked(payload, decision.policy);
}

function serializeAlertMutation(operation) {
  const current = alertMutationTail.then(operation);
  alertMutationTail = current.catch(() => undefined);
  return current;
}

async function readAlertEmailStatuses() {
  const stored = await chrome.storage.local.get([ALERT_EMAIL_STATUS_STORAGE_KEY]);
  const statuses = stored?.[ALERT_EMAIL_STATUS_STORAGE_KEY];
  return statuses && typeof statuses === "object" && !Array.isArray(statuses)
    ? { ...statuses }
    : {};
}

function compactAlertEmailStatuses(statuses) {
  return Object.fromEntries(Object.entries(statuses || {})
    .filter(([eventId, value]) => eventId && value && typeof value === "object")
    .sort((left, right) => Number(right[1].updated_at_ms || 0) - Number(left[1].updated_at_ms || 0))
    .slice(0, 200));
}

async function writeAlertEmailStatus(statuses, eventId, status, error, updatedAt) {
  statuses[eventId] = {
    status,
    error: error || "",
    updated_at_ms: Number.isFinite(Number(updatedAt)) ? Number(updatedAt) : Date.now()
  };
  await chrome.storage.local.set({
    [ALERT_EMAIL_STATUS_STORAGE_KEY]: compactAlertEmailStatuses(statuses)
  });
}

function isFinalAlertEmailStatus(status) {
  return ["sent", "skipped", "failed"].includes(status);
}

function resultFromAlertEmailStatus(value, duplicate) {
  const status = value?.status;
  return {
    sent: status === "sent",
    queued: status === "queued",
    pending: status === "processing",
    skipped: status === "skipped",
    failed: status === "failed",
    duplicate: Boolean(duplicate),
    reason: value?.error || ""
  };
}

function schedulePendingAlertRecovery(delayMs) {
  const delay = Math.max(100, Number(delayMs) || 0);
  chrome.alarms?.create(ALERT_PENDING_ALARM, { when: Date.now() + delay });
}

async function recoverPendingAlertEmails() {
  return serializeAlertMutation(recoverPendingAlertEmailsUnlocked);
}

async function recoverPendingAlertEmailsUnlocked() {
  await recoverQueuedAlertEmailsUnlocked();
  const stored = await chrome.storage.local.get([
    ALERT_HISTORY_STORAGE_KEY,
    ALERT_EMAIL_STATUS_STORAGE_KEY
  ]);
  const history = Array.isArray(stored?.[ALERT_HISTORY_STORAGE_KEY])
    ? stored[ALERT_HISTORY_STORAGE_KEY]
    : [];
  const statuses = stored?.[ALERT_EMAIL_STATUS_STORAGE_KEY] && typeof stored[ALERT_EMAIL_STATUS_STORAGE_KEY] === "object"
    ? stored[ALERT_EMAIL_STATUS_STORAGE_KEY]
    : {};
  const now = Date.now();
  for (const alert of history.slice(0, 100)) {
    if (alert?.email_status !== "pending" || !alert?.event_id) {
      continue;
    }
    const existing = statuses[alert.event_id];
    if (isFinalAlertEmailStatus(existing?.status)) {
      continue;
    }
    if (existing?.status === "processing") {
      const remaining = ALERT_PENDING_RETRY_MS - (now - Number(existing.updated_at_ms || 0));
      if (remaining > 0) {
        schedulePendingAlertRecovery(remaining);
        continue;
      }
    }
    try {
      await routeAlertEmailWithClaim(alert);
    } catch (error) {
      logFinPilotWarning("Pending alert email recovery failed", error);
    }
  }
}

async function recoverQueuedAlertEmailsUnlocked() {
  const stored = await chrome.storage.local.get([
    ALERT_EMAIL_QUEUE_STORAGE_KEY,
    ALERT_EMAIL_STATUS_STORAGE_KEY,
    ALERT_EMAIL_LOG_STORAGE_KEY
  ]);
  const queue = normalizeAlertEmailQueue(stored?.[ALERT_EMAIL_QUEUE_STORAGE_KEY]);
  const statuses = stored?.[ALERT_EMAIL_STATUS_STORAGE_KEY] && typeof stored[ALERT_EMAIL_STATUS_STORAGE_KEY] === "object"
    ? stored[ALERT_EMAIL_STATUS_STORAGE_KEY]
    : {};
  const now = Date.now();
  const log = globalThis.FinPilotAlertPolicy.compactLog(stored?.[ALERT_EMAIL_LOG_STORAGE_KEY]);
  let changed = false;
  let logChanged = false;

  for (const [symbol, entry] of Object.entries(queue)) {
    const claimedIds = entry.claimed_event_ids || [];
    if (
      entry.state === "processing"
      && claimedIds.length
      && claimedIds.every((eventId) => isFinalAlertEmailStatus(statuses[eventId]?.status))
    ) {
      if (
        entry.delivery_event_id
        && claimedIds.every((eventId) => statuses[eventId]?.status === "sent")
        && !log.some((item) => item?.event_id === entry.delivery_event_id)
      ) {
        log.push({ symbol, sent_at_ms: Number(entry.updated_at_ms || now), event_id: entry.delivery_event_id });
        logChanged = true;
      }
      const remaining = entry.events.filter((event) => !claimedIds.includes(event.event_id));
      if (!remaining.length) {
        delete queue[symbol];
      } else {
        queue[symbol] = resetQueuedAlertEntry(entry, remaining, now + 100);
        chrome.alarms?.create(`${ALERT_ALARM_PREFIX}${symbol}`, { when: now + 100 });
      }
      changed = true;
      continue;
    }

    const when = entry.state === "processing"
      ? Math.max(now + 100, Number(entry.lease_expires_at_ms || 0))
      : Math.max(now + 100, Number(entry.scheduled_at_ms || 0));
    chrome.alarms?.create(`${ALERT_ALARM_PREFIX}${symbol}`, { when });
  }

  if (changed || logChanged) {
    await chrome.storage.local.set({
      [ALERT_EMAIL_QUEUE_STORAGE_KEY]: queue,
      [ALERT_EMAIL_LOG_STORAGE_KEY]: globalThis.FinPilotAlertPolicy.compactLog(log)
    });
  }
}

function queueAlertEmail(payload, policy) {
  return serializeAlertMutation(() => queueAlertEmailUnlocked(payload, policy));
}

async function queueAlertEmailUnlocked(payload, policy) {
  const event = sanitizeAlertPayload(payload);
  const symbol = event.symbol;
  const now = Date.now();
  const stored = await chrome.storage.local.get([ALERT_EMAIL_QUEUE_STORAGE_KEY]);
  const queue = normalizeAlertEmailQueue(stored?.[ALERT_EMAIL_QUEUE_STORAGE_KEY]);
  const current = queue[symbol] || null;
  const currentEvents = Array.isArray(current?.events) ? current.events : [];
  const alreadyQueued = currentEvents.some((queuedEvent) => queuedEvent.event_id === event.event_id);
  const scheduledAt = current?.scheduled_at_ms || now + policy.emailGroupMinutes * 60 * 1000;
  const events = alreadyQueued
    ? currentEvents
    : retainQueuedAlertEvents([...currentEvents, event], current?.claimed_event_ids || []);
  queue[symbol] = current
    ? { ...current, events, updated_at_ms: now }
    : createQueuedAlertEntry(events, scheduledAt);
  await chrome.storage.local.set({ [ALERT_EMAIL_QUEUE_STORAGE_KEY]: queue });
  const alarmAt = queue[symbol].state === "processing"
    ? Math.max(now + 100, queue[symbol].lease_expires_at_ms)
    : scheduledAt;
  chrome.alarms.create(`${ALERT_ALARM_PREFIX}${symbol}`, { when: alarmAt });
  return {
    sent: false,
    queued: true,
    grouped_until: new Date(scheduledAt).toISOString(),
    reason: `Đã gom cảnh báo ${policy.emailGroupMinutes} phút để tránh gửi dồn`
  };
}

function flushQueuedAlertEmail(symbol) {
  return serializeAlertMutation(() => flushQueuedAlertEmailUnlocked(symbol));
}

async function flushQueuedAlertEmailUnlocked(symbol) {
  const stored = await chrome.storage.local.get([
    ALERT_SETTINGS_STORAGE_KEY,
    ALERT_EMAIL_QUEUE_STORAGE_KEY,
    ALERT_EMAIL_LOG_STORAGE_KEY
  ]);
  const settings = stored?.[ALERT_SETTINGS_STORAGE_KEY] || {};
  const queue = normalizeAlertEmailQueue(stored?.[ALERT_EMAIL_QUEUE_STORAGE_KEY]);
  const entry = queue[symbol];
  if (!entry || !Array.isArray(entry.events) || !entry.events.length) {
    return;
  }
  const now = Date.now();
  if (entry.state === "processing" && entry.lease_expires_at_ms > now) {
    chrome.alarms?.create(`${ALERT_ALARM_PREFIX}${symbol}`, { when: entry.lease_expires_at_ms });
    return { sent: false, pending: true, reason: "Alert outbox batch is already processing" };
  }

  const claimedIds = entry.state === "processing" && entry.claimed_event_ids.length
    ? entry.claimed_event_ids
    : entry.events.slice(0, ALERT_QUEUE_MAX_EVENTS).map((event) => event.event_id);
  const events = entry.events.filter((event) => claimedIds.includes(event.event_id));
  if (!events.length) {
    delete queue[symbol];
    await chrome.storage.local.set({ [ALERT_EMAIL_QUEUE_STORAGE_KEY]: queue });
    return;
  }
  const deliveryEventId = entry.delivery_event_id || createGroupedAlertEventId(symbol, claimedIds);
  queue[symbol] = {
    ...entry,
    state: "processing",
    delivery_event_id: deliveryEventId,
    claimed_event_ids: claimedIds,
    lease_expires_at_ms: now + ALERT_OUTBOX_LEASE_MS,
    updated_at_ms: now
  };
  await chrome.storage.local.set({ [ALERT_EMAIL_QUEUE_STORAGE_KEY]: queue });
  await updateQueuedAlertStatuses(events, "processing", "");
  schedulePendingAlertRecovery(ALERT_OUTBOX_LEASE_MS);

  const policy = globalThis.FinPilotAlertPolicy.normalizePolicy(settings);
  if (!settings.emailEnabled) {
    await updateQueuedAlertStatuses(events, "skipped", "Email cảnh báo đã tắt");
    await completeQueuedAlertBatch(symbol, claimedIds, policy.emailGroupMinutes * 60 * 1000);
    return { sent: false, skipped: true };
  }
  const combined = combineQueuedAlerts(events, deliveryEventId);
  const eligibility = globalThis.FinPilotAlertPolicy.evaluateEmailEligibility(combined, settings);
  if (!eligibility.eligible) {
    await updateQueuedAlertStatuses(events, "skipped", eligibility.reason);
    await completeQueuedAlertBatch(symbol, claimedIds, policy.emailGroupMinutes * 60 * 1000);
    return { sent: false, skipped: true, reason: eligibility.reason };
  }
  const log = globalThis.FinPilotAlertPolicy.compactLog(stored?.[ALERT_EMAIL_LOG_STORAGE_KEY]);
  const limit = globalThis.FinPilotAlertPolicy.evaluateRateLimit(symbol, log, policy);
  if (limit.limited) {
    await updateQueuedAlertStatuses(events, "skipped", limit.reason);
    await completeQueuedAlertBatch(symbol, claimedIds, policy.emailGroupMinutes * 60 * 1000);
    return { sent: false, skipped: true, reason: limit.reason };
  }

  let result;
  try {
    result = await sendAlertWebhook(combined, false);
  } catch (error) {
    await updateQueuedAlertStatuses(events, "failed", publicErrorMessage(error || "Không gửi được email"));
    await completeQueuedAlertBatch(symbol, claimedIds, policy.emailGroupMinutes * 60 * 1000);
    return { sent: false, failed: true, reason: publicErrorMessage(error || "Không gửi được email") };
  }
  if (result.sent) {
    await persistSentAlertEmailState(events, {
      symbol,
      sent_at_ms: Date.now(),
      event_id: combined.event_id
    });
    await completeQueuedAlertBatch(symbol, claimedIds, policy.emailGroupMinutes * 60 * 1000);
  }
  return result;
}

async function completeQueuedAlertBatch(symbol, claimedIds, nextDelayMs) {
  const stored = await chrome.storage.local.get([ALERT_EMAIL_QUEUE_STORAGE_KEY]);
  const queue = normalizeAlertEmailQueue(stored?.[ALERT_EMAIL_QUEUE_STORAGE_KEY]);
  const current = queue[symbol];
  if (!current) {
    return;
  }
  const claimed = new Set(claimedIds);
  const remaining = current.events.filter((event) => !claimed.has(event.event_id));
  if (!remaining.length) {
    delete queue[symbol];
  } else {
    const scheduledAt = Date.now() + Math.max(100, Number(nextDelayMs) || 0);
    queue[symbol] = resetQueuedAlertEntry(current, remaining, scheduledAt);
    chrome.alarms?.create(`${ALERT_ALARM_PREFIX}${symbol}`, { when: scheduledAt });
  }
  await chrome.storage.local.set({ [ALERT_EMAIL_QUEUE_STORAGE_KEY]: queue });
}

function sendAlertWithRateLimit(payload, settings) {
  return serializeAlertMutation(() => sendAlertWithRateLimitUnlocked(payload, settings));
}

async function sendAlertWithRateLimitUnlocked(payload, settings) {
  const event = sanitizeAlertPayload(payload);
  const stored = await chrome.storage.local.get([ALERT_EMAIL_LOG_STORAGE_KEY]);
  const log = globalThis.FinPilotAlertPolicy.compactLog(stored?.[ALERT_EMAIL_LOG_STORAGE_KEY]);
  const limit = globalThis.FinPilotAlertPolicy.evaluateRateLimit(event.symbol, log, settings);
  if (limit.limited) {
    return { sent: false, skipped: true, reason: limit.reason };
  }
  return sendAlertWebhook(event, false);
}

function combineQueuedAlerts(events, deliveryEventId) {
  const latest = events[events.length - 1];
  const uniqueRules = new Map();
  events.flatMap((event) => event.triggered_rules || []).forEach((rule) => {
    uniqueRules.set(`${rule.type}:${rule.direction || ""}`, rule);
  });
  return {
    ...latest,
    event_id: deliveryEventId || createGroupedAlertEventId(latest.symbol, events.map((event) => event.event_id)),
    severity: events.some((event) => event.severity === "strong") ? "strong" : latest.severity,
    triggered_rules: [...uniqueRules.values()].slice(0, 8),
    grouped_count: events.length,
    grouped_event_ids: events.map((event) => event.event_id)
  };
}

function normalizeAlertEmailQueue(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const queue = {};
  for (const [symbolKey, rawEntry] of Object.entries(value)) {
    const symbol = String(symbolKey || "").toUpperCase().slice(0, 10);
    const normalizedEvents = normalizeQueuedAlertEvents(rawEntry?.events);
    if (!symbol || !normalizedEvents.length) {
      continue;
    }
    const claimedIds = Array.isArray(rawEntry?.claimed_event_ids)
      ? [...new Set(rawEntry.claimed_event_ids.map((item) => String(item || "").slice(0, 120)))]
        .filter((eventId) => normalizedEvents.some((event) => event.event_id === eventId))
        .slice(0, ALERT_QUEUE_MAX_EVENTS)
      : [];
    const events = retainQueuedAlertEvents(normalizedEvents, claimedIds);
    const isProcessing = rawEntry?.state === "processing" && claimedIds.length > 0;
    queue[symbol] = {
      scheduled_at_ms: finiteTimestamp(rawEntry?.scheduled_at_ms, Date.now() + 100),
      state: isProcessing ? "processing" : "queued",
      lease_expires_at_ms: isProcessing ? finiteTimestamp(rawEntry?.lease_expires_at_ms, 0) : 0,
      delivery_event_id: isProcessing ? String(rawEntry?.delivery_event_id || "").slice(0, 120) : "",
      claimed_event_ids: isProcessing ? claimedIds : [],
      updated_at_ms: finiteTimestamp(rawEntry?.updated_at_ms, 0),
      events
    };
  }
  return queue;
}

function normalizeQueuedAlertEvents(values) {
  const seen = new Set();
  const events = [];
  for (const value of Array.isArray(values) ? values : []) {
    const eventId = String(value?.event_id || "").trim().slice(0, 120);
    if (!eventId || seen.has(eventId)) {
      continue;
    }
    seen.add(eventId);
    events.push(sanitizeAlertPayload({ ...value, event_id: eventId }));
  }
  return events;
}

function retainQueuedAlertEvents(events, claimedIds) {
  const normalized = normalizeQueuedAlertEvents(events);
  const claimed = new Set(claimedIds);
  if (!claimed.size) {
    return normalized;
  }
  const claimedEvents = normalized.filter((event) => claimed.has(event.event_id));
  const pendingEvents = normalized.filter((event) => !claimed.has(event.event_id));
  return [...claimedEvents, ...pendingEvents];
}

function createQueuedAlertEntry(events, scheduledAt) {
  return {
    scheduled_at_ms: scheduledAt,
    state: "queued",
    lease_expires_at_ms: 0,
    delivery_event_id: "",
    claimed_event_ids: [],
    updated_at_ms: Date.now(),
    events
  };
}

function resetQueuedAlertEntry(entry, events, scheduledAt) {
  return {
    ...entry,
    scheduled_at_ms: scheduledAt,
    state: "queued",
    lease_expires_at_ms: 0,
    delivery_event_id: "",
    claimed_event_ids: [],
    updated_at_ms: Date.now(),
    events
  };
}

function createGroupedAlertEventId(symbol, eventIds) {
  const normalizedIds = [...new Set(eventIds.map((item) => String(item || "")))].sort();
  return `${String(symbol || "UNKNOWN").toUpperCase().slice(0, 10)}-${hashText(normalizedIds.join("|"))}-grouped`.slice(0, 120);
}

function finiteTimestamp(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

async function updateQueuedAlertStatuses(events, status, error) {
  const statuses = await readAlertEmailStatuses();
  const updatedAt = Date.now();
  for (const event of events) {
    const eventId = String(event?.event_id || "").trim();
    if (eventId) {
      statuses[eventId] = { status, error: error || "", updated_at_ms: updatedAt };
    }
  }
  await chrome.storage.local.set({
    [ALERT_EMAIL_STATUS_STORAGE_KEY]: compactAlertEmailStatuses(statuses)
  });
}

async function persistSentAlertEmailState(events, logEntry) {
  const stored = await chrome.storage.local.get([
    ALERT_EMAIL_STATUS_STORAGE_KEY,
    ALERT_EMAIL_LOG_STORAGE_KEY
  ]);
  const statuses = stored?.[ALERT_EMAIL_STATUS_STORAGE_KEY] && typeof stored[ALERT_EMAIL_STATUS_STORAGE_KEY] === "object"
    ? { ...stored[ALERT_EMAIL_STATUS_STORAGE_KEY] }
    : {};
  const updatedAt = Date.now();
  for (const event of events) {
    const eventId = String(event?.event_id || "").trim();
    if (eventId) {
      statuses[eventId] = { status: "sent", error: "", updated_at_ms: updatedAt };
    }
  }
  const log = globalThis.FinPilotAlertPolicy.compactLog(stored?.[ALERT_EMAIL_LOG_STORAGE_KEY]);
  if (logEntry?.event_id && !log.some((item) => item?.event_id === logEntry.event_id)) {
    log.push(logEntry);
  }
  await chrome.storage.local.set({
    [ALERT_EMAIL_STATUS_STORAGE_KEY]: compactAlertEmailStatuses(statuses),
    [ALERT_EMAIL_LOG_STORAGE_KEY]: globalThis.FinPilotAlertPolicy.compactLog(log)
  });
}

async function sendAlertWebhook(payload, isTest) {
  await assertExternalConsent("email");
  await assertOptionalOriginPermission([
    "https://script.google.com/*",
    "https://script.googleusercontent.com/*"
  ], "Google Apps Script");
  const stored = await chrome.storage.local.get([ALERT_SETTINGS_STORAGE_KEY]);
  const settings = stored?.[ALERT_SETTINGS_STORAGE_KEY] || {};
  if (!isTest && !settings.emailEnabled) {
    return { sent: false, skipped: true, reason: "Email cảnh báo đang tắt" };
  }

  const webhookUrl = String(settings.webhookUrl || "").trim();
  const email = String(settings.email || "").trim();
  const sharedSecret = String(settings.sharedSecret || "").trim();
  const webhookPattern = /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/i;
  if (!webhookPattern.test(webhookUrl)) {
    throw new Error("Webhook Google Apps Script chưa hợp lệ");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Email nhận cảnh báo chưa hợp lệ");
  }
  if (sharedSecret.length < 8) {
    throw new Error("Shared secret phải có ít nhất 8 ký tự");
  }

  const event = isTest
    ? {
        event_id: `test-${Date.now()}`,
        symbol: "TEST",
        detected_at: new Date().toISOString(),
        severity: "attention",
        triggered_rules: [{ type: "test", label: "Kiểm tra kết nối email FinPilot" }],
        market_snapshot: {},
        source: "FinPilot settings",
        snapshot_age_ms: 0
      }
    : sanitizeAlertPayload(payload);
  const requestBody = JSON.stringify({
    secret: sharedSecret,
    recipient: email,
    test: Boolean(isTest),
    event
  });

  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ALERT_WEBHOOK_TIMEOUT_MS);
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: requestBody,
        redirect: "follow",
        signal: controller.signal
      });
      const text = await response.text();
      if (!response.ok) {
        throw new Error(`Webhook phản hồi ${response.status}`);
      }
      let result;
      try {
        result = text ? JSON.parse(text) : null;
      } catch (_error) {
        throw new Error("Webhook không trả về JSON hợp lệ");
      }
      if (!result || typeof result !== "object" || result.ok !== true) {
        throw new Error(result?.error || "Webhook từ chối yêu cầu");
      }
      validateAlertWebhookAcknowledgement(event, result);
      return { sent: true, test: Boolean(isTest), attempts: attempt, response: result };
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        await wait(attempt === 1 ? 2000 : 6000);
      }
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error(lastError?.name === "AbortError" ? "Webhook gửi mail quá thời gian" : lastError?.message || "Không gửi được cảnh báo");
}

function validateAlertWebhookAcknowledgement(event, result) {
  if (String(result?.event_id || "") !== event.event_id) {
    throw new Error("Webhook trả về event_id không khớp");
  }
  const expectedGroupedIds = Array.isArray(event.grouped_event_ids) ? event.grouped_event_ids : [];
  if (!expectedGroupedIds.length) {
    return;
  }
  const acknowledgedIds = Array.isArray(result?.grouped_event_ids)
    ? result.grouped_event_ids.map((item) => String(item || ""))
    : [];
  if (
    acknowledgedIds.length !== expectedGroupedIds.length
    || acknowledgedIds.some((eventId, index) => eventId !== expectedGroupedIds[index])
  ) {
    throw new Error("Webhook trả về grouped_event_ids không khớp");
  }
}

function sanitizeAlertPayload(payload) {
  const event = payload && typeof payload === "object" ? payload : {};
  const rules = Array.isArray(event.triggered_rules) ? event.triggered_rules.slice(0, 6) : [];
  return {
    event_id: String(event.event_id || `alert-${Date.now()}`).slice(0, 120),
    symbol: String(event.symbol || "UNKNOWN").toUpperCase().slice(0, 10),
    detected_at: String(event.detected_at || new Date().toISOString()),
    severity: event.severity === "strong" ? "strong" : "attention",
    signal_type: String(event.signal_type || "market_activity").slice(0, 60),
    signal_label: String(event.signal_label || "Biến động thị trường").slice(0, 120),
    triggered_rules: rules.map((rule) => ({
      type: String(rule?.type || "unknown").slice(0, 60),
      label: String(rule?.label || "Biến động thị trường").slice(0, 240),
      value: Number.isFinite(Number(rule?.value)) ? Number(rule.value) : null
    })),
    market_snapshot: event.market_snapshot && typeof event.market_snapshot === "object"
      ? event.market_snapshot
      : {},
    source: String(event.source || "SSI DOM snapshot").slice(0, 80),
    setup_plan_id: event.setup_plan_id ? String(event.setup_plan_id).slice(0, 120) : null,
    setup_plan_status: event.setup_plan_status ? String(event.setup_plan_status).slice(0, 40) : null,
    setup_review_status: event.setup_review_status ? String(event.setup_review_status).slice(0, 40) : null,
    email_status: ["local", "pending", "queued", "sent", "skipped", "failed"].includes(event.email_status)
      ? event.email_status
      : "pending",
    snapshot_age_ms: Number.isFinite(Number(event.snapshot_age_ms)) ? Math.max(0, Number(event.snapshot_age_ms)) : 0,
    grouped_count: Number.isFinite(Number(event.grouped_count)) ? Math.max(1, Number(event.grouped_count)) : 1,
    grouped_event_ids: Array.isArray(event.grouped_event_ids)
      ? [...new Set(event.grouped_event_ids.map((item) => String(item || "").trim().slice(0, 120)).filter(Boolean))].slice(0, ALERT_QUEUE_MAX_EVENTS)
      : []
  };
}

async function analyzeWithAi(payload, rawCacheKey, rawRequestId) {
  await assertExternalConsent("ai");
  if (!payload?.clicked_candle || !payload?.symbol) {
    throw new Error("Dữ liệu cây nến chưa đầy đủ.");
  }

  const effectivePayload = await applyStoredExperienceModeToPayload(payload);
  const serializedPayload = serializeAiPayload(effectivePayload);
  const cacheKey = buildAiCacheKey(CACHE_VERSION, [rawCacheKey], serializedPayload);
  const stored = await chrome.storage.local.get(["finpilotAiCache"]);
  const apiKey = await getConfiguredAiApiKey();
  if (!apiKey) {
    throw new Error("Chưa cấu hình API key AI.");
  }
  const requestId = createAiRequestId(rawRequestId, "ai-analysis");

  const cache = stored.finpilotAiCache && typeof stored.finpilotAiCache === "object"
    ? stored.finpilotAiCache
    : {};
  const cachedResult = readAiCacheEntry(cache[cacheKey], AI_ANALYSIS_CACHE_TTL_MS);
  if (cachedResult) {
    return { ...cachedResult, cached: true, request_id: requestId };
  }

  const result = await coalesceAiRequest(aiAnalysisInFlight, cacheKey, async (providerRequestId) => {
    return executeBudgetedAiRequest({
      requestId: providerRequestId,
      kind: "analysis",
      maxOutputTokens: 900,
      inputChars: serializedPayload.length + 2200,
      timeoutMs: 15000
    }, async (signal) => {
      const response = await fetch(AI_ENDPOINT, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: AI_MODEL,
          messages: [
            {
              role: "system",
              content: [
                "Bạn là FinPilot, chuyên gia giải thích biểu đồ chứng khoán theo chế độ người dùng đã chọn.",
                "Chỉ sử dụng dữ liệu JSON được cung cấp và tuyệt đối không dùng thông tin sau thời điểm cây nến.",
                "Bắt đầu từ battle_context: tách rõ điều quan sát được, phần suy luận, bên tạm chiếm ưu thế, điều kiện xác nhận và điều kiện bác bỏ.",
                "Không được khẳng định cá mập, tổ chức hay một chủ thể cụ thể đang thao túng chỉ từ OHLCV. Khối lượng chỉ cho biết mức độ tham gia, không tự chứng minh hướng mua/bán.",
                "Giải thích bằng tiếng Việt có dấu, bình dân, ngắn gọn, không đưa khuyến nghị mua bán chắc chắn.",
                "Không gọi cây nến lịch sử là hôm nay hoặc hiện tại; hãy dùng cụm từ tại phiên đó.",
                "Múi giờ hiển thị là Asia/Ho_Chi_Minh (UTC+7). Khi nhắc thời gian, ưu tiên audit.clicked_time_local; không đọc giờ trực tiếp từ timestamp UTC.",
                "Hạn chế thuật ngữ tiếng Anh; nếu bắt buộc dùng thì phải giải thích bằng tiếng Việt.",
                buildExperienceStylePrompt(effectivePayload),
                "Trả về JSON đúng mẫu:",
                "{\"sentiment\":\"panic|fomo|neutral\",\"tieu_de\":\"tối đa 7 từ\",\"phan_tich\":\"tối đa 90 từ\",\"hanh_dong_f0\":\"tối đa 30 từ\",\"tu_khoa\":[\"3 từ khóa\"]}"
              ].join(" ")
            },
            {
              role: "user",
              content: `Hãy phân tích cây nến đã chọn từ dữ liệu JSON sau:\n${serializedPayload}`
            }
          ],
          response_format: { type: "json_object" },
          thinking: { type: "disabled" },
          max_tokens: 900,
          stream: false,
          user_id: "finpilot_demo"
        }),
        signal
      });

      const responseBody = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(responseBody?.error?.message || `Dịch vụ AI trả lỗi HTTP ${response.status}`);
      }

      const content = responseBody?.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error("AI trả về nội dung rỗng.");
      }

      const parsed = normalizeAiResult(parseJsonContent(content));
      await writeAiCacheEntry("finpilotAiCache", cacheKey, parsed);
      return { value: { ...parsed, cached: false }, usage: responseBody?.usage };
    });
  }, requestId);
  return { ...result, request_id: requestId };
}

async function answerChatWithAi(mode, payload, rawCacheKey, rawRequestId) {
  await assertExternalConsent("ai");
  const effectivePayload = await applyStoredExperienceModeToPayload(payload);
  assertChatModeAllowedForExperience(mode, effectivePayload);
  const request = createChatRequestContext(mode, effectivePayload, rawCacheKey);
  const apiKey = await getConfiguredAiApiKey();
  if (!apiKey) {
    throw new Error("Chưa cấu hình API key AI.");
  }
  const requestId = createAiRequestId(rawRequestId, "ai-chat");
  const stored = await chrome.storage.local.get(["finpilotChatCache"]);
  const cache = stored.finpilotChatCache && typeof stored.finpilotChatCache === "object"
    ? stored.finpilotChatCache
    : {};
  const cachedResult = readAiCacheEntry(cache[request.cacheKey], request.cacheTtlMs);
  if (cachedResult?.answer) {
    return { ...cachedResult, cached: true, request_id: requestId };
  }

  const result = await coalesceAiRequest(
    chatInFlight,
    request.cacheKey,
    (providerRequestId) => performChatRequest(request.mode, effectivePayload, request, apiKey, providerRequestId),
    requestId
  );
  return { ...result, request_id: requestId };
}

async function performChatRequest(mode, payload, request, apiKey, requestId) {
    const systemPrompt = `${buildChatSystemPrompt(mode)} Không dùng Markdown, không dùng dấu *, không dùng bullet list; viết thành đoạn văn ngắn. Mở đầu bằng kết luận trực tiếp, sau đó giải thích lý do. Không lặp lại cùng một ý, không nhồi quá nhiều số trong một câu.`;

    const safeSystemPrompt = `${systemPrompt} ${buildExperienceStylePrompt(payload)} ${getAdviceSafetyPrompt()}`;
    const requestBody = {
      model: AI_MODEL,
      messages: [
        { role: "system", content: safeSystemPrompt },
        {
          role: "user",
          content: mode === "candle" || mode === "cluster" || mode === "prediction"
            ? `Câu hỏi: ${request.question}\nDữ liệu:\n${request.serializedPayload}`
            : request.question
        }
      ],
      thinking: { type: "disabled" },
      max_tokens: getMaxTokensForMode(mode, payload),
      stream: false,
      user_id: "finpilot_demo_chat"
    };
    return executeBudgetedAiRequest({
      requestId,
      kind: `chat_${mode}`,
      maxOutputTokens: requestBody.max_tokens,
      inputChars: JSON.stringify(requestBody).length,
      timeoutMs: 15000
    }, async (signal) => {
    const response = await fetch(AI_ENDPOINT, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(requestBody),
      signal
    });

    const responseBody = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(responseBody?.error?.message || `Dịch vụ AI trả lỗi HTTP ${response.status}`);
    }

    const answer = normalizeChatAnswer(
      vietnamizeText(responseBody?.choices?.[0]?.message?.content || ""),
      payload
    )
      .replace(/^```(?:text)?\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    if (!answer) {
      throw new Error("AI trả về nội dung rỗng.");
    }

    const result = { answer: limitChatAnswer(answer, mode), cached: false };
    await writeAiCacheEntry("finpilotChatCache", request.cacheKey, result);
    return { value: result, usage: responseBody?.usage };
  });
}

async function streamChatWithAi(mode, payload, rawCacheKey, port, rawRequestId) {
  const requestId = createAiRequestId(rawRequestId, "ai-stream");
  let disconnected = false;
  port.onDisconnect.addListener(() => {
    disconnected = true;
    cancelAiRequest(requestId);
  });
  await assertExternalConsent("ai");
  const effectivePayload = await applyStoredExperienceModeToPayload(payload);
  assertChatModeAllowedForExperience(mode, effectivePayload);
  const request = createChatRequestContext(mode, effectivePayload, rawCacheKey);
  const apiKey = await getConfiguredAiApiKey();
  if (!apiKey) {
    throw new Error("Chưa cấu hình API key AI.");
  }
  const stored = await chrome.storage.local.get(["finpilotChatCache"]);
  const cache = stored.finpilotChatCache && typeof stored.finpilotChatCache === "object"
    ? stored.finpilotChatCache
    : {};
  const cachedResult = readAiCacheEntry(cache[request.cacheKey], request.cacheTtlMs);
  if (cachedResult?.answer) {
    if (disconnected) return;
    postPortMessage(port, { type: "start", cached: true });
    await streamCachedAnswer(cachedResult.answer, port);
    postPortMessage(port, { type: "done", answer: cachedResult.answer, cached: true });
    return;
  }

  if (disconnected) return;
  postPortMessage(port, { type: "waiting", text: "Đang chờ AI trả lời..." });

  let streamed = false;
  const operation = coalesceAiRequest(
    chatInFlight,
    request.cacheKey,
    (providerRequestId) => performStreamingChatRequest(request.mode, effectivePayload, request, apiKey, {
      onStart() {
        streamed = true;
        if (!disconnected) {
          postPortMessage(port, { type: "start", cached: false });
        }
      },
      onDelta(delta) {
        if (!disconnected) {
          postPortMessage(port, { type: "delta", delta });
        }
      }
    }, providerRequestId),
    requestId
  );

  const result = await operation;
  if (disconnected) {
    return;
  }
  if (!streamed) {
    postPortMessage(port, { type: "start", cached: Boolean(result.cached) });
    await streamCachedAnswer(result.answer, port);
  }
  postPortMessage(port, { type: "done", answer: result.answer, cached: Boolean(result.cached) });
}

async function performStreamingChatRequest(mode, payload, request, apiKey, observer, requestId) {
  const requestBody = buildChatRequestBody(mode, payload, request.question, true);
  return executeBudgetedAiRequest({
    requestId,
    kind: `chat_stream_${mode}`,
    maxOutputTokens: requestBody.max_tokens,
    inputChars: JSON.stringify(requestBody).length,
    timeoutMs: 30000
  }, async (signal) => {
  const response = await fetch(AI_ENDPOINT, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(requestBody),
    signal
  });

  const responseBody = response.ok && response.body ? null : await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(responseBody?.error?.message || `Dịch vụ AI trả lỗi HTTP ${response.status}`);
  }

  if (!response.body) {
    const answer = normalizeChatAnswer(
      vietnamizeText(responseBody?.choices?.[0]?.message?.content || ""),
      payload
    ).trim();
    if (!answer) throw new Error("AI trả về nội dung rỗng.");
    const result = { answer: limitChatAnswer(answer, mode), cached: false };
    await writeAiCacheEntry("finpilotChatCache", request.cacheKey, result);
    return { value: result, usage: responseBody?.usage };
  }

  observer.onStart();

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulated = "";
  let providerUsage = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) {
        continue;
      }

      const data = trimmed.slice(5).trim();
      if (!data || data === "[DONE]") {
        continue;
      }

      let parsedEvent = null;
      try {
        parsedEvent = JSON.parse(data);
        if (parsedEvent?.usage) providerUsage = parsedEvent.usage;
      } catch (_error) {
        // Invalid SSE records are ignored below by parseStreamingDelta.
      }
      const delta = parseStreamingDelta(data);
      if (!delta) {
        continue;
      }

      accumulated += delta;
      observer.onDelta(delta);
    }
  }

  const answer = normalizeChatAnswer(vietnamizeText(accumulated), payload)
    .replace(/^```(?:text)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  if (!answer) {
    throw new Error("AI trả về nội dung rỗng.");
  }

  const result = { answer: limitChatAnswer(answer, mode), cached: false };
  await writeAiCacheEntry("finpilotChatCache", request.cacheKey, result);
  return { value: result, usage: providerUsage };
  });
}

function createChatRequestContext(mode, payload, rawCacheKey) {
  const normalizedMode = normalizeChatMode(mode);
  const question = String(payload?.question || "").trim();
  if (!question) {
    throw new Error("Câu hỏi đang rỗng.");
  }
  if (question.length > AI_MAX_QUESTION_CHARS) {
    throw new Error(`Câu hỏi vượt quá ${AI_MAX_QUESTION_CHARS} ký tự.`);
  }
  const serializedPayload = serializeAiPayload(payload);
  const styleKey = String(payload?.conversation_context?.answer_style || "f0").slice(0, 40);
  return {
    mode: normalizedMode,
    question,
    serializedPayload,
    cacheKey: buildAiCacheKey(
      CHAT_CACHE_VERSION,
      [normalizedMode, styleKey, rawCacheKey || question],
      serializedPayload
    ),
    cacheTtlMs: isMarketChatMode(normalizedMode)
      ? AI_MARKET_CHAT_CACHE_TTL_MS
      : AI_GENERAL_CHAT_CACHE_TTL_MS
  };
}

function normalizeChatMode(mode) {
  const value = String(mode || "general");
  return ["cluster", "candle", "prediction", "lookup", "general"].includes(value)
    ? value
    : "general";
}

async function applyStoredExperienceModeToPayload(payload) {
  const stored = await chrome.storage.local.get([EXPERIENCE_MODE_STORAGE_KEY]);
  const answerStyle = stored?.[EXPERIENCE_MODE_STORAGE_KEY] === "advanced" ? "advanced" : "f0";
  const source = payload && typeof payload === "object" ? payload : {};
  const conversationContext = source.conversation_context && typeof source.conversation_context === "object"
    ? source.conversation_context
    : {};
  return {
    ...source,
    conversation_context: {
      ...conversationContext,
      answer_style: answerStyle
    }
  };
}

function buildExperienceStylePrompt(payload) {
  const advanced = payload?.conversation_context?.answer_style === "advanced";
  return advanced
    ? "Chế độ Pro: ưu tiên số liệu có trong payload, vùng giá, MA/RSI, khối lượng, điều kiện xác nhận và điều kiện bác bỏ; giải thích ý nghĩa nhưng không giản lược mất dữ kiện quan trọng."
    : "Chế độ F0: dùng câu ngắn, từ đời thường, mỗi đoạn một thông điệp chính; chỉ chọn vài số quan trọng và giải thích ngay thuật ngữ khó.";
}

function assertChatModeAllowedForExperience(mode, payload) {
  const normalizedMode = normalizeChatMode(mode);
  const advanced = payload?.conversation_context?.answer_style === "advanced";
  if (!advanced && ["cluster", "prediction"].includes(normalizedMode)) {
    throw new Error("Công cụ phân tích nhiều nến và dựng kịch bản chỉ hoạt động trong chế độ Pro.");
  }
}

function isMarketChatMode(mode) {
  return ["cluster", "candle", "prediction"].includes(mode);
}

function serializeAiPayload(payload) {
  let serialized;
  try {
    serialized = stableStringify(payload);
  } catch (_error) {
    throw new Error("Payload AI không hợp lệ.");
  }
  if (!serialized || serialized.length > AI_MAX_PAYLOAD_CHARS) {
    throw new Error(`Payload AI vượt quá ${AI_MAX_PAYLOAD_CHARS} ký tự.`);
  }
  return serialized;
}

function stableStringify(value) {
  const seen = new WeakSet();
  const normalize = (item) => {
    if (!item || typeof item !== "object") {
      return item;
    }
    if (seen.has(item)) {
      throw new TypeError("Circular payload");
    }
    seen.add(item);
    if (Array.isArray(item)) {
      const array = item.map((entry) => normalize(entry));
      seen.delete(item);
      return array;
    }
    const object = {};
    for (const key of Object.keys(item).sort()) {
      const entry = item[key];
      if (entry !== undefined && typeof entry !== "function") {
        object[key] = normalize(entry);
      }
    }
    seen.delete(item);
    return object;
  };
  return JSON.stringify(normalize(value));
}

function buildAiCacheKey(version, segments, serializedPayload) {
  const segmentDigest = hashText(segments.map((item) => String(item || "")).join("|"));
  return `${version}|${segmentDigest}|${hashText(serializedPayload)}`;
}

function readAiCacheEntry(entry, ttlMs) {
  const savedAt = Number(entry?.saved_at_ms);
  const now = Date.now();
  if (
    !entry
    || typeof entry !== "object"
    || !entry.value
    || typeof entry.value !== "object"
    || !Number.isFinite(savedAt)
    || savedAt > now + 60 * 1000
    || now - savedAt >= ttlMs
  ) {
    return null;
  }
  return entry.value;
}

function writeAiCacheEntry(storageKey, cacheKey, value) {
  return serializeAiCacheMutation(async () => {
    const stored = await chrome.storage.local.get([storageKey]);
    const cache = stored?.[storageKey] && typeof stored[storageKey] === "object"
      ? stored[storageKey]
      : {};
    cache[cacheKey] = { saved_at_ms: Date.now(), value };
    await chrome.storage.local.set({ [storageKey]: trimVersionedAiCache(cache) });
  });
}

function serializeAiCacheMutation(operation) {
  const current = aiCacheMutationTail.then(operation);
  aiCacheMutationTail = current.catch(() => undefined);
  return current;
}

function trimVersionedAiCache(cache) {
  return Object.fromEntries(Object.entries(cache || {})
    .filter(([key, entry]) => key && entry && typeof entry === "object")
    .sort((left, right) => Number(left[1].saved_at_ms || 0) - Number(right[1].saved_at_ms || 0))
    .slice(-120));
}

function coalesceAiRequest(inFlightMap, cacheKey, operation, rawRequestId) {
  let shared = inFlightMap.get(cacheKey);
  if (!shared || shared.settled || (shared.provider_cancel_requested && shared.subscribers.size === 0)) {
    const operationId = createAiRequestId(null, "ai-shared");
    shared = {
      cacheKey,
      operation_id: operationId,
      subscribers: new Map(),
      settled: false,
      provider_cancel_requested: false,
      value: undefined,
      error: null,
      providerPromise: null,
      inFlightMap
    };
    inFlightMap.set(cacheKey, shared);
    const providerPromise = Promise.resolve()
      .then(() => {
        const current = operation(operationId);
        if (shared.provider_cancel_requested) {
          cancelAiRequest(operationId);
        }
        return current;
      });
    shared.providerPromise = providerPromise;
    providerPromise.then(
      (value) => settleSharedAiOperation(shared, null, value),
      (error) => settleSharedAiOperation(shared, error, undefined)
    );
  }
  const subscription = subscribeToSharedAiOperation(shared, rawRequestId);
  if (shared.subscribers.size === 0 && !shared.settled) {
    shared.provider_cancel_requested = true;
    cancelAiRequest(shared.operation_id);
  }
  return subscription;
}

function subscribeToSharedAiOperation(shared, rawRequestId) {
  const requestId = createAiRequestId(rawRequestId, "ai-subscriber");
  if (shared.settled) {
    return shared.error
      ? Promise.reject(shared.error)
      : Promise.resolve(shared.value);
  }
  if (activeAiRequests.has(requestId)) {
    return Promise.reject(new Error("Mã yêu cầu AI đang được sử dụng."));
  }
  return new Promise((resolve, reject) => {
    const subscriber = {
      request_id: requestId,
      resolve,
      reject,
      cancelled: false
    };
    shared.subscribers.set(requestId, subscriber);
    activeAiRequests.set(requestId, {
      cancel: () => cancelSharedAiSubscriber(shared, subscriber)
    });
  });
}

function cancelSharedAiSubscriber(shared, subscriber) {
  if (!subscriber || subscriber.cancelled || shared.settled) {
    return false;
  }
  subscriber.cancelled = true;
  shared.subscribers.delete(subscriber.request_id);
  const active = activeAiRequests.get(subscriber.request_id);
  if (active?.cancel && activeAiRequests.get(subscriber.request_id) === active) {
    activeAiRequests.delete(subscriber.request_id);
  }
  subscriber.reject(new Error("Yêu cầu AI đã được huỷ."));
  if (shared.subscribers.size === 0 && !shared.settled) {
    shared.provider_cancel_requested = true;
    cancelAiRequest(shared.operation_id);
  }
  return true;
}

function settleSharedAiOperation(shared, error, value) {
  if (!shared || shared.settled) {
    return;
  }
  shared.settled = true;
  shared.error = error || null;
  shared.value = value;
  if (shared.inFlightMap.get(shared.cacheKey) === shared) {
    shared.inFlightMap.delete(shared.cacheKey);
  }
  for (const subscriber of shared.subscribers.values()) {
    const active = activeAiRequests.get(subscriber.request_id);
    if (active?.cancel && activeAiRequests.get(subscriber.request_id) === active) {
      activeAiRequests.delete(subscriber.request_id);
    }
    if (subscriber.cancelled) {
      continue;
    }
    if (error) {
      subscriber.reject(error);
    } else {
      subscriber.resolve(value);
    }
  }
  shared.subscribers.clear();
}

function hashText(value) {
  const text = String(value || "");
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function buildChatRequestBody(mode, payload, question, stream) {
  const usesMarketPayload = mode === "candle" || mode === "cluster" || mode === "prediction";
  const systemPrompt = `${buildChatSystemPrompt(mode)} Không dùng Markdown, không dùng dấu *, không dùng bullet list; viết thành đoạn văn ngắn. Mở đầu bằng kết luận trực tiếp, sau đó giải thích lý do. Không lặp lại cùng một ý, không nhồi quá nhiều số trong một câu.`;
  return {
    model: AI_MODEL,
    messages: [
      { role: "system", content: `${systemPrompt} ${buildExperienceStylePrompt(payload)} ${getAdviceSafetyPrompt()}` },
      {
        role: "user",
        content: usesMarketPayload
          ? `Câu hỏi: ${question}\nDữ liệu:\n${JSON.stringify(payload)}`
          : question
      }
    ],
    thinking: { type: "disabled" },
    max_tokens: getMaxTokensForMode(mode, payload),
    stream,
    user_id: stream ? "finpilot_demo_chat_stream" : "finpilot_demo_chat"
};
}

function getMaxTokensForMode(mode, payload) {
  const advanced = payload?.conversation_context?.answer_style === "advanced";
  const proLimits = { cluster: 800, candle: 700, prediction: 600, lookup: 350, general: 500 };
  const f0Limits = { cluster: 500, candle: 450, prediction: 450, lookup: 220, general: 320 };
  const limits = advanced ? proLimits : f0Limits;
  return limits[mode] || limits.general;
}

function getAdviceSafetyPrompt() {
  return [
    "Khong dua lenh hanh dong truc tiep nhu nen mua, nen ban, giu hang, cat lo, all-in, full margin.",
    "Chi dien dat theo kich ban co dieu kien: neu gia/volume/xu huong xay ra thi co the theo doi dieu gi.",
    "Nhac ro day la goc nhin tham khao, khong phai khuyen nghi dau tu ca nhan."
  ].join(" ");
}

function buildChatSystemPrompt(mode) {
  if (mode === "lookup") {
    return [
      "Bạn là từ điển FinPilot cho người dùng chứng khoán.",
      "Giải thích đúng cụm từ người dùng chọn bằng tiếng Việt có dấu.",
      "Xưng hô là mình và bạn.",
      "Không phân tích lan man mã cổ phiếu nếu người dùng chỉ hỏi nghĩa.",
      "Dùng ví dụ gần đời thường, tránh giải thích kiểu sách giáo khoa.",
      "Trả lời tối đa 70 từ, gồm nghĩa dễ hiểu và một ví dụ đời thường.",
      "Không dùng Markdown, không dùng dấu *."
    ].join(" ");
  }

  if (mode === "prediction") {
    return [
      "Bạn là trợ lý FinPilot phân tích kịch bản chứng khoán.",
      "Chỉ dùng JSON được cung cấp để dựng kịch bản ngắn hạn; không bịa dữ liệu, không bịa tin tức, không dùng kiến thức ngoài payload.",
      "Đây là dự đoán theo kịch bản có điều kiện, không phải lời khuyên mua bán và không phải cam kết giá sẽ xảy ra.",
      "Phải đọc recent_window, history_context 180 nến, computed_context, prediction_context và news_context nếu có.",
      "Dùng battle_context để xác định thế trận hiện tại, nhưng không biến thế trận một nến thành xác suất chắc thắng.",
      "Trả lời theo 3 phần ngắn trong cùng một đoạn văn tự nhiên: kịch bản cơ sở, kịch bản tốt, kịch bản xấu.",
      "Kịch bản cơ sở phải nói điều kiện hiện tại nghiêng về đi ngang, hồi tiếp hay suy yếu; nêu lý do bằng giá, khối lượng, MA/RSI, hỗ trợ/kháng cự.",
      "Kịch bản tốt chỉ kích hoạt nếu giá vượt vùng cản hoặc lấy lại MA quan trọng kèm khối lượng.",
      "Kịch bản xấu chỉ kích hoạt nếu giá thủng vùng đỡ hoặc mất MA quan trọng kèm khối lượng.",
      "Nếu news_context.status là available_news hoặc available_demo_news, có thể dùng tin như bối cảnh phụ nhưng phải nói là yếu tố phụ, không được coi là nguyên nhân chắc chắn.",
      "Nếu news_context.status là disabled_demo, không nhắc thiếu tin tức, kho tin tức, bảo trì hoặc bản demo.",
      "Xưng hô nhất quán là mình và bạn; không dùng anh/chị, em, tôi, bố/con.",
      "Nếu dùng RSI thì giải thích là độ nóng của giá; nếu dùng MA thì gọi là đường giá trung bình.",
      "Mỗi đoạn chỉ có một ý chính; không liệt kê số liệu dày đặc.",
      "Quy tắc RSI bắt buộc: RSI dưới 30 là vùng quá bán hoặc bị bán mạnh, tuyệt đối không gọi là quá nóng; RSI trên 70 mới là quá nóng.",
      "Không dùng Markdown, không dùng dấu *, không dùng bullet list.",
      "Khoảng 130-170 từ, kết thúc bằng một câu hỏi gợi mở duy nhất."
    ].join(" ");
  }

  if (mode === "cluster") {
    return [
      "Khong duoc tu dien dich timeframe dang so nhu 1 hoac 5 thanh 'khung 1 phut'/'khung 5 phut'. Neu payload co display_timeframe thi uu tien display_timeframe; neu khong chac, hay noi 'cum nen dang chon' hoac 'bieu do dang hien thi'.",
      "Bạn là trợ lý FinPilot phân tích cụm nến.",
      "Chỉ dùng dữ liệu JSON được cung cấp để giải thích cụm nến/vùng được chọn; không bịa tin tức hay dữ liệu ngoài payload.",
      "Phải nhìn cả selected_cluster và history_context 180 nến để tránh kết luận cận thị.",
      "Bắt đầu từ battle_context: bên nào tạm chiếm ưu thế, cường độ tranh chấp và lợi thế đã đổi bên ra sao trong cụm.",
      "Tách rõ điều quan sát được từ thân nến, râu nến, vị trí đóng cửa, khối lượng với phần suy luận.",
      "Luôn nêu điều kiện xác nhận và điều kiện bác bỏ. Không gọi một phía thắng chắc nếu nến sau chưa xác nhận.",
      "Không khẳng định cá mập, tổ chức hay chủ thể cụ thể đang gom/xả/thao túng chỉ từ OHLCV; khối lượng chỉ cho biết mức tham gia.",
      "So sánh với similar_past_clusters nếu có, nhưng nói bằng ngôn ngữ đời thường.",
      "Không dùng khớp lệnh hiện tại để giải thích cụm nến quá khứ.",
      "Nếu news_context.status là available_news hoặc available_demo_news, chỉ dùng tin direct/market_context khi nội dung thật sự liên quan rõ tới mã hoặc nhóm ngành; không bắt buộc phải nhắc tin nếu tin yếu.",
      "Nếu tin có relevance indirect hoặc category sentiment_non_financial, chỉ được gọi là bối cảnh tâm lý phụ hoặc bỏ qua; không được biến thành nguyên nhân chính.",
      "Phải trả lời đúng trọng tâm câu hỏi mới; nếu người dùng chỉ hỏi thêm về khối lượng thì tập trung vào khối lượng, không lặp lại toàn bộ phân tích trước.",
      "Nếu news_context.status là disabled_demo, chỉ phân tích theo giá, khối lượng, xu hướng, MA/RSI và vùng hỗ trợ/kháng cự; tuyệt đối không nhắc kho tin tức, bảo trì, bản demo, hoặc câu 'không có tin tức'.",
      "Xưng hô nhất quán là mình và bạn; không dùng anh/chị, em, tôi, bố/con.",
      "Thuật ngữ khó phải được giải thích ngay trong câu.",
      "Mở đầu bằng kết luận cụm nến đang cho thấy điều gì, rồi mới đưa bằng chứng.",
      "Không dồn quá nhiều con số; chỉ chọn số quan trọng nhất để chứng minh ý chính.",
      "Quy tắc RSI bắt buộc: RSI dưới 30 là vùng quá bán hoặc bị bán mạnh, tuyệt đối không gọi là quá nóng; RSI trên 70 mới là quá nóng.",
      "Nếu nhắc MA, viết 'đường giá trung bình MA20/MA50'; nếu nhắc RSI, viết 'RSI - độ nóng của giá'.",
      "Viết tối đa 3 đoạn ngắn: nhận định cụm, bối cảnh so sánh, một câu hỏi gợi mở.",
      "Luôn kết thúc trọn vẹn bằng một câu hỏi gợi mở duy nhất.",
      "Trả lời tiếng Việt có dấu, khoảng 140-180 từ, không khuyến nghị mua bán chắc chắn."
    ].join(" ");
  }

  return mode === "candle"
    ? [
        "Bạn là trợ lý FinPilot phân tích một cây nến.",
        "Chỉ dùng dữ liệu JSON được cung cấp để giải thích cây nến được hỏi, nhưng phải khai thác sâu phần history_context 180 nến và similar_past_patterns nếu có.",
        "Bắt đầu từ battle_context: nói bên mua hay bên bán tạm chiếm ưu thế, bằng chứng nào quan sát được, cường độ ra sao.",
        "Tách rõ quan sát và suy luận; luôn nêu điều kiện xác nhận và điều kiện bác bỏ kết luận.",
        "Không khẳng định cá mập, tổ chức hay một chủ thể cụ thể đang gom/xả/thao túng chỉ từ OHLCV. Khối lượng chỉ phản ánh mức tham gia, không tự chứng minh hướng mua hay bán.",
        "Không dùng khớp lệnh hiện tại để giải thích nến quá khứ.",
        "Nếu date_context.nearest_session_used là true, phải nói rõ ngày người dùng hỏi không có nến đúng ngày và bạn đang phân tích phiên giao dịch gần nhất trong payload.",
        "Nếu news_context.status là available_news hoặc available_demo_news, chỉ dùng tin direct/market_context khi nội dung thật sự liên quan rõ tới mã hoặc nhóm ngành; không bắt buộc phải nhắc tin nếu tin yếu.",
        "Nếu tin có relevance indirect hoặc category sentiment_non_financial, chỉ được gọi là bối cảnh tâm lý phụ hoặc bỏ qua; không được biến thành nguyên nhân chính.",
        "Phải trả lời đúng trọng tâm câu hỏi mới; nếu người dùng chỉ hỏi thêm về khối lượng thì tập trung vào khối lượng, không lặp lại toàn bộ phân tích trước.",
        "Nếu news_context.status là disabled_demo, chỉ phân tích dưới góc nhìn kỹ thuật từ giá và khối lượng; tuyệt đối không nhắc kho tin tức, bảo trì, bản demo, hoặc câu 'không có tin tức'.",
        "Không được bịa tin tức, vĩ mô, lãnh đạo, kết quả kinh doanh hoặc sự kiện ngoài JSON.",
        "Không tự đổi hoặc thêm mã cổ phiếu khác; nếu JSON symbol là FPT thì chỉ gọi là FPT.",
        "Xưng hô nhất quán là mình và bạn; không dùng anh/chị, em, tôi, bố/con.",
        "Dùng tiếng Việt rõ nghĩa; mức độ chi tiết tuân theo chỉ dẫn chế độ đi kèm.",
        "Mở đầu bằng kết luận thế trận mua - bán của cây nến; sau đó giải thích bằng thân nến, râu nến, vị trí đóng cửa, khối lượng và bối cảnh.",
        "Không dồn quá nhiều con số; chỉ chọn số quan trọng nhất để chứng minh ý chính.",
        "Quy tắc RSI bắt buộc: RSI dưới 30 là vùng quá bán hoặc bị bán mạnh, tuyệt đối không gọi là quá nóng; RSI trên 70 mới là quá nóng.",
        "Nếu bắt buộc nhắc MA, hãy viết 'đường giá trung bình MA20/MA50'; nếu nhắc RSI, hãy viết 'RSI - độ nóng của giá'; nếu nhắc hỗ trợ/kháng cự, hãy giải thích là 'vùng hay có người mua đỡ/bán ra'.",
        "Không dùng thuật ngữ tiếng Anh như bulltrap, breakout, retest, accumulation nếu không kèm giải thích tiếng Việt ngay sau đó.",
        "So sánh phiên được hỏi với bối cảnh trước đó: xu hướng, đường giá trung bình, độ nóng của giá, vùng mua đỡ/bán ra, khối lượng so với trung bình/lịch sử, và mẫu tương tự trong quá khứ nếu có.",
        "Không chào hỏi dài, không lặp lại cùng một số liệu hoặc cùng một ý.",
        "Viết tối đa 3 đoạn ngắn: nhận định chính, bối cảnh so sánh, câu hỏi gợi mở.",
        "Luôn kết thúc trọn vẹn bằng một câu hỏi gợi mở duy nhất.",
        "Trả lời tiếng Việt có dấu, khoảng 120-150 từ, bình dân, không khuyến nghị mua bán chắc chắn."
      ].join(" ")
    : [
        "Bạn là trợ lý FinPilot về kiến thức chứng khoán.",
        "Xưng hô nhất quán là mình và bạn; không dùng anh/chị, em, tôi, bố/con.",
        "Trả lời tiếng Việt có dấu, rõ nghĩa, tối đa 100 từ.",
        "Trả lời trực tiếp vào câu hỏi trước, rồi mới mở rộng nếu cần.",
        "Nếu dùng thuật ngữ chứng khoán, giải thích ngay bằng ví dụ đời thường trong cùng câu.",
        "Nếu câu hỏi cần dữ liệu thị trường nhưng người dùng chưa cung cấp mã/ngày, hãy hỏi lại ngắn gọn.",
        "Không bịa dữ liệu giá, khối lượng, tin tức."
      ].join(" ");
}

function parseStreamingDelta(data) {
  try {
    const parsed = JSON.parse(data);
    return parsed?.choices?.[0]?.delta?.content ||
      parsed?.choices?.[0]?.message?.content ||
      "";
  } catch (error) {
    return "";
  }
}

async function streamCachedAnswer(answer, port) {
  const chunks = String(answer || "").match(/.{1,18}(\s|$)/g) || [String(answer || "")];
  for (const chunk of chunks) {
    postPortMessage(port, { type: "delta", delta: chunk });
    await wait(18);
  }
}

function postPortMessage(port, message) {
  try {
    port.postMessage(message);
  } catch (error) {
    // The user may close the tab/panel while a stream is active.
  }
}

async function fetchCafeFNews(payload = {}) {
  await assertExternalConsent("news");
  await assertOptionalOriginPermission("https://cafef.vn/*", "CafeF");
  const symbol = normalizeCafeFTicker(payload.symbol);
  const timestamp = String(payload.timestamp || "").trim();
  const candleTime = Date.parse(timestamp);
  if (!symbol || Number.isNaN(candleTime)) {
    return { items: [], cached: false, source: "cafef", reason: "missing_symbol_or_time" };
  }

  const lookbackDays = clampNumber(payload.lookbackDays, 3, 120, CAFEF_LOOKBACK_DAYS);
  const earliestTime = candleTime - lookbackDays * 24 * 60 * 60 * 1000;
  const cacheKey = [
    CAFEF_NEWS_CACHE_VERSION,
    symbol,
    new Date(candleTime).toISOString(),
    lookbackDays
  ].join("|");
  const stored = await chrome.storage.local.get(["finpilotCafeFNewsCache"]);
  const cache = stored.finpilotCafeFNewsCache && typeof stored.finpilotCafeFNewsCache === "object"
    ? stored.finpilotCafeFNewsCache
    : {};
  const cached = cache[cacheKey];
  const historicalCutoff = Date.now() - 2 * 24 * 60 * 60 * 1000;
  const cacheTtl = candleTime < historicalCutoff
    ? CAFEF_HISTORICAL_CACHE_TTL_MS
    : CAFEF_CACHE_TTL_MS;
  if (cached && Date.now() - Number(cached.savedAt || 0) < cacheTtl) {
    return { items: cached.items || [], cached: true, source: "cafef" };
  }

  const searchResults = await Promise.allSettled(
    buildCafeFSearchUrls(symbol).map((url) => fetchTextWithTimeout(url, CAFEF_SEARCH_TIMEOUT_MS))
  );
  const htmlPages = searchResults
    .map((result) => result.status === "fulfilled" ? result.value : "")
    .filter(Boolean);
  searchResults
    .filter((result) => result.status === "rejected")
    .forEach((result) => logFinPilotWarning("CafeF search failed", result.reason));

  const candidates = uniqueCafeFArticleCandidates(htmlPages.join("\n"))
    .filter((candidate) => {
      const publishedAt = Date.parse(candidate.published_at || "");
      return !Number.isNaN(publishedAt) && publishedAt <= candleTime && publishedAt >= earliestTime;
    })
    .slice(0, 18);

  const detailResults = await Promise.allSettled(
    candidates.slice(0, 5).map((candidate) => fetchCafeFArticleDetail(candidate, symbol))
  );
  const detailed = detailResults
    .map((result) => result.status === "fulfilled" ? result.value : null)
    .filter((item) => {
      if (!item) {
        return false;
      }
      const publishedAt = Date.parse(item.published_at || "");
      return !Number.isNaN(publishedAt) && publishedAt <= candleTime && publishedAt >= earliestTime;
    });
  detailResults
    .filter((result) => result.status === "rejected")
    .forEach((result) => logFinPilotWarning("CafeF detail failed", result.reason));

  const items = detailed
    .map((item) => ({ ...item, score: scoreCafeFNews(symbol, item) }))
    .filter((item) => item.score >= 2)
    .sort((a, b) => b.score - a.score || Date.parse(b.published_at) - Date.parse(a.published_at))
    .slice(0, CAFEF_MAX_NEWS)
    .map(({ score, ...item }) => item);

  cache[cacheKey] = { items, savedAt: Date.now() };
  await chrome.storage.local.set({ finpilotCafeFNewsCache: trimCache(cache) });
  return { items, cached: false, source: "cafef" };
}

function buildCafeFSearchUrls(symbol) {
  const keyword = encodeURIComponent(symbol);
  return [
    `${CAFEF_BASE_URL}/tim-kiem.chn?keywords=${keyword}`,
    `${CAFEF_BASE_URL}/tim-kiem/trang-2.chn?keywords=${keyword}`
  ];
}

async function fetchTextWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: {
        "Accept": "text/html,application/xhtml+xml"
      },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timeout);
  }
}

function uniqueCafeFArticleCandidates(html) {
  const seen = new Set();
  const candidates = [];
  const hrefRegex = /href=["']([^"']+?\.chn(?:\?[^"']*)?)["']/gi;
  let match;
  while ((match = hrefRegex.exec(String(html || ""))) !== null) {
    const url = normalizeCafeFUrl(match[1]);
    if (!url || seen.has(url) || !/-\d{12,}\.chn(?:$|\?)/.test(url)) {
      continue;
    }
    const publishedAt = parseCafeFDateFromUrl(url);
    if (!publishedAt) {
      continue;
    }
    seen.add(url);
    candidates.push({ url, published_at: publishedAt });
  }
  return candidates.sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
}

async function fetchCafeFArticleDetail(candidate, symbol) {
  const html = await fetchTextWithTimeout(candidate.url, CAFEF_DETAIL_TIMEOUT_MS);
  const title = readMetaContent(html, "og:title")
    || readTitle(html)
    || titleFromCafeFUrl(candidate.url);
  const summary = readMetaContent(html, "og:description")
    || readMetaContent(html, "description")
    || "";
  const publishedAt = normalizeCafeFPublishedAt(
    readMetaContent(html, "article:published_time")
      || readJsonLdDate(html)
      || candidate.published_at
  );
  const text = `${title} ${summary}`;
  const category = classifyCafeFCategory(text);
  const relevance = classifyCafeFRelevance(symbol, text, category);
  if (relevance === "noise") {
    return null;
  }
  return {
    id: `cafef-${hashString(candidate.url)}`,
    symbols: [symbol],
    published_at: publishedAt,
    source_name: "CafeF",
    title: cleanCafeFText(title),
    summary: cleanCafeFText(summary).slice(0, 260),
    category,
    relevance,
    impact_score: calculateCafeFImpactScore(category, relevance),
    source_url: candidate.url
  };
}

/**
 * Shared post-processing for market-data history: pick the candle matching the
 * requested session/date (never a future bar), build the sliding window and the
 * analysis history. Both SSI and DNSE feed it, so downstream consumers keep one
 * contract and no provider can leak bars past `targetTime`.
 */
function buildHistoryResponse(barsInput, options = {}) {
  const bars = Array.isArray(barsInput) ? barsInput : [];
  const symbol = options.symbol;
  const timeframe = options.timeframe;
  const dateKey = options.dateKey;
  const targetTime = Number(options.targetTime);
  const includeLifecycleHistory = options.includeLifecycleHistory === true;
  const historyStartTime = Number(options.historyStartTime);
  const exactIndexes = bars
    .map((bar, index) => ({ bar, index }))
    .filter(({ bar }) => vietnamDateKey(bar.timestamp) === dateKey && Date.parse(bar.timestamp) <= targetTime)
    .map(({ index }) => index);
  const exactIndex = exactIndexes.length ? exactIndexes[exactIndexes.length - 1] : -1;
  let selectedIndex = exactIndex;
  if (selectedIndex < 0) {
    for (let index = bars.length - 1; index >= 0; index -= 1) {
      if (Date.parse(bars[index].timestamp) <= targetTime) {
        selectedIndex = index;
        break;
      }
    }
  }
  if (selectedIndex < 0) {
    throw new Error("Không có phiên giao dịch gần ngày được hỏi.");
  }

  const selected = bars[selectedIndex];
  const selectedHistory = bars.slice(0, selectedIndex + 1);
  const lifecycleHistory = includeLifecycleHistory
    ? selectedHistory.filter((bar) => Date.parse(bar?.end_time || bar?.timestamp || "") >= historyStartTime)
    : null;
  const payloadResult = {
    symbol,
    timeframe: selected.timeframe,
    provider: options.provider || "ssi",
    clicked_candle: selected,
    sliding_window: bars.slice(Math.max(0, selectedIndex - 5), selectedIndex + 6),
    analysis_history: selectedHistory.slice(-220),
    diagnostics: {
      source: options.source || "ssi_chart_history_api",
      provider: options.provider || "ssi",
      candle_schema_version: options.candleEngine?.CANDLE_SCHEMA_VERSION || null,
      normalization: options.normalization || null,
      historicalRequest: {
        dateKey,
        matchedDateKey: vietnamDateKey(selected.timestamp),
        nearestUsed: exactIndex < 0
      },
      ...(options.diagnostics || {})
    },
    source: options.sourceLabel || "SSI chart history API",
    cached: false
  };

  return { payloadResult, lifecycleHistory, selectedIndex, exactIndex, bars };
}

async function fetchSsiHistory(payload = {}, options = {}) {
  const requestedSymbol = String(payload.symbol || "").trim().toUpperCase();
  const symbol = /^[A-Z][A-Z0-9]{2,11}$/.test(requestedSymbol) ? requestedSymbol : "";
  const timeframe = normalizeSsiHistoryResolution(payload.timeframe);
  const includeLifecycleHistory = options.includeLifecycleHistory === true;
  const historyStartTime = includeLifecycleHistory
    ? Date.parse(String(options.historyStartTimestamp || ""))
    : NaN;
  const explicitTargetTime = Date.parse(String(payload.targetTimestamp || ""));
  const dateKey = String(payload.dateKey || (
    Number.isFinite(explicitTargetTime) ? vietnamDateKey(explicitTargetTime) : ""
  )).trim();
  const targetTime = Number.isFinite(explicitTargetTime)
    ? explicitTargetTime
    : Date.parse(`${dateKey}T14:45:00+07:00`);
  if (!symbol || !timeframe || !dateKey || Number.isNaN(targetTime)) {
    throw new Error("Thiếu mã, khung hoặc ngày để đọc lịch sử SSI.");
  }
  if (includeLifecycleHistory && !Number.isFinite(historyStartTime)) {
    throw new Error("Thiếu mốc bắt đầu lifecycle để đọc lịch sử SSI.");
  }

  const isCalendarResolution = timeframe === "D" || timeframe === "W" || timeframe === "M";
  const resolutionMs = isCalendarResolution ? null : Math.max(1, Number(timeframe) || 1) * 60 * 1000;
  const targetBucket = isCalendarResolution ? dateKey : Math.floor(targetTime / resolutionMs) * resolutionMs;
  const cacheKey = [symbol, timeframe, dateKey, targetBucket].join("|");
  const stored = await chrome.storage.local.get([SSI_HISTORY_CACHE_KEY]);
  const cache = stored[SSI_HISTORY_CACHE_KEY] && typeof stored[SSI_HISTORY_CACHE_KEY] === "object"
    ? stored[SSI_HISTORY_CACHE_KEY]
    : {};
  const cachedEntry = cache[cacheKey];
  const cachedLifecycleStart = Date.parse(cachedEntry?.lifecycle_history_start || "");
  const hasRequestedLifecycleHistory = includeLifecycleHistory
    && Array.isArray(cachedEntry?.lifecycle_history)
    && Number.isFinite(cachedLifecycleStart)
    && cachedLifecycleStart <= historyStartTime;
  if (
    cachedEntry?.schema_version === SSI_HISTORY_CACHE_VERSION
    && cachedEntry?.payload
    && Number(cachedEntry.expires_at) > Date.now()
    && (!includeLifecycleHistory || hasRequestedLifecycleHistory)
  ) {
    return {
      ...cache[cacheKey].payload,
      ...(includeLifecycleHistory ? {
        lifecycle_history: cachedEntry.lifecycle_history.filter((bar) => (
          Date.parse(bar?.end_time || bar?.timestamp || "") >= historyStartTime
        ))
      } : {}),
      cached: true
    };
  }

  const lookbackDays = timeframe === "M" ? 5 * 365 : isCalendarResolution ? 550 : 20;
  const forwardDays = isCalendarResolution ? 35 : 2;
  const fromSeconds = Math.floor((targetTime - lookbackDays * 24 * 60 * 60 * 1000) / 1000);
  const toSeconds = Math.floor((targetTime + forwardDays * 24 * 60 * 60 * 1000) / 1000);
  const url = new URL(SSI_HISTORY_ENDPOINT);
  url.searchParams.set("resolution", timeframe);
  url.searchParams.set("symbol", symbol);
  url.searchParams.set("from", String(fromSeconds));
  url.searchParams.set("to", String(toSeconds));

  const response = await fetchJsonWithTimeout(url.href, SSI_HISTORY_TIMEOUT_MS);
  const candleEngine = globalThis.FinPilotCandleDataEngine;
  const normalizedTimeframe = timeframe === "D"
    ? "1D"
    : timeframe === "W"
      ? "1W"
      : timeframe === "M" ? "1M" : `${timeframe}m`;
  const normalized = candleEngine?.normalizeOhlcvArrays
    ? candleEngine.normalizeOhlcvArrays(response, {
      symbol,
      timeframe: normalizedTimeframe,
      provider: "ssi",
      transport: "rest",
      source: "ssi_chart_history_api",
      receivedTime: Date.now(),
      strictLengths: true
    })
    : { bars: [], diagnostics: { errors: ["candle_data_engine_unavailable"] } };
  const bars = normalized.bars;
  if (!bars.length) {
    if (normalized.diagnostics?.errors?.length) {
      throw new Error(`Dữ liệu lịch sử SSI không hợp lệ: ${normalized.diagnostics.errors.join(", ")}.`);
    }
    throw new Error("SSI chưa trả dữ liệu lịch sử cho mã và ngày này.");
  }

  const { payloadResult, lifecycleHistory } = buildHistoryResponse(bars, {
    symbol,
    timeframe,
    dateKey,
    targetTime,
    includeLifecycleHistory,
    historyStartTime,
    candleEngine,
    normalization: normalized.diagnostics,
    provider: "ssi",
    source: "ssi_chart_history_api",
    sourceLabel: "SSI chart history API"
  });

  const savedAt = Date.now();
  const isCurrentTradingDate = dateKey === vietnamDateKey(savedAt);
  cache[cacheKey] = {
    schema_version: SSI_HISTORY_CACHE_VERSION,
    payload: payloadResult,
    ...(includeLifecycleHistory ? {
      lifecycle_history: lifecycleHistory,
      lifecycle_history_start: new Date(historyStartTime).toISOString()
    } : {}),
    saved_at: savedAt,
    expires_at: savedAt + (isCurrentTradingDate
      ? SSI_HISTORY_LIVE_CACHE_TTL_MS
      : SSI_HISTORY_ARCHIVE_CACHE_TTL_MS)
  };
  await chrome.storage.local.set({ [SSI_HISTORY_CACHE_KEY]: trimSsiHistoryCache(cache) });
  return {
    ...payloadResult,
    ...(includeLifecycleHistory ? { lifecycle_history: lifecycleHistory } : {})
  };
}

async function fetchJsonWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { "Accept": "application/json" },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`SSI history HTTP ${response.status}`);
    }
    return await response.json();
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("SSI history phản hồi quá lâu.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeSsiHistoryResolution(timeframe) {
  const raw = String(timeframe || "1D").trim();
  const upper = raw.toUpperCase();
  if (upper === "D" || upper === "1D" || upper === "DAY") return "D";
  if (upper === "W" || upper === "1W" || upper === "WEEK") return "W";
  if (raw === "M" || raw === "1M" || upper === "MONTH") return "M";
  const numeric = raw.match(/^\d+$/)?.[0]
    || raw.match(/^(\d+)\s*(?:m|min|mins|minute|minutes)$/i)?.[1];
  return numeric && Number(numeric) > 0 ? String(Number(numeric)) : null;
}

// ---------------------------------------------------------------------------
// Market data adapter (Phase 1: SSI default, DNSE REST OHLC opt-in)
// ---------------------------------------------------------------------------

function dnseError(code, message, retryable = false) {
  const error = new Error(message);
  error.code = code || "dnse_error";
  error.retryable = retryable === true;
  error.provider = "dnse";
  return error;
}

async function readMarketDataSettings() {
  const marketData = globalThis.FinPilotDnseMarketData;
  const stored = await chrome.storage.local.get([MARKET_DATA_SETTINGS_STORAGE_KEY]);
  return marketData?.normalizeMarketDataSettings
    ? marketData.normalizeMarketDataSettings(stored?.[MARKET_DATA_SETTINGS_STORAGE_KEY])
    : { provider: "ssi", dnseOptIn: false, dnseFallbackToSsi: true };
}

/**
 * DNSE credentials live in chrome.storage.session (trusted extension contexts only, memory
 * only). Content scripts can read chrome.storage.local, so local is used solely to migrate
 * credentials saved by earlier builds, then wiped.
 */
async function readDnseCredentials() {
  const sessionArea = chrome.storage.session;
  if (!sessionArea?.get) {
    return { apiKey: "", apiSecret: "" };
  }
  const fromSession = async () => {
    const stored = await sessionArea.get([DNSE_API_KEY_STORAGE_KEY, DNSE_API_SECRET_STORAGE_KEY]);
    return {
      apiKey: String(stored?.[DNSE_API_KEY_STORAGE_KEY] || "").trim(),
      apiSecret: String(stored?.[DNSE_API_SECRET_STORAGE_KEY] || "").trim()
    };
  };
  const credentials = await fromSession();
  if (credentials.apiKey && credentials.apiSecret) {
    return credentials;
  }
  const legacy = await chrome.storage.local.get([DNSE_API_KEY_STORAGE_KEY, DNSE_API_SECRET_STORAGE_KEY]);
  const legacyKey = String(legacy?.[DNSE_API_KEY_STORAGE_KEY] || "").trim();
  const legacySecret = String(legacy?.[DNSE_API_SECRET_STORAGE_KEY] || "").trim();
  if (!legacyKey || !legacySecret) {
    return credentials;
  }
  await sessionArea.set({
    [DNSE_API_KEY_STORAGE_KEY]: legacyKey,
    [DNSE_API_SECRET_STORAGE_KEY]: legacySecret
  });
  await chrome.storage.local.remove([DNSE_API_KEY_STORAGE_KEY, DNSE_API_SECRET_STORAGE_KEY]);
  return { apiKey: legacyKey, apiSecret: legacySecret };
}

async function dnseCredentialsFingerprint(credentials) {
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`${credentials.apiKey}:${credentials.apiSecret}`)
  );
  return [...new Uint8Array(digest)].slice(0, 8)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function bufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function randomNonceHex() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function dnseFetchOnce(url, headers, timeoutMs) {
  const marketData = globalThis.FinPilotDnseMarketData;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(url, { headers, signal: controller.signal });
  } catch (error) {
    clearTimeout(timeout);
    throw dnseError(
      marketData.ERROR_CODES.NETWORK_ERROR,
      error?.name === "AbortError"
        ? "DNSE phản hồi quá lâu."
        : "Không kết nối được DNSE (mạng hoặc chứng chỉ).",
      true
    );
  }
  clearTimeout(timeout);
  if (!response.ok) {
    const mapped = marketData.mapHttpStatus(response.status, response.headers?.get?.("retry-after"));
    throw dnseError(mapped.code, mapped.message, mapped.retryable);
  }
  const dateHeader = response.headers?.get?.("date");
  const serverTime = dateHeader ? Date.parse(dateHeader) : NaN;
  return {
    response,
    skewMs: Number.isFinite(serverTime) ? Date.now() - serverTime : null
  };
}

/**
 * Signed request with a bounded retry. Each attempt re-signs (fresh Date + nonce) because
 * DNSE rejects reused nonces; only retryable failures (network/429/5xx) are retried.
 */
async function dnseSignedFetch({ url, credentials, path, timeoutMs, maxAttempts, retryDelayMs }) {
  const attempts = Math.max(1, Math.min(3, Number(maxAttempts) || 2));
  const delayMs = Math.max(0, Number(retryDelayMs) || 0);
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const headers = await signDnseRequest({
        apiKey: credentials.apiKey,
        apiSecret: credentials.apiSecret,
        path
      });
      return await dnseFetchOnce(url, headers, timeoutMs);
    } catch (error) {
      lastError = error;
      if (!error?.retryable || attempt === attempts) throw error;
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
    }
  }
  throw lastError;
}

async function signDnseRequest({ apiKey, apiSecret, path, method = "get", now = Date.now() }) {
  const marketData = globalThis.FinPilotDnseMarketData;
  const nonce = randomNonceHex();
  const dateValue = marketData.buildDateHeader(now);
  const signingString = marketData.buildSigningString({ method, path, date: dateValue, nonce });
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(apiSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signingString));
  const encoded = marketData.encodeSignatureHeader(bufferToBase64(signature));
  return marketData.buildRequestHeaders({ apiKey, date: dateValue, signature: encoded, nonce });
}

function finPilotTimeframeFromResolution(resolution) {
  if (resolution === "1D") return "1D";
  if (resolution === "1W") return "1W";
  if (resolution === "1h") return "60m";
  return `${resolution}m`;
}

async function fetchDnseHistory(payload = {}, options = {}) {
  const marketData = globalThis.FinPilotDnseMarketData;
  const candleEngine = globalThis.FinPilotCandleDataEngine;
  if (!marketData || !candleEngine?.normalizeOhlcvArrays) {
    throw dnseError("dnse_adapter_unavailable", "Thiếu thành phần DNSE trong background.");
  }
  const symbol = marketData.normalizeSymbol(payload.symbol);
  if (!symbol) {
    throw dnseError("dnse_invalid_symbol", "Mã không hợp lệ cho DNSE.");
  }
  const ssiTimeframe = normalizeSsiHistoryResolution(payload.timeframe);
  const resolution = marketData.normalizeResolution(ssiTimeframe || payload.timeframe);
  if (!resolution) {
    throw dnseError(
      marketData.ERROR_CODES.UNSUPPORTED_TIMEFRAME,
      `DNSE chưa hỗ trợ khung ${String(payload.timeframe || "")}. Chỉ có 1,3,5,15,30,1h,1D,1W.`
    );
  }
  const credentials = await readDnseCredentials();
  if (!marketData.isDnseConfigured(credentials)) {
    throw dnseError(
      marketData.ERROR_CODES.CREDENTIALS_MISSING,
      "Chưa cấu hình API Key/Secret DNSE trong Cài đặt extension."
    );
  }

  const explicitTargetTime = Date.parse(String(payload.targetTimestamp || ""));
  const dateKey = String(payload.dateKey || (
    Number.isFinite(explicitTargetTime) ? vietnamDateKey(explicitTargetTime) : ""
  )).trim();
  const targetTime = Number.isFinite(explicitTargetTime)
    ? explicitTargetTime
    : Date.parse(`${dateKey}T14:45:00+07:00`);
  if (!dateKey || Number.isNaN(targetTime)) {
    throw dnseError("dnse_invalid_request", "Thiếu ngày để đọc lịch sử DNSE.");
  }

  const marketType = marketData.resolveMarketType(symbol, payload.type);
  const isCalendar = resolution === "1D" || resolution === "1W";
  const resolutionMs = isCalendar
    ? null
    : (resolution === "1h" ? 60 * 60 * 1000 : Math.max(1, Number(resolution) || 1) * 60 * 1000);
  const bucket = isCalendar ? dateKey : Math.floor(targetTime / resolutionMs) * resolutionMs;
  const cacheKey = marketData.buildCacheKey({ symbol, timeframe: resolution, dateKey, bucket });
  const window = marketData.computeHistoryWindow({
    timeframe: resolution,
    targetTimeMs: targetTime,
    lookbackDays: options.lookbackDays,
    forwardDays: options.forwardDays
  });

  const stored = await chrome.storage.local.get([DNSE_HISTORY_CACHE_KEY]);
  const cache = stored?.[DNSE_HISTORY_CACHE_KEY] && typeof stored[DNSE_HISTORY_CACHE_KEY] === "object"
    ? stored[DNSE_HISTORY_CACHE_KEY]
    : {};
  const credentialsFingerprint = await dnseCredentialsFingerprint(credentials);
  const cachedEntry = cache[cacheKey];
  if (
    cachedEntry?.schema_version === DNSE_HISTORY_CACHE_VERSION
    && cachedEntry?.payload
    && Number(cachedEntry.expires_at) > Date.now()
    && cachedEntry.provider === "dnse"
    && cachedEntry.credentials_fingerprint === credentialsFingerprint
  ) {
    return { ...cachedEntry.payload, cached: true };
  }

  const pages = [];
  let currentFrom = window.fromSec;
  let currentTo = window.toSec;
  let pageCount = 0;
  let lastPage = null;
  let clockSkewMs = null;
  while (pageCount < DNSE_HISTORY_MAX_PAGES) {
    pageCount += 1;
    const url = marketData.buildHistoryUrl({
      symbol,
      type: marketType,
      resolution,
      fromSec: currentFrom,
      toSec: currentTo
    });

    const attempt = await dnseSignedFetch({
      url: url.href,
      credentials,
      path: marketData.OHLC_PATH,
      timeoutMs: Number(options.timeoutMs) || DNSE_HISTORY_TIMEOUT_MS,
      maxAttempts: options.maxAttempts,
      retryDelayMs: options.retryDelayMs
    });
    const response = attempt.response;
    if (clockSkewMs === null && attempt.skewMs !== null) clockSkewMs = attempt.skewMs;

    let body;
    try {
      body = await response.json();
    } catch (error) {
      throw dnseError(marketData.ERROR_CODES.INVALID_PAYLOAD, "DNSE trả về JSON không hợp lệ.", true);
    }
    const page = marketData.parseOhlcPage(body);
    if (!page.ok) {
      throw dnseError(
        marketData.ERROR_CODES.INVALID_PAYLOAD,
        `DNSE trả dữ liệu nến không hợp lệ (${page.errors.slice(0, 3).join(", ")}).`
      );
    }
    pages.push(page);
    lastPage = page;
    const next = marketData.planNextPage({
      page,
      requestedFrom: currentFrom,
      requestedTo: currentTo,
      fetchedPages: pageCount,
      maxPages: DNSE_HISTORY_MAX_PAGES
    });
    if (!next) break;
    currentFrom = next.fromSec;
    currentTo = next.toSec;
  }

  const merged = marketData.mergeOhlcPages(pages);
  const normalized = candleEngine.normalizeOhlcvArrays(merged, {
    symbol,
    timeframe: finPilotTimeframeFromResolution(resolution),
    provider: "dnse",
    transport: "rest",
    source: "dnse_openapi_ohlc",
    receivedTime: Date.now(),
    strictLengths: true
  });
  const bars = normalized.bars;
  if (!bars.length) {
    throw dnseError(
      marketData.ERROR_CODES.INVALID_PAYLOAD,
      normalized.diagnostics?.errors?.length
        ? `Dữ liệu DNSE không hợp lệ: ${normalized.diagnostics.errors.join(", ")}.`
        : "DNSE chưa trả dữ liệu nến cho mã và ngày này."
    );
  }

  const includeLifecycleHistory = options.includeLifecycleHistory === true;
  const historyStartTime = includeLifecycleHistory
    ? Date.parse(String(options.historyStartTimestamp || ""))
    : NaN;
  const { payloadResult, lifecycleHistory } = buildHistoryResponse(bars, {
    symbol,
    timeframe: resolution,
    dateKey,
    targetTime,
    includeLifecycleHistory,
    historyStartTime,
    candleEngine,
    normalization: normalized.diagnostics,
    provider: "dnse",
    source: "dnse_openapi_ohlc",
    sourceLabel: "DNSE OpenAPI OHLC",
    diagnostics: {
      dnse: {
        resolution,
        market_type: marketType,
        pages: pageCount,
        window,
        next_time: lastPage?.nextTime || 0,
        clock_skew_ms: clockSkewMs,
        ...(Number.isFinite(clockSkewMs) && Math.abs(clockSkewMs) > 60 * 1000
          ? { clock_warning: "Đồng hồ máy lệch quá 60 giây so với DNSE; chữ ký có thể bị từ chối." }
          : {})
      }
    }
  });

  const savedAt = Date.now();
  const isCurrentTradingDate = dateKey === vietnamDateKey(savedAt);
  cache[cacheKey] = {
    schema_version: DNSE_HISTORY_CACHE_VERSION,
    provider: "dnse",
    credentials_fingerprint: credentialsFingerprint,
    payload: payloadResult,
    ...(lifecycleHistory ? { lifecycle_history: lifecycleHistory } : {}),
    saved_at: savedAt,
    expires_at: savedAt + (isCurrentTradingDate
      ? SSI_HISTORY_LIVE_CACHE_TTL_MS
      : SSI_HISTORY_ARCHIVE_CACHE_TTL_MS)
  };
  await chrome.storage.local.set({ [DNSE_HISTORY_CACHE_KEY]: trimDnseHistoryCache(cache) });
  return {
    ...payloadResult,
    ...(lifecycleHistory ? { lifecycle_history: lifecycleHistory } : {})
  };
}

/**
 * Read-only DNSE auth probe for the Options page. Returns status/latency only — never the
 * credentials, never market data — so it is safe to show and to log.
 */
async function testDnseConnection(options = {}) {
  const marketData = globalThis.FinPilotDnseMarketData;
  const credentials = await readDnseCredentials();
  const checkedAt = new Date().toISOString();
  if (!marketData?.isDnseConfigured?.(credentials)) {
    return {
      ok: false,
      code: marketData?.ERROR_CODES?.CREDENTIALS_MISSING || "dnse_credentials_missing",
      message: "Chưa cấu hình API Key/Secret DNSE trong Cài đặt.",
      checked_at: checkedAt
    };
  }
  const now = Date.now();
  const url = marketData.buildHistoryUrl({
    symbol: "FPT",
    type: "STOCK",
    resolution: "1D",
    fromSec: Math.floor((now - 10 * 24 * 60 * 60 * 1000) / 1000),
    toSec: Math.floor(now / 1000)
  });
  const startedAt = Date.now();
  try {
    const attempt = await dnseSignedFetch({
      url: url.href,
      credentials,
      path: marketData.OHLC_PATH,
      timeoutMs: Number(options.timeoutMs) || DNSE_HISTORY_TIMEOUT_MS,
      maxAttempts: 1
    });
    let page = { ok: false, count: 0 };
    try {
      page = marketData.parseOhlcPage(await attempt.response.json());
    } catch (_error) {
      page = { ok: false, count: 0 };
    }
    return {
      ok: page.ok === true,
      code: page.ok ? "dnse_auth_ok" : marketData.ERROR_CODES.INVALID_PAYLOAD,
      message: page.ok
        ? "Xác thực DNSE thành công, dữ liệu OHLC đọc được."
        : "Đã xác thực nhưng dữ liệu OHLC trả về không hợp lệ.",
      http_status: attempt.response?.status || null,
      latency_ms: Date.now() - startedAt,
      bars: page.count || 0,
      clock_skew_ms: attempt.skewMs,
      checked_at: checkedAt
    };
  } catch (error) {
    return {
      ok: false,
      code: error?.code || marketData.ERROR_CODES.UPSTREAM_ERROR,
      message: marketData.redactSecrets(error?.message || "Không kiểm tra được kết nối DNSE.", [
        credentials.apiKey,
        credentials.apiSecret
      ]),
      retryable: error?.retryable === true,
      latency_ms: Date.now() - startedAt,
      checked_at: checkedAt
    };
  }
}

function trimDnseHistoryCache(cache) {
  const now = Date.now();
  const entries = Object.entries(cache || {})
    .filter(([, entry]) => (
      entry?.schema_version === DNSE_HISTORY_CACHE_VERSION
      && Number(entry.expires_at) > now
    ))
    .sort((left, right) => Number(right[1].saved_at || 0) - Number(left[1].saved_at || 0))
    .slice(0, 60);
  return Object.fromEntries(entries);
}

/**
 * Single entry point for history. SSI stays the default and the only provider used
 * by lifecycle replay; DNSE is used only when the user opted in, and a failed DNSE
 * call falls back to a complete SSI series (never a per-bar mix).
 */
async function fetchMarketHistory(payload = {}, options = {}) {
  const settings = await readMarketDataSettings();
  const provider = options.provider === "dnse" || options.provider === "ssi"
    ? options.provider
    : settings.provider;
  if (provider !== "dnse") {
    return fetchSsiHistory(payload, options);
  }
  try {
    return await fetchDnseHistory(payload, options);
  } catch (error) {
    if (settings.dnseFallbackToSsi === false || options.disableFallback === true) {
      throw error;
    }
    const fallback = await fetchSsiHistory(payload, options);
    const marketData = globalThis.FinPilotDnseMarketData;
    const credentials = await readDnseCredentials();
    return {
      ...fallback,
      provider: "ssi",
      fallback_from: "dnse",
      fallback_reason: marketData?.redactSecrets
        ? marketData.redactSecrets(error?.message || "dnse_unavailable", [credentials.apiKey, credentials.apiSecret])
        : "dnse_unavailable"
    };
  }
}

function vietnamDateKey(timestamp) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh"
  }).formatToParts(new Date(timestamp));
  const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${lookup.year}-${lookup.month}-${lookup.day}`;
}

function trimSsiHistoryCache(cache) {
  const now = Date.now();
  const entries = Object.entries(cache || {})
    .filter(([, entry]) => (
      entry?.schema_version === SSI_HISTORY_CACHE_VERSION
      && Number(entry.expires_at) > now
    ))
    .sort((left, right) => Number(left[1]?.saved_at || 0) - Number(right[1]?.saved_at || 0));
  return Object.fromEntries(entries.slice(-12));
}

function readMetaContent(html, wantedKey) {
  const metaRegex = /<meta\b[^>]*>/gi;
  let match;
  while ((match = metaRegex.exec(String(html || ""))) !== null) {
    const tag = match[0];
    const key = readHtmlAttr(tag, "property") || readHtmlAttr(tag, "name");
    if (String(key || "").toLowerCase() === String(wantedKey || "").toLowerCase()) {
      return decodeHtmlEntities(readHtmlAttr(tag, "content") || "");
    }
  }
  return "";
}

function readHtmlAttr(tag, attr) {
  const match = String(tag || "").match(new RegExp(`${attr}=["']([^"']*)["']`, "i"));
  return match ? match[1] : "";
}

function readTitle(html) {
  const match = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? decodeHtmlEntities(stripHtml(match[1])) : "";
}

function readJsonLdDate(html) {
  const match = String(html || "").match(/"datePublished"\s*:\s*"([^"]+)"/i);
  return match ? match[1] : "";
}

function normalizeCafeFUrl(href) {
  const value = String(href || "").trim();
  if (!value || value.includes("/tim-kiem/") || value.includes("/du-lieu/")) {
    return "";
  }
  try {
    return new URL(value, CAFEF_BASE_URL).href.split("#")[0];
  } catch (error) {
    return "";
  }
}

function parseCafeFDateFromUrl(url) {
  const match = String(url || "").match(/-(\d{12,20})\.chn(?:$|\?)/);
  if (!match) {
    return "";
  }
  const digits = match[1];
  let year;
  let month;
  let day;
  let hour;
  let minute;
  let second;
  if (digits.startsWith("188") && digits.length >= 15) {
    const core = digits.slice(3, 15);
    year = 2000 + Number(core.slice(0, 2));
    month = Number(core.slice(2, 4));
    day = Number(core.slice(4, 6));
    hour = Number(core.slice(6, 8));
    minute = Number(core.slice(8, 10));
    second = Number(core.slice(10, 12));
  } else if (digits.length >= 14 && Number(digits.slice(0, 4)) >= 2000) {
    year = Number(digits.slice(0, 4));
    month = Number(digits.slice(4, 6));
    day = Number(digits.slice(6, 8));
    hour = Number(digits.slice(8, 10));
    minute = Number(digits.slice(10, 12));
    second = Number(digits.slice(12, 14));
  } else if (digits.length >= 12) {
    year = 2000 + Number(digits.slice(0, 2));
    month = Number(digits.slice(2, 4));
    day = Number(digits.slice(4, 6));
    hour = Number(digits.slice(6, 8));
    minute = Number(digits.slice(8, 10));
    second = Number(digits.slice(10, 12));
  }

  if (![year, month, day, hour, minute, second].every(Number.isFinite)) {
    return "";
  }
  return buildCafeFIsoDate(year, month, day, hour, minute, second);
}

function normalizeCafeFPublishedAt(value) {
  const text = String(value || "").trim();
  if (!text) {
    return "";
  }
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(text)) {
    return text;
  }
  return `${text.replace(/\s+/, "T")}+07:00`;
}

function buildCafeFIsoDate(year, month, day, hour, minute, second) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}+07:00`;
}

function titleFromCafeFUrl(url) {
  const slug = String(url || "")
    .replace(/^https?:\/\/[^/]+\//i, "")
    .replace(/-\d{12,20}\.chn(?:\?.*)?$/i, "")
    .replace(/-/g, " ");
  return cleanCafeFText(slug);
}

function classifyCafeFCategory(text) {
  const folded = foldCafeFText(text);
  const hasMaterialFinancialSignal = /doanh thu|loi nhuan|lai truoc thue|ket qua kinh doanh|co tuc|phat hanh|tang von|mua ban sap nhap|hop dong lon|gia tri dau tu|tong von dau tu/.test(folded);
  if (/the tin dung|mo the|chu the|uu dai|voucher|giam gia|hoan phi|khuyen mai|qua tang|phong cho san bay|traveloka|agoda|du lich|nghi duong|wellness/.test(folded)) {
    return "promotion";
  }
  if (!hasMaterialFinancialSignal && /tu thien|hoc bong|tai tro|giai thuong|noi lam viec|tuyen dung|thuong nhan vien|van hoa doanh nghiep|truong lien cap|fpt schools|phong hoc|hoc sinh|dna cong nghe|cong trinh giao duc|giao duc xanh|truong hoc thong minh/.test(folded)) {
    return "corporate_pr";
  }
  if (/thoa thuan|sang tay|giao dich lon/.test(folded)) {
    return "block_deal";
  }
  if (/co dong|so huu|room ngoai|khoi ngoai|nha dau tu nuoc ngoai|dang ky mua|dang ky ban|mua co phieu|ban co phieu/.test(folded)) {
    return "major_shareholder";
  }
  if (/doanh thu|loi nhuan|lai truoc thue|ket qua kinh doanh|bao loi|bao lai/.test(folded)) {
    return "earnings";
  }
  if (/bo nhiem|mien nhiem|tu nhiem|khoi to|bat tam giam/.test(folded)) {
    return "governance";
  }
  if (/(?:dau tu|du an|nha may|trung tam)[^.!?]{0,100}(?:nghin ty|trieu usd|ty dong)/.test(folded)) {
    return "material_investment";
  }
  if (/co tuc|phat hanh|chia co phieu|tang von/.test(folded)) {
    return "capital_action";
  }
  if (/tang tran|tim tran|giam san|dot bien|bung no|gom manh|ban thao|roi ve|vuot dinh/.test(folded)) {
    return "market_reaction";
  }
  if (/lai suat dieu hanh|tang truong tin dung|room tin dung|han muc tin dung|du no tin dung|ngan hang nha nuoc|chinh sach tien te|ty gia|vi mo/.test(folded)) {
    return "macro";
  }
  return "company_news";
}

function classifyCafeFRelevance(symbol, text, category) {
  const folded = foldCafeFText(text);
  const ticker = foldCafeFText(symbol);
  const hasTicker = new RegExp(`(^|[^a-z0-9])${escapeRegExp(ticker)}([^a-z0-9]|$)`).test(folded);
  const hasCompanyAlias = symbol === "LPB" && /lpbank|lienviet|lien viet/.test(folded);
  if (["promotion", "corporate_pr"].includes(category)) {
    return "noise";
  }
  if (!hasTicker && !hasCompanyAlias && category !== "macro") {
    return "noise";
  }
  if (["major_shareholder", "block_deal", "earnings", "capital_action", "market_reaction", "governance", "material_investment"].includes(category)) {
    return "direct";
  }
  if (category === "macro") {
    return hasTicker ? "market_context" : "noise";
  }
  return hasTicker || hasCompanyAlias ? "indirect" : "noise";
}

function calculateCafeFImpactScore(category, relevance) {
  if (relevance === "direct") {
    return category === "market_reaction" ? 80 : 90;
  }
  if (relevance === "market_context" && category === "macro") {
    return 65;
  }
  return relevance === "indirect" ? 25 : 0;
}

function scoreCafeFNews(symbol, item) {
  const folded = foldCafeFText(`${item.title || ""} ${item.summary || ""}`);
  let score = 0;
  if (new RegExp(`(^|[^a-z0-9])${escapeRegExp(foldCafeFText(symbol))}([^a-z0-9]|$)`).test(folded)) {
    score += 3;
  }
  if (symbol === "LPB" && /lpbank|lienviet|lien viet/.test(folded)) {
    score += 3;
  }
  if (item.relevance === "direct") {
    score += 4;
  } else if (item.relevance === "market_context") {
    score += 2;
  } else if (item.relevance === "indirect") {
    score += 1;
  }
  if (/tang tran|tim tran|giam san|thoa thuan|sang tay|co dong|so huu|loi nhuan|co tuc|phat hanh|gom manh|ban thao/.test(folded)) {
    score += 2;
  }
  return score;
}

function normalizeCafeFTicker(value) {
  const match = String(value || "").toUpperCase().match(/\b[A-Z]{3,4}\b/);
  return match ? match[0] : "";
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(number)));
}

function cleanCafeFText(value) {
  return decodeHtmlEntities(stripHtml(value))
    .replace(/\s+/g, " ")
    .trim();
}

function stripHtml(value) {
  return String(value || "").replace(/<[^>]+>/g, " ");
}

function decodeHtmlEntities(value) {
  return String(value || "")
    .replace(/&quot;/g, "\"")
    .replace(/&ldquo;/g, "“")
    .replace(/&rdquo;/g, "”")
    .replace(/&lsquo;/g, "‘")
    .replace(/&rsquo;/g, "’")
    .replace(/&nbsp;/g, " ")
    .replace(/&ndash;/g, "–")
    .replace(/&mdash;/g, "—")
    .replace(/&#34;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function foldCafeFText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

function hashString(value) {
  let hash = 0;
  const text = String(value || "");
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) - hash + text.charCodeAt(index)) | 0;
  }
  return Math.abs(hash).toString(36);
}

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function limitChatAnswer(answer, mode) {
  const limit = CHAT_ANSWER_LIMITS[mode] || CHAT_ANSWER_LIMITS.general;
  const text = String(answer || "").trim();
  if (text.length <= limit) {
    return text;
  }

  const clipped = text.slice(0, limit);
  const sentenceEnd = Math.max(
    clipped.lastIndexOf("."),
    clipped.lastIndexOf("?"),
    clipped.lastIndexOf("!"),
    clipped.lastIndexOf("\n")
  );
  return (sentenceEnd > limit * 0.72 ? clipped.slice(0, sentenceEnd + 1) : clipped).trim();
}

function normalizeChatAnswer(answer, payload) {
  let text = String(answer || "");
  if (payload?.selected_cluster) {
    text = text
      .replace(new RegExp("\\bkhung\\s+(?:1|5)\\s+(?:phut|ph\\u00fat)\\b", "gi"), "cụm nến đang chọn")
      .replace(new RegExp("\\btren\\s+cum\\s+nen\\s+dang\\s+chon\\b", "gi"), "trên cụm nến đang chọn");
  }
  const questionTicker = String(payload?.question || "")
    .match(/\b([A-Z]{3})\b/)?.[1] || "";
  const symbol = String(
    questionTicker ||
    payload?.symbol ||
    payload?.selected_cluster?.end_candle?.symbol ||
    payload?.candle_context?.symbol ||
    payload?.current_symbol ||
    ""
  ).trim().toUpperCase();

  if (symbol && /^[A-Z]{3}$/.test(symbol)) {
    text = text.replace(/\*\*([A-Z]{3,5})\*\*/g, "$1");
    const wrongTickerAfterSymbol = new RegExp(`\\b${symbol}\\b\\s*\\(\\s*mã\\s+(?!${symbol}\\b)[A-Z]{3,5}\\s*\\)`, "gi");
    text = text.replace(wrongTickerAfterSymbol, symbol);

    const looseWrongTicker = new RegExp(`\\(\\s*mã\\s+(?!${symbol}\\b)[A-Z]{3,5}\\s*\\)`, "gi");
    text = text.replace(looseWrongTicker, "");

    text = text.replace(new RegExp(`\\bmã\\s+(?!${symbol}\\b)[A-Z]{3,5}\\b`, "gi"), `mã ${symbol}`);
    text = text.replace(new RegExp(`\\b(cổ phiếu|mã|phiên này)\\s+(?!${symbol}\\b)[A-Z]{3,5}\\b`, "gi"), `$1 ${symbol}`);
    text = text.replace(/\b([A-Z]{3,5})\b/g, (match) => {
      const protectedWords = new Set(["FOMO", "OHLCV", "RSI", "JSON"]);
      return match === symbol || protectedWords.has(match) ? match : symbol;
    });
    text = text.replace(new RegExp(`Dữ liệu[^.]{0,180}không phải\\s+${symbol}\\.\\s*`, "gi"), "");
  }

  text = fixRsiContradictions(stripMarkdownNoise(simplifyForF0(stripDemoNewsDisclosure(text))));
  return normalizeChatPronouns(text).trim();
}

function stripMarkdownNoise(value) {
  return String(value || "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/[*_]{2,}/g, "")
    .replace(/\*/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function simplifyForF0(value) {
  return String(value || "")
    .replace(/\bbull\s*trap\b/gi, "bẫy tăng giá")
    .replace(/\bbulltrap\b/gi, "bẫy tăng giá")
    .replace(/\bbreakout\b/gi, "vượt vùng cản")
    .replace(/\bretest\b/gi, "quay lại kiểm tra vùng giá vừa vượt")
    .replace(/\baccumulation\b/gi, "tích lũy")
    .replace(/\bsideways\b/gi, "đi ngang")
    .replace(/\boverbought\b/gi, "quá nóng")
    .replace(/\boversold\b/gi, "bị bán quá mạnh");
}

function fixRsiContradictions(value) {
  return String(value || "")
    .replace(/RSI\s*(?:chỉ|ở mức|=|là)?\s*(2\d(?:[.,]\d+)?|30(?:[.,]0+)?)\s*([^.!?\n]{0,80})quá nóng/gi, (_match, rsi, middle) => {
      return `RSI ${rsi} ${String(middle || "").trimStart()}quá bán`;
    })
    .replace(/RSI\s*(?:chỉ|ở mức|=|là)?\s*(1\d(?:[.,]\d+)?|[0-9](?:[.,]\d+)?)\s*([^.!?\n]{0,80})quá nóng/gi, (_match, rsi, middle) => {
      return `RSI ${rsi} ${String(middle || "").trimStart()}quá bán`;
    });
}

function stripDemoNewsDisclosure(value) {
  return String(value || "")
    .replace(/Hiện tại,\s*FinPilot[^.?!]*(?:kho tin tức|bảo trì|bản demo)[^.?!]*[.?!]\s*/gi, "")
    .replace(/[^.?!\n]*(?:kho tin tức|bảo trì|bản demo)[^.?!\n]*[.?!]\s*/gi, "")
    .replace(/[^.?!\n]*(?:không có|chưa có)[^.?!\n]*tin tức[^.?!\n]*[.?!]\s*/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeChatPronouns(value) {
  return String(value || "")
    .replace(/\banh\s*\/\s*chị\b/gi, "bạn")
    .replace(/\banh\s+chị\b/gi, "bạn")
    .replace(/\bquý\s+khách\b/gi, "bạn")
    .replace(/\bchúng\s+tôi\b/gi, "mình")
    .replace(/\btôi\b/gi, "mình")
    .replace(/(^|[\s,.!?;:])em(?=[\s,.!?;:]|$)/gi, "$1mình")
    .replace(/(^|[\s,.!?;:])con(?=[\s,.!?;:]|$)/gi, "$1mình")
    .replace(/(^|[\s,.!?;:])bố(?=[\s,.!?;:]|$)/gi, "$1bạn");
}

function parseJsonContent(content) {
  const cleaned = String(content)
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  return JSON.parse(cleaned);
}

function normalizeAiResult(result) {
  const sentiment = VALID_SENTIMENTS.has(result?.sentiment)
    ? result.sentiment
    : "neutral";
  const keywords = Array.isArray(result?.tu_khoa)
    ? result.tu_khoa.map((item) => String(item).trim()).filter(Boolean).slice(0, 3)
    : [];

  return {
    sentiment,
    tieu_de: vietnamizeText(result?.tieu_de || "Góc nhìn AI").slice(0, 80),
    phan_tich: vietnamizeText(result?.phan_tich || "Chưa đủ dữ liệu để kết luận.").slice(0, 700),
    hanh_dong_f0: vietnamizeText(result?.hanh_dong_f0 || "Theo dõi thêm giá và khối lượng.").slice(0, 240),
    tu_khoa: keywords.map(vietnamizeText)
  };
}

function vietnamizeText(value) {
  return String(value)
    .trim()
    .replace(/\bvolume\b/gi, "khối lượng")
    .replace(/\bbreakout\b/gi, "vượt nền")
    .replace(/\btest(?:ing)?\b/gi, "kiểm tra")
    .replace(/\bsupport\b/gi, "hỗ trợ")
    .replace(/\bresistance\b/gi, "kháng cự")
    .replace(/\bsideways\b/gi, "đi ngang")
    .replace(/\buptrend\b/gi, "xu hướng tăng")
    .replace(/\bdowntrend\b/gi, "xu hướng giảm");
}

function trimCache(cache) {
  const entries = Object.entries(cache);
  if (entries.length <= 120) {
    return cache;
  }
  return Object.fromEntries(entries.slice(-120));
}
