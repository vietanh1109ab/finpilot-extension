"use strict";

const assert = require("assert");
const dnse = require("../dnse-market-data.js");

function testTimeframeMapping() {
  const cases = [
    ["D", "1D"], ["1D", "1D"], ["day", "1D"],
    ["W", "1W"], ["1W", "1W"],
    ["1", "1"], ["5", "5"], ["15", "15"], ["30", "30"],
    ["60", "1h"], ["60m", "1h"], ["1h", "1h"],
    ["3", "3"]
  ];
  for (const [input, expected] of cases) {
    assert.strictEqual(dnse.normalizeResolution(input), expected, `resolution ${input}`);
  }
  for (const input of ["M", "1M", "month", "", "2", "7", "90", "abc"]) {
    assert.strictEqual(dnse.normalizeResolution(input), null, `unsupported ${input}`);
  }
}

function testSymbolsAndMarketType() {
  assert.strictEqual(dnse.normalizeSymbol("fpt"), "FPT");
  assert.strictEqual(dnse.normalizeSymbol("VNINDEX"), "VNINDEX");
  assert.strictEqual(dnse.normalizeSymbol("41I1G2000"), "41I1G2000");
  for (const bad of ["", "A", "ab", "FPT!", "TOOLONGSYMBOL123"]) {
    assert.strictEqual(dnse.normalizeSymbol(bad), null, `symbol ${bad}`);
  }
  assert.strictEqual(dnse.resolveMarketType("FPT"), "STOCK");
  assert.strictEqual(dnse.resolveMarketType("vnindex"), "INDEX");
  assert.strictEqual(dnse.resolveMarketType("HNX30"), "INDEX");
  assert.strictEqual(dnse.resolveMarketType("FPT", "INDEX"), "INDEX");
  assert.ok(dnse.SUPPORTED_RESOLUTIONS.includes("1D"));
}

function testDateHeaderMatchesOfficialSdkFormat() {
  const value = Date.UTC(2026, 4, 15, 7, 11, 30);
  assert.strictEqual(dnse.buildDateHeader(value), "Fri, 15 May 2026 07:11:30 +0000");
  assert.strictEqual(dnse.buildDateHeader(new Date(value)), "Fri, 15 May 2026 07:11:30 +0000");
  assert.throws(() => dnse.buildDateHeader("not-a-date"));
}

function testSigningStringAndHeader() {
  const signing = dnse.buildSigningString({
    method: "GET",
    path: "/price/ohlc",
    date: "Fri, 15 May 2026 07:11:30 +0000",
    nonce: "c9a8f88b472c9721fde161e0d89df8cc"
  });
  assert.strictEqual(
    signing,
    "(request-target): get /price/ohlc\n" +
    "date: Fri, 15 May 2026 07:11:30 +0000\n" +
    "nonce: c9a8f88b472c9721fde161e0d89df8cc"
  );

  // Only +, / and = are escaped, never the whole base64 string.
  assert.strictEqual(dnse.encodeSignatureHeader("a+b/c=="), "a%2Bb%2Fc%3D%3D");
  assert.strictEqual(dnse.encodeSignatureHeader("AbC123"), "AbC123");

  const header = dnse.buildSignatureHeader({
    apiKey: "KEY123",
    signature: "sig%2Bvalue%3D",
    nonce: "abc"
  });
  assert.strictEqual(
    header,
    'Signature keyId="KEY123",algorithm="hmac-sha256",headers="(request-target) date",signature="sig%2Bvalue%3D",nonce="abc"'
  );

  const headers = dnse.buildRequestHeaders({
    apiKey: "KEY123",
    date: "Fri, 15 May 2026 07:11:30 +0000",
    signature: "sig",
    nonce: "abc"
  });
  assert.strictEqual(headers["x-api-key"], "KEY123");
  assert.strictEqual(headers.Date, "Fri, 15 May 2026 07:11:30 +0000");
  assert.ok(headers["X-Signature"].includes('keyId="KEY123"'));
  assert.ok(!Object.keys(headers).some((name) => /secret/i.test(name)));
}

function testUrlBuilding() {
  const url = dnse.buildHistoryUrl({
    symbol: "FPT",
    type: "STOCK",
    resolution: "1D",
    fromSec: 1773657310,
    toSec: 1773830110
  });
  assert.strictEqual(url.pathname, "/price/ohlc");
  assert.strictEqual(url.searchParams.get("symbol"), "FPT");
  assert.strictEqual(url.searchParams.get("type"), "STOCK");
  assert.strictEqual(url.searchParams.get("resolution"), "1D");
  assert.strictEqual(url.searchParams.get("from"), "1773657310");
  assert.strictEqual(url.searchParams.get("to"), "1773830110");
  assert.strictEqual(url.origin, "https://openapi.dnse.com.vn");
}

function testPageParsing() {
  const ok = dnse.parseOhlcPage({
    t: [1773715500, 1773716400],
    o: [23.8, 23.75],
    h: [23.9, 23.8],
    l: [23.7, 23.6],
    c: [23.75, 23.7],
    v: [2530900, 1000],
    nextTime: 1773800000
  });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.count, 2);
  assert.strictEqual(ok.nextTime, 1773800000);

  const mismatch = dnse.parseOhlcPage({ t: [1, 2], o: [1], h: [1], l: [1], c: [1], v: [1] });
  assert.strictEqual(mismatch.ok, false);
  assert.ok(mismatch.errors.includes("array_length_mismatch"));

  const missing = dnse.parseOhlcPage({ t: [1], o: [1], h: [1], l: [1], c: [1] });
  assert.strictEqual(missing.ok, false);
  assert.ok(missing.errors.includes("missing_v"));

  const badNumber = dnse.parseOhlcPage({ t: [1], o: ["x"], h: [1], l: [1], c: [1], v: [1] });
  assert.strictEqual(badNumber.ok, false);
  assert.ok(badNumber.errors.some((error) => error.startsWith("invalid_o")));

  const empty = dnse.parseOhlcPage({ t: [], o: [], h: [], l: [], c: [], v: [], nextTime: 0 });
  assert.strictEqual(empty.ok, true);
  assert.strictEqual(empty.count, 0);
}

function testMergePages() {
  const first = dnse.parseOhlcPage({
    t: [100, 200],
    o: [1, 2], h: [1, 2], l: [1, 2], c: [1, 2], v: [10, 20],
    nextTime: 300
  });
  const second = dnse.parseOhlcPage({
    t: [200, 300],
    o: [9, 3], h: [9, 3], l: [9, 3], c: [9, 3], v: [99, 30],
    nextTime: 0
  });
  const merged = dnse.mergeOhlcPages([first, second]);
  assert.deepStrictEqual(merged.t, [100, 200, 300]);
  assert.deepStrictEqual(merged.o, [1, 9, 3], "later page must win on duplicate timestamps");
  assert.deepStrictEqual(merged.v, [10, 99, 30]);
}

function testPaginationPlanning() {
  const forwardPage = dnse.parseOhlcPage({
    t: [100, 200], o: [1, 1], h: [1, 1], l: [1, 1], c: [1, 1], v: [1, 1],
    nextTime: 300
  });
  const forward = dnse.planNextPage({ page: forwardPage, requestedFrom: 0, requestedTo: 1000, fetchedPages: 1, maxPages: 3 });
  assert.deepStrictEqual(forward, { fromSec: 300, toSec: 1000, direction: "forward" });

  const backwardPage = dnse.parseOhlcPage({
    t: [400, 500], o: [1, 1], h: [1, 1], l: [1, 1], c: [1, 1], v: [1, 1],
    nextTime: 300
  });
  const backward = dnse.planNextPage({ page: backwardPage, requestedFrom: 0, requestedTo: 1000, fetchedPages: 1, maxPages: 3 });
  assert.deepStrictEqual(backward, { fromSec: 0, toSec: 300, direction: "backward" });

  assert.strictEqual(dnse.planNextPage({ page: forwardPage, requestedFrom: 0, requestedTo: 1000, fetchedPages: 3, maxPages: 3 }), null);
  assert.strictEqual(dnse.planNextPage({ page: forwardPage, requestedFrom: 0, requestedTo: 250, fetchedPages: 1, maxPages: 3 }), null, "nextTime beyond requested window must stop");
  const noNext = dnse.parseOhlcPage({ t: [1], o: [1], h: [1], l: [1], c: [1], v: [1], nextTime: 0 });
  assert.strictEqual(dnse.planNextPage({ page: noNext, requestedFrom: 0, requestedTo: 1000, fetchedPages: 1, maxPages: 3 }), null);
}

function testHistoryWindow() {
  const target = Date.parse("2026-07-29T07:00:00Z");
  const daily = dnse.computeHistoryWindow({ timeframe: "1D", targetTimeMs: target });
  assert.strictEqual(daily.toSec - daily.fromSec, Math.floor(((550 + 35) * 24 * 60 * 60 * 1000) / 1000));
  const intraday = dnse.computeHistoryWindow({ timeframe: "5", targetTimeMs: target });
  assert.strictEqual(intraday.toSec - intraday.fromSec, Math.floor(((20 + 2) * 24 * 60 * 60 * 1000) / 1000));
  const custom = dnse.computeHistoryWindow({ timeframe: "1D", targetTimeMs: target, lookbackDays: 30, forwardDays: 0 });
  assert.strictEqual(custom.toSec, Math.floor(target / 1000));
}

function testCacheKeyAndSettings() {
  const key = dnse.buildCacheKey({ symbol: "FPT", timeframe: "1D", dateKey: "2026-07-29", bucket: "2026-07-29" });
  assert.strictEqual(key, "dnse|FPT|1D|2026-07-29|2026-07-29");

  assert.deepStrictEqual(
    dnse.normalizeMarketDataSettings(undefined),
    { schema_version: "finpilot-market-data-settings-v1", provider: "ssi", dnseOptIn: false, dnseFallbackToSsi: true }
  );
  assert.strictEqual(
    dnse.normalizeMarketDataSettings({ provider: "dnse", dnseOptIn: true }).provider,
    "dnse"
  );
  assert.strictEqual(
    dnse.normalizeMarketDataSettings({ provider: "dnse" }).provider,
    "ssi",
    "DNSE without explicit opt-in must not activate"
  );
  assert.strictEqual(
    dnse.normalizeMarketDataSettings({ provider: "DNSE", dnseOptIn: true }).provider,
    "ssi",
    "unknown provider values must fall back to SSI"
  );
  assert.strictEqual(
    dnse.normalizeMarketDataSettings({ provider: "dnse", dnseOptIn: true, dnseFallbackToSsi: false }).dnseFallbackToSsi,
    false
  );
}

function testHttpErrorMapping() {
  assert.strictEqual(dnse.mapHttpStatus(401).code, dnse.ERROR_CODES.AUTH_FAILED);
  assert.strictEqual(dnse.mapHttpStatus(401).retryable, false);
  assert.strictEqual(dnse.mapHttpStatus(403).code, dnse.ERROR_CODES.QUOTA_EXCEEDED);
  assert.strictEqual(dnse.mapHttpStatus(429, 30).code, dnse.ERROR_CODES.RATE_LIMITED);
  assert.strictEqual(dnse.mapHttpStatus(429, 30).retryable, true);
  assert.ok(dnse.mapHttpStatus(429, 30).message.includes("30"));
  assert.strictEqual(dnse.mapHttpStatus(500).code, dnse.ERROR_CODES.UPSTREAM_ERROR);
  assert.strictEqual(dnse.mapHttpStatus(500).retryable, true);
  assert.strictEqual(dnse.mapHttpStatus(400).code, dnse.ERROR_CODES.BAD_REQUEST);
  for (const status of [400, 401, 403, 429, 500, 418]) {
    const message = dnse.mapHttpStatus(status).message;
    assert.ok(!/sk-[A-Za-z0-9]{8,}/.test(message), `message for ${status} must not contain a key-shaped value`);
    assert.ok(!/keyId=|signature=/i.test(message), `message for ${status} must not echo signature material`);
  }
}

function testRedaction() {
  const redacted = dnse.redactSecrets(
    'failed with key ABCDEF123456 and secret s3cr3t-value sk-live1234567890',
    ["ABCDEF123456", "s3cr3t-value"]
  );
  assert.ok(!redacted.includes("ABCDEF123456"));
  assert.ok(!redacted.includes("s3cr3t-value"));
  assert.ok(!redacted.includes("sk-live1234567890"));
  assert.ok(redacted.includes("[redacted]"));
  const signatureLine = dnse.redactSecrets('Signature keyId="my-key-123",algorithm="hmac-sha256",signature="abc"');
  assert.ok(!signatureLine.includes("my-key-123"));
}

function testCredentialGate() {
  assert.strictEqual(dnse.isDnseConfigured({ apiKey: "short", apiSecret: "short" }), false);
  assert.strictEqual(dnse.isDnseConfigured({ apiKey: "12345678", apiSecret: "" }), false);
  assert.strictEqual(dnse.isDnseConfigured({ apiKey: "12345678", apiSecret: "12345678" }), true);
}

const tests = [
  testTimeframeMapping,
  testSymbolsAndMarketType,
  testDateHeaderMatchesOfficialSdkFormat,
  testSigningStringAndHeader,
  testUrlBuilding,
  testPageParsing,
  testMergePages,
  testPaginationPlanning,
  testHistoryWindow,
  testCacheKeyAndSettings,
  testHttpErrorMapping,
  testRedaction,
  testCredentialGate
];

for (const test of tests) {
  test();
  console.log(`[dnse-market-data] ${test.name}: pass`);
}
console.log("DNSE market-data contract regression passed");
