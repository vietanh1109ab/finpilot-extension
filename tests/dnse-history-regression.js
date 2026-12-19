"use strict";

/**
 * Phase 1 DNSE REST OHLC adapter — integration regression.
 *
 * Loads the real background.js in a vm sandbox with stubbed chrome/fetch, and proves:
 * signing, normalization, pagination, cache, typed errors, fallback to SSI, and that
 * SSI stays the default/provider of record whenever DNSE is off, unconfigured or broken.
 * No network and no credentials are used; fixtures follow the official DNSE schema
 * (t/o/h/l/c/v + nextTime arrays).
 */

const assert = require("assert");
const crypto = require("node:crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const alertPolicy = require("../alert-policy.js");
const candleDataEngine = require("../candle-data-engine.js");
const dnseMarketData = require("../dnse-market-data.js");
const privacyEngine = require("../privacy-engine.js");
const setupPlanEngine = require("../setup-plan-engine.js");
const setupQualityEngine = require("../setup-quality-engine.js");
const setupReviewEngine = require("../setup-review-engine.js");

const source = fs.readFileSync(path.resolve(__dirname, "..", "background.js"), "utf8");
const optionsSource = fs.readFileSync(path.resolve(__dirname, "..", "options.js"), "utf8");
const storageBackupEngine = require("../storage-backup-engine.js");
const noopListener = { addListener() {} };
const clone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const API_KEY = "test-key-123456";
const API_SECRET = "test-secret-123456";

const store = {};
const sessionStore = {};
const calls = [];
let capturedMessageListener = null;
let dnseResponder = null;
let ssiResponder = null;

function dnsePayload(bars, nextTime = 0) {
  return {
    t: bars.map((bar) => bar.t),
    o: bars.map((bar) => bar.o),
    h: bars.map((bar) => bar.h),
    l: bars.map((bar) => bar.l),
    c: bars.map((bar) => bar.c),
    v: bars.map((bar) => bar.v),
    nextTime
  };
}

function ssiPayload(bars) {
  return { data: dnsePayload(bars) };
}

const sandbox = {
  console,
  AbortController,
  URL,
  URLSearchParams,
  TextDecoder,
  TextEncoder,
  Intl,
  setTimeout,
  clearTimeout,
  btoa,
  atob,
  crypto: crypto.webcrypto,
  Promise,
  Map,
  Set,
  Date,
  Math,
  JSON,
  Number,
  String,
  Boolean,
  Object,
  Array,
  Error,
  FinPilotAlertPolicy: alertPolicy,
  FinPilotCandleDataEngine: candleDataEngine,
  FinPilotDnseMarketData: dnseMarketData,
  FinPilotPrivacyEngine: privacyEngine,
  FinPilotSetupPlanEngine: setupPlanEngine,
  FinPilotSetupReviewEngine: setupReviewEngine,
  FinPilotSetupQualityEngine: setupQualityEngine,
  fetch: async (url, options = {}) => {
    const href = String(url);
    calls.push({ href, headers: clone(options.headers || {}) });
    if (href.includes("openapi.dnse.com.vn")) {
      const reply = dnseResponder ? dnseResponder({ href, headers: options.headers || {} }) : { status: 200, body: dnsePayload([]) };
      if (reply.reject) throw reply.reject;
      return {
        ok: reply.status >= 200 && reply.status < 300,
        status: reply.status,
        headers: {
          get: (name) => {
            const key = String(name).toLowerCase();
            if (key === "retry-after") return reply.retryAfter || null;
            if (key === "date") return reply.dateHeader || null;
            return null;
          }
        },
        json: async () => reply.body
      };
    }
    const reply = ssiResponder ? ssiResponder({ href }) : { status: 200, body: ssiPayload([]) };
    if (reply.reject) throw reply.reject;
    return {
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      headers: { get: () => null },
      json: async () => reply.body
    };
  },
  chrome: {
    runtime: {
      onMessage: { addListener: (fn) => { capturedMessageListener = fn; } },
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
        set: async (values) => Object.assign(store, clone(values)),
        remove: async (keys) => {
          const names = Array.isArray(keys) ? keys : [keys];
          for (const key of names) delete store[key];
        }
      },
      session: {
        get: async (keys) => {
          const names = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(names.map((key) => [key, clone(sessionStore[key])]));
        },
        set: async (values) => Object.assign(sessionStore, clone(values)),
        remove: async (keys) => {
          const names = Array.isArray(keys) ? keys : [keys];
          for (const key of names) delete sessionStore[key];
        },
        setAccessLevel: async () => undefined
      }
    }
  }
};

vm.createContext(sandbox);
vm.runInContext(source, sandbox, { filename: "background.js" });

// 2026-07-29 14:00 Asia/Ho_Chi_Minh — fixed "today" for the fixtures.
const TARGET = Date.parse("2026-07-29T07:00:00.000Z");
const DATE_KEY = "2026-07-29";
const DAILY_BARS = [
  { t: Date.parse("2026-07-27T02:00:00Z") / 1000, o: 100, h: 103, l: 99, c: 102, v: 1000 },
  { t: Date.parse("2026-07-28T02:00:00Z") / 1000, o: 102, h: 105, l: 101, c: 104, v: 1200 },
  { t: Date.parse("2026-07-29T02:00:00Z") / 1000, o: 104, h: 106, l: 103, c: 105, v: 1500 }
];

function resetWorld() {
  for (const key of Object.keys(store)) delete store[key];
  for (const key of Object.keys(sessionStore)) delete sessionStore[key];
  calls.length = 0;
  dnseResponder = null;
  ssiResponder = null;
}

function useSsi(bars = DAILY_BARS) {
  ssiResponder = () => ({ status: 200, body: ssiPayload(bars) });
}

function useDnse(bars = DAILY_BARS, nextTime = 0) {
  dnseResponder = () => ({ status: 200, body: dnsePayload(bars, nextTime) });
}

function setSettings(settings) {
  store.finpilotMarketDataSettings = settings;
}

function setCredentials(apiKey = API_KEY, apiSecret = API_SECRET) {
  sessionStore.finpilotDnseApiKey = apiKey;
  sessionStore.finpilotDnseApiSecret = apiSecret;
}

function request(overrides = {}) {
  return {
    symbol: "FPT",
    timeframe: "1D",
    dateKey: DATE_KEY,
    targetTimestamp: new Date(TARGET).toISOString(),
    ...overrides
  };
}

const dnseCalls = () => calls.filter((call) => call.href.includes("openapi.dnse.com.vn"));
const ssiCalls = () => calls.filter((call) => call.href.includes("iboard-api.ssi.com.vn"));

function decodeSignature(headerValue) {
  return headerValue
    .replace(/%2B/g, "+")
    .replace(/%2F/g, "/")
    .replace(/%3D/g, "=");
}

async function testSsiRemainsDefault() {
  resetWorld();
  useSsi();
  const result = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(result.provider, "ssi");
  assert.strictEqual(result.source, "SSI chart history API");
  assert.strictEqual(ssiCalls().length, 1);
  assert.strictEqual(dnseCalls().length, 0, "DNSE must not be called when it is not enabled");
  assert.strictEqual(result.clicked_candle.close, 105);
  assert.ok(result.analysis_history.every((bar) => bar.provenance?.provider === "ssi"));
}

async function testOptInAloneDoesNotSwitchProvider() {
  resetWorld();
  useSsi();
  setSettings({ dnseOptIn: true, provider: "ssi" });
  setCredentials();
  const result = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(result.provider, "ssi");
  assert.strictEqual(dnseCalls().length, 0);
}

async function testDnseWithoutCredentialsFallsBackToSsi() {
  resetWorld();
  useSsi();
  setSettings({ provider: "dnse", dnseOptIn: true });
  const result = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(result.provider, "ssi");
  assert.strictEqual(result.fallback_from, "dnse");
  assert.ok(result.fallback_reason.includes("Chưa cấu hình"));
  assert.strictEqual(dnseCalls().length, 0, "no DNSE request without credentials");
  assert.strictEqual(ssiCalls().length, 1);
}

async function testDnseWithoutCredentialsThrowsWhenFallbackDisabled() {
  resetWorld();
  useSsi();
  setSettings({ provider: "dnse", dnseOptIn: true, dnseFallbackToSsi: false });
  await assert.rejects(
    () => sandbox.fetchMarketHistory(request()),
    (error) => error.code === "dnse_credentials_missing"
  );
  assert.strictEqual(calls.length, 0);
}

async function testDnseSuccessNormalizesAndSigns() {
  resetWorld();
  useSsi();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  useDnse();
  const result = await sandbox.fetchMarketHistory(request());

  assert.strictEqual(result.provider, "dnse");
  assert.strictEqual(result.source, "DNSE OpenAPI OHLC");
  assert.strictEqual(result.diagnostics.source, "dnse_openapi_ohlc");
  assert.strictEqual(result.diagnostics.dnse.resolution, "1D");
  assert.strictEqual(result.diagnostics.dnse.market_type, "STOCK");
  assert.strictEqual(result.analysis_history.length, 3);
  assert.ok(result.analysis_history.every((bar) => bar.provenance.provider === "dnse"));
  assert.ok(result.analysis_history.every((bar) => bar.provenance.source === "dnse_openapi_ohlc"));
  assert.strictEqual(result.clicked_candle.close, 105);
  assert.strictEqual(ssiCalls().length, 0, "SSI must not be called on a healthy DNSE response");

  const [call] = dnseCalls();
  assert.strictEqual(call.headers["x-api-key"], API_KEY);
  assert.match(call.headers.Date, /^\w{3}, \d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2} \+0000$/);
  const nonce = call.headers["X-Signature"].match(/,nonce="([0-9a-f]{32})"/)?.[1];
  assert.ok(nonce, "signature header must carry a 32-hex nonce");
  const signature = decodeSignature(call.headers["X-Signature"].match(/signature="([^"]+)"/)[1]);
  const signingString = `(request-target): get /price/ohlc\ndate: ${call.headers.Date}\nnonce: ${nonce}`;
  const expected = crypto.createHmac("sha256", API_SECRET).update(signingString, "utf8").digest("base64");
  assert.strictEqual(signature, expected, "HMAC must match the documented signing string");

  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes(API_SECRET), "secret must never appear in the result");
  assert.ok(!serialized.includes(API_KEY), "api key must never appear in the result");
}

async function testDnsePaginationMergesPages() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  let page = 0;
  dnseResponder = () => {
    page += 1;
    if (page === 1) return { status: 200, body: dnsePayload(DAILY_BARS.slice(0, 2), DAILY_BARS[2].t) };
    return { status: 200, body: dnsePayload(DAILY_BARS.slice(2), 0) };
  };
  const result = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(result.provider, "dnse");
  assert.strictEqual(dnseCalls().length, 2, "nextTime must trigger a second page");
  assert.strictEqual(result.diagnostics.dnse.pages, 2);
  assert.strictEqual(result.analysis_history.length, 3);
  const times = result.analysis_history.map((bar) => Date.parse(bar.timestamp));
  assert.deepStrictEqual(times, [...new Set(times)].sort((left, right) => left - right), "no duplicate or unordered bars");
}

async function testDnseCacheSkipsSecondRequest() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  useDnse();
  const first = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(first.cached, false);
  const callsAfterFirst = dnseCalls().length;
  const second = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(second.cached, true);
  assert.strictEqual(dnseCalls().length, callsAfterFirst, "cache hit must not hit the network");
  assert.strictEqual(store.finpilotDnseHistoryCache && Object.keys(store.finpilotDnseHistoryCache).length, 1);
}

async function testDnseErrorsMapAndFallBack() {
  const scenarios = [
    { status: 401, code: "dnse_auth_failed", retryable: false, message: /401/ },
    { status: 403, code: "dnse_quota_exceeded", retryable: false, message: /403/ },
    { status: 429, retryAfter: "30", code: "dnse_rate_limited", retryable: true, message: /429/ },
    { status: 500, code: "dnse_upstream_error", retryable: true, message: /500/ }
  ];
  for (const scenario of scenarios) {
    resetWorld();
    setSettings({ provider: "dnse", dnseOptIn: true });
    setCredentials();
    useSsi();
    dnseResponder = () => ({ status: scenario.status, retryAfter: scenario.retryAfter, body: { message: "ignored" } });

    await assert.rejects(
      () => sandbox.fetchMarketHistory(request(), { disableFallback: true }),
      (error) => {
        assert.strictEqual(error.code, scenario.code, `code for ${scenario.status}`);
        assert.strictEqual(error.retryable, scenario.retryable, `retryable for ${scenario.status}`);
        assert.match(error.message, scenario.message);
        assert.ok(!error.message.includes(API_SECRET), "error message must not leak the secret");
        return true;
      }
    );

    setSettings({ provider: "dnse", dnseOptIn: true, dnseFallbackToSsi: true });
    const fallback = await sandbox.fetchMarketHistory(request());
    assert.strictEqual(fallback.provider, "ssi", `fallback provider for ${scenario.status}`);
    assert.strictEqual(fallback.fallback_from, "dnse");
    assert.ok(!fallback.fallback_reason.includes(API_SECRET), "fallback reason must be redacted");
    assert.ok(fallback.analysis_history.every((bar) => bar.provenance.provider === "ssi"), "fallback series must be pure SSI");
  }
}

async function testDnseNetworkFailureFallsBack() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  useSsi();
  dnseResponder = () => ({ reject: Object.assign(new Error("boom"), { name: "AbortError" }) });
  const result = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(result.provider, "ssi");
  assert.strictEqual(result.fallback_from, "dnse");
  assert.ok(result.analysis_history.length === 3);
}

async function testUnsupportedTimeframeFallsBack() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  useSsi();
  const result = await sandbox.fetchMarketHistory(request({ timeframe: "M" }));
  assert.strictEqual(result.provider, "ssi");
  assert.strictEqual(result.fallback_from, "dnse");
  assert.strictEqual(dnseCalls().length, 0, "unsupported timeframe must not call DNSE");
}

async function testInvalidPayloadFallsBack() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  useSsi();
  dnseResponder = () => ({ status: 200, body: { t: [1], o: [1], h: [1], l: [1], c: [1] } });
  const result = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(result.provider, "ssi");
  assert.strictEqual(result.fallback_from, "dnse");
}

async function testIndexSymbolUsesIndexType() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  const indexBars = DAILY_BARS.map((bar) => ({ ...bar, o: 1200, h: 1210, l: 1190, c: 1205 }));
  dnseResponder = () => ({ status: 200, body: dnsePayload(indexBars) });
  const result = await sandbox.fetchDnseHistory(request({ symbol: "VNINDEX" }));
  assert.strictEqual(result.provider, "dnse");
  const [call] = dnseCalls();
  assert.ok(call.href.includes("type=INDEX"), "VNINDEX must be requested as INDEX");
  assert.strictEqual(result.diagnostics.dnse.market_type, "INDEX");
}

async function testLifecycleStaysOnSsiProvider() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  useDnse();
  useSsi();
  // fetchClosedSetupSnapshots() is the lifecycle/replay path and must stay provider-pinned.
  assert.ok(
    source.includes("requestCache.set(key, fetchSsiHistory({"),
    "lifecycle snapshots must call fetchSsiHistory directly"
  );
  assert.ok(
    !source.includes("fetchClosedSetupSnapshots") || !/fetchClosedSetupSnapshots[\s\S]{0,400}fetchMarketHistory/.test(source),
    "lifecycle path must not route through the switchable provider"
  );
}

function testNoFutureSlicing() {
  // buildHistoryResponse() is shared; verify it never returns a bar after targetTime.
  const futureBar = {
    ...DAILY_BARS[2],
    timestamp: new Date(TARGET + 60 * 60 * 1000).toISOString()
  };
  const bars = [
    { ...DAILY_BARS[0], timestamp: new Date(DAILY_BARS[0].t * 1000).toISOString(), timeframe: "1D", provider: "dnse" },
    { ...DAILY_BARS[1], timestamp: new Date(DAILY_BARS[1].t * 1000).toISOString(), timeframe: "1D", provider: "dnse" },
    { ...futureBar, timeframe: "1D", provider: "dnse" }
  ].map((bar) => ({
    ...bar,
    symbol: "FPT",
    timeframe: "1D",
    is_final: true,
    provenance: { provider: "dnse", transport: "rest", source: "dnse_openapi_ohlc", event_at: bar.timestamp, received_at: null }
  }));
  const { payloadResult } = sandbox.buildHistoryResponse(bars, {
    symbol: "FPT",
    timeframe: "1D",
    dateKey: DATE_KEY,
    targetTime: TARGET,
    includeLifecycleHistory: false,
    historyStartTime: NaN,
    candleEngine: candleDataEngine,
    provider: "dnse",
    source: "dnse_openapi_ohlc",
    sourceLabel: "DNSE OpenAPI OHLC"
  });
  assert.ok(
    payloadResult.analysis_history.every((bar) => Date.parse(bar.timestamp) <= TARGET),
    "analysis history must never include a bar after targetTime"
  );
}

async function testCredentialsStayInSessionStorage() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  useDnse();
  const result = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(result.provider, "dnse");
  assert.strictEqual(sessionStore.finpilotDnseApiSecret, API_SECRET, "credentials must live in chrome.storage.session");
  assert.strictEqual(store.finpilotDnseApiSecret, undefined, "credentials must not be written to chrome.storage.local");
  assert.strictEqual(store.finpilotDnseApiKey, undefined);
}

async function testLegacyLocalCredentialsMigrateToSession() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  store.finpilotDnseApiKey = "legacy-key-123456";
  store.finpilotDnseApiSecret = "legacy-secret-123456";
  useDnse();
  const result = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(result.provider, "dnse");
  assert.strictEqual(sessionStore.finpilotDnseApiKey, "legacy-key-123456");
  assert.strictEqual(sessionStore.finpilotDnseApiSecret, "legacy-secret-123456");
  assert.strictEqual(store.finpilotDnseApiKey, undefined, "legacy local copy must be removed after migration");
  assert.strictEqual(store.finpilotDnseApiSecret, undefined);
}

async function testCacheIsInvalidatedWhenCredentialsChange() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials("first-key-123456", "first-secret-123456");
  useDnse();
  await sandbox.fetchMarketHistory(request());
  const firstCallCount = dnseCalls().length;
  assert.ok(firstCallCount >= 1);

  // Same window and symbol, different account: the cached payload must not be reused.
  setCredentials("second-key-123456", "second-secret-123456");
  calls.length = 0;
  const second = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(second.cached, false, "a different credential set must bypass the cache");
  assert.strictEqual(dnseCalls().length, 1, "credentials change must force a new DNSE request");
}

async function testRetriesRetryableFailuresOnly() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true, dnseFallbackToSsi: false });
  setCredentials();
  let attempt = 0;
  dnseResponder = () => {
    attempt += 1;
    if (attempt === 1) return { status: 500, body: { message: "upstream" } };
    return { status: 200, body: dnsePayload(DAILY_BARS) };
  };
  const result = await sandbox.fetchMarketHistory(request(), { maxAttempts: 2, retryDelayMs: 0 });
  assert.strictEqual(result.provider, "dnse");
  assert.strictEqual(dnseCalls().length, 2, "one retry must be attempted for a 5xx");

  // Auth failures are terminal: no retry.
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true, dnseFallbackToSsi: false });
  setCredentials();
  dnseResponder = () => ({ status: 401, body: {} });
  await assert.rejects(
    () => sandbox.fetchMarketHistory(request(), { maxAttempts: 3, retryDelayMs: 0 }),
    (error) => error.code === "dnse_auth_failed"
  );
  assert.strictEqual(dnseCalls().length, 1, "401 must not be retried");
}

async function testClockSkewIsReported() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  const skewDate = new Date(Date.now() - 120 * 1000).toUTCString();
  dnseResponder = () => ({ status: 200, body: dnsePayload(DAILY_BARS), dateHeader: skewDate });
  const result = await sandbox.fetchMarketHistory(request());
  assert.strictEqual(result.provider, "dnse");
  assert.ok(Number(result.diagnostics.dnse.clock_skew_ms) > 60000, "clock skew must be measured from the response Date header");
  assert.match(String(result.diagnostics.dnse.clock_warning || ""), /lệch quá 60 giây/);
}

async function testConnectionProbeNeverReturnsSecrets() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  useDnse();
  const result = await sandbox.testDnseConnection({ timeoutMs: 1000 });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.code, "dnse_auth_ok");
  assert.ok(result.bars > 0);
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes(API_KEY));
  assert.ok(!serialized.includes(API_SECRET));

  resetWorld();
  const missing = await sandbox.testDnseConnection();
  assert.strictEqual(missing.ok, false);
  assert.strictEqual(missing.code, "dnse_credentials_missing");
}

async function testDnseTestMessageRejectsPageSenders() {
  resetWorld();
  setSettings({ provider: "dnse", dnseOptIn: true });
  setCredentials();
  useDnse();
  assert.ok(capturedMessageListener, "background must register an onMessage listener");
  const response = await new Promise((resolve) => {
    const keepAlive = capturedMessageListener(
      { type: "FINPILOT_DNSE_TEST" },
      { origin: "https://iboard.ssi.com.vn", tab: { id: 1 } },
      resolve
    );
    if (keepAlive !== true) resolve({ ok: false, error: "no_async_response" });
  });
  assert.strictEqual(response.ok, false, "content-script senders must not trigger DNSE probes");
  assert.ok(/trang cài đặt/i.test(String(response.error || "")));
  assert.strictEqual(dnseCalls().length, 0, "rejected sender must not reach DNSE");
}

async function testOptionsNeverWritesCredentialsToLocal() {
  assert.ok(!/storage\.local\.set\([^)]*finpilotDnseApi/i.test(optionsSource), "options must not persist DNSE credentials in local storage");
  assert.ok(/storage\.session\.setAccessLevel\(\{ accessLevel: "TRUSTED_CONTEXTS" \}\)/.test(optionsSource), "options must request TRUSTED_CONTEXTS for session storage");
  assert.ok(!/storage\.local\.setAccessLevel/.test(source), "background must not change the local access level");
  assert.ok(!/storage\.local\.setAccessLevel/.test(optionsSource), "options must not change the local access level (content scripts rely on it)");
}

function testBackupExcludesDnseCredentials() {
  const backup = storageBackupEngine.buildBackup({
    finpilotMarketDataSettings: { provider: "dnse", dnseOptIn: true },
    finpilotDnseApiKey: "backup-should-not-contain-key",
    finpilotDnseApiSecret: "backup-should-not-contain-secret",
    finpilotSetupPlans: []
  }, { source_commit: "test" });
  const serialized = JSON.stringify(backup);
  assert.ok(!serialized.includes("backup-should-not-contain-key"), "backup must not include the API key");
  assert.ok(!serialized.includes("backup-should-not-contain-secret"), "backup must not include the API secret");
  assert.ok(serialized.includes("finpilotMarketDataSettings"), "non-secret provider settings may be backed up");
}

async function main() {
  await testSsiRemainsDefault();
  await testOptInAloneDoesNotSwitchProvider();
  await testDnseWithoutCredentialsFallsBackToSsi();
  await testDnseWithoutCredentialsThrowsWhenFallbackDisabled();
  await testDnseSuccessNormalizesAndSigns();
  await testDnsePaginationMergesPages();
  await testDnseCacheSkipsSecondRequest();
  await testDnseErrorsMapAndFallBack();
  await testDnseNetworkFailureFallsBack();
  await testUnsupportedTimeframeFallsBack();
  await testInvalidPayloadFallsBack();
  await testIndexSymbolUsesIndexType();
  await testLifecycleStaysOnSsiProvider();
  await testCredentialsStayInSessionStorage();
  await testLegacyLocalCredentialsMigrateToSession();
  await testCacheIsInvalidatedWhenCredentialsChange();
  await testRetriesRetryableFailuresOnly();
  await testClockSkewIsReported();
  await testConnectionProbeNeverReturnsSecrets();
  await testDnseTestMessageRejectsPageSenders();
  await testOptionsNeverWritesCredentialsToLocal();
  testBackupExcludesDnseCredentials();
  testNoFutureSlicing();
  console.log("DNSE REST OHLC adapter regression passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
