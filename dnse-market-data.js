"use strict";

/**
 * DNSE LightSpeed OpenAPI — market-data helpers (Phase 1: REST OHLC only).
 *
 * Pure functions: no network, no chrome.*, no credentials stored here.
 * The service worker owns credentials and fetch; this module owns the contract
 * described in https://developers.dnse.com.vn/docs/guide/intro/authentication/
 * and https://github.com/dnse-tech/openapi-sdk (spec/dnse-openapi-2026-09-15.yaml).
 */
(function (globalScope) {
  const BASE_URL = "https://openapi.dnse.com.vn";
  const OHLC_PATH = "/price/ohlc";
  const SUPPORTED_RESOLUTIONS = Object.freeze(["1", "3", "5", "15", "30", "1h", "1D", "1W"]);
  const INDEX_SYMBOLS = Object.freeze([
    "VNINDEX", "VN30", "VN100", "HNX", "HNX30", "UPCOM",
    "VNXALLSHARE", "VNMITECH", "VN50GROWTH", "VNDIVIDEND"
  ]);
  const DEFAULT_TIMEOUT_MS = 8000;
  const MAX_PAGES = 3;
  const MAX_SYMBOL_LENGTH = 12;

  const ERROR_CODES = Object.freeze({
    AUTH_FAILED: "dnse_auth_failed",
    QUOTA_EXCEEDED: "dnse_quota_exceeded",
    RATE_LIMITED: "dnse_rate_limited",
    UPSTREAM_ERROR: "dnse_upstream_error",
    NETWORK_ERROR: "dnse_network_error",
    INVALID_PAYLOAD: "dnse_invalid_payload",
    UNSUPPORTED_TIMEFRAME: "dnse_timeframe_unsupported",
    CREDENTIALS_MISSING: "dnse_credentials_missing",
    BAD_REQUEST: "dnse_bad_request"
  });

  function normalizeSymbol(value) {
    const symbol = String(value || "").trim().toUpperCase();
    // DNSE also lists derivatives such as 41I1G2000, so digits may lead, but the
    // symbol still needs 3-12 chars and at least one letter.
    if (!/^[A-Z0-9]{3,12}$/.test(symbol) || !/[A-Z]/.test(symbol)) {
      return null;
    }
    return symbol;
  }

  function isIndexSymbol(symbol) {
    return INDEX_SYMBOLS.includes(String(symbol || "").trim().toUpperCase());
  }

  /**
   * Map FinPilot timeframes (D, W, M, 1, 5, 15, 60, 1D, 1W, "60m") to DNSE resolutions.
   * DNSE documents 1,3,5,15,30,1h,1D,1W — monthly ("1M") is intentionally unsupported.
   */
  function normalizeResolution(timeframe) {
    const raw = String(timeframe || "").trim();
    const upper = raw.toUpperCase();
    if (!raw) return null;
    if (upper === "D" || upper === "1D" || upper === "DAY") return "1D";
    if (upper === "W" || upper === "1W" || upper === "WEEK") return "1W";
    if (upper === "M" || upper === "1M" || upper === "MONTH") return null;
    if (upper === "1H" || raw === "60" || raw === "60m") return "1h";
    const numeric = raw.match(/^\d+$/)?.[0]
      || raw.match(/^(\d+)\s*(?:m|min|mins|minute|minutes)$/i)?.[1];
    if (!numeric) return null;
    const value = Number(numeric);
    return SUPPORTED_RESOLUTIONS.includes(String(value)) ? String(value) : null;
  }

  function resolveMarketType(symbol, explicitType) {
    const type = String(explicitType || "").trim().toUpperCase();
    if (type === "STOCK" || type === "INDEX" || type === "DERIVATIVE") return type;
    return isIndexSymbol(symbol) ? "INDEX" : "STOCK";
  }

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /** RFC1123 with numeric +0000, exactly as the official SDK formats the Date header. */
  function buildDateHeader(value) {
    const date = value instanceof Date ? value : new Date(Number(value));
    if (Number.isNaN(date.getTime())) throw new Error("Thời gian ký DNSE không hợp lệ.");
    return `${DAY_NAMES[date.getUTCDay()]}, ${pad2(date.getUTCDate())} ${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())} +0000`;
  }

  /**
   * Signing string per official docs (3 lines, method lower-case, no body):
   * (request-target): get /price/ohlc
   * date: Fri, 15 May 2026 07:11:30 +0000
   * nonce: <32 hex chars>
   */
  function buildSigningString({ method = "get", path, date, nonce }) {
    if (!path || !date) throw new Error("Thiếu path hoặc date để ký DNSE.");
    const lines = [`(request-target): ${String(method).toLowerCase()} ${path}`, `date: ${date}`];
    if (nonce) lines.push(`nonce: ${nonce}`);
    return lines.join("\n");
  }

  /** Base64 from HMAC must be URL-encoded for +, /, = only (docs; encodeURIComponent is equivalent here). */
  function encodeSignatureHeader(base64Signature) {
    return String(base64Signature || "")
      .replace(/\+/g, "%2B")
      .replace(/\//g, "%2F")
      .replace(/=/g, "%3D");
  }

  function buildSignatureHeader({ apiKey, signature, nonce, algorithm = "hmac-sha256" }) {
    if (!apiKey || !signature) throw new Error("Thiếu apiKey hoặc signature để tạo header DNSE.");
    let header = `Signature keyId="${apiKey}",algorithm="${algorithm}",headers="(request-target) date",signature="${signature}"`;
    if (nonce) header += `,nonce="${nonce}"`;
    return header;
  }

  function buildRequestHeaders({ apiKey, date, signature, nonce }) {
    return {
      "x-api-key": apiKey,
      "X-Signature": buildSignatureHeader({ apiKey, signature, nonce }),
      "Date": date,
      "Accept": "application/json"
    };
  }

  function buildHistoryUrl({ baseUrl = BASE_URL, symbol, type, resolution, fromSec, toSec }) {
    const url = new URL(`${String(baseUrl).replace(/\/$/, "")}${OHLC_PATH}`);
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("type", type);
    url.searchParams.set("resolution", resolution);
    url.searchParams.set("from", String(Math.trunc(fromSec)));
    url.searchParams.set("to", String(Math.trunc(toSec)));
    return url;
  }

  function toFiniteNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  /**
   * Validate one DNSE OHLC page. Returns { ok, arrays, nextTime, errors }.
   * Arrays must exist, be non-empty and share one length.
   */
  function parseOhlcPage(payload) {
    const errors = [];
    const data = payload && typeof payload === "object" ? payload : {};
    const keys = ["t", "o", "h", "l", "c", "v"];
    const arrays = {};
    for (const key of keys) {
      if (!Array.isArray(data[key])) {
        errors.push(`missing_${key}`);
      } else {
        arrays[key] = data[key];
      }
    }
    if (errors.length) return { ok: false, arrays: null, nextTime: 0, errors };
    const lengths = new Set(keys.map((key) => arrays[key].length));
    if (lengths.size !== 1) {
      errors.push("array_length_mismatch");
      return { ok: false, arrays: null, nextTime: 0, errors };
    }
    const count = arrays.t.length;
    if (count === 0) return { ok: true, arrays, nextTime: 0, errors, count: 0 };
    for (let index = 0; index < count; index += 1) {
      if (toFiniteNumber(arrays.t[index]) === null) { errors.push(`invalid_t_${index}`); break; }
      for (const key of ["o", "h", "l", "c"]) {
        if (toFiniteNumber(arrays[key][index]) === null) { errors.push(`invalid_${key}_${index}`); break; }
      }
      if (toFiniteNumber(arrays.v[index]) === null) { errors.push(`invalid_v_${index}`); break; }
    }
    if (errors.length) return { ok: false, arrays: null, nextTime: 0, errors };
    const nextTime = toFiniteNumber(data.nextTime);
    return {
      ok: true,
      arrays,
      count,
      nextTime: nextTime && nextTime > 0 ? Math.trunc(nextTime) : 0,
      errors: []
    };
  }

  /**
   * Merge pages into one page object. Later pages win on duplicate timestamps;
   * output is sorted ascending by time.
   */
  function mergeOhlcPages(pages) {
    const byTime = new Map();
    let nextTime = 0;
    for (const page of Array.isArray(pages) ? pages : []) {
      if (!page || !page.ok || !page.arrays) continue;
      const { t, o, h, l, c, v } = page.arrays;
      for (let index = 0; index < t.length; index += 1) {
        const time = Math.trunc(Number(t[index]));
        byTime.set(time, {
          t: time,
          o: Number(o[index]),
          h: Number(h[index]),
          l: Number(l[index]),
          c: Number(c[index]),
          v: Number(v[index])
        });
      }
      if (page.nextTime) nextTime = page.nextTime;
    }
    const rows = [...byTime.values()].sort((left, right) => left.t - right.t);
    return {
      t: rows.map((row) => row.t),
      o: rows.map((row) => row.o),
      h: rows.map((row) => row.h),
      l: rows.map((row) => row.l),
      c: rows.map((row) => row.c),
      v: rows.map((row) => row.v),
      nextTime
    };
  }

  /**
   * Decide the next page window. The docs say nextTime is "the next candle timestamp
   * when the current data is not enough", without stating direction, so handle both:
   * forward continuation when nextTime is after the last bar, backward when before
   * the first bar. Returns null when there is nothing safe to do.
   */
  function planNextPage({ page, requestedFrom, requestedTo, fetchedPages, maxPages = MAX_PAGES }) {
    if (!page || !page.ok || !page.nextTime) return null;
    if (fetchedPages >= maxPages) return null;
    const times = page.arrays?.t || [];
    if (!times.length) return null;
    const first = Math.trunc(Number(times[0]));
    const last = Math.trunc(Number(times[times.length - 1]));
    const next = page.nextTime;
    if (next > last && next <= requestedTo) {
      return { fromSec: next, toSec: requestedTo, direction: "forward" };
    }
    if (next < first && next >= requestedFrom) {
      return { fromSec: requestedFrom, toSec: next, direction: "backward" };
    }
    return null;
  }

  /** Same lookback/forward windows the SSI adapter uses, so both providers cover a date alike. */
  function computeHistoryWindow({ timeframe, targetTimeMs, lookbackDays, forwardDays }) {
    const isCalendar = timeframe === "1D" || timeframe === "1W";
    const back = Number(lookbackDays) > 0
      ? Number(lookbackDays)
      : (isCalendar ? 550 : 20);
    const forward = Number(forwardDays) >= 0
      ? Number(forwardDays)
      : (isCalendar ? 35 : 2);
    const dayMs = 24 * 60 * 60 * 1000;
    return {
      fromSec: Math.floor((targetTimeMs - back * dayMs) / 1000),
      toSec: Math.floor((targetTimeMs + forward * dayMs) / 1000)
    };
  }

  function buildCacheKey({ symbol, timeframe, dateKey, bucket }) {
    return ["dnse", symbol, timeframe, dateKey, bucket].join("|");
  }

  /** HTTP status → typed, user-readable error. No response body is echoed (it may contain key echoes). */
  function mapHttpStatus(status, retryAfterSeconds) {
    const numeric = Number(status);
    if (numeric === 401) {
      return {
        code: ERROR_CODES.AUTH_FAILED,
        retryable: false,
        message: "DNSE từ chối xác thực (401). Kiểm tra API Key/Secret và đồng hồ hệ thống."
      };
    }
    if (numeric === 403) {
      return {
        code: ERROR_CODES.QUOTA_EXCEEDED,
        retryable: false,
        message: "DNSE báo hết quota trong ngày hoặc không đủ quyền (403)."
      };
    }
    if (numeric === 429) {
      const wait = Number(retryAfterSeconds) > 0 ? ` Thử lại sau ${Math.trunc(Number(retryAfterSeconds))} giây.` : "";
      return {
        code: ERROR_CODES.RATE_LIMITED,
        retryable: true,
        message: `DNSE giới hạn tần suất (429).${wait}`
      };
    }
    if (numeric === 400 || numeric === 422) {
      return {
        code: ERROR_CODES.BAD_REQUEST,
        retryable: false,
        message: `DNSE không nhận tham số truy vấn (HTTP ${numeric}).`
      };
    }
    if (numeric >= 500) {
      return {
        code: ERROR_CODES.UPSTREAM_ERROR,
        retryable: true,
        message: `DNSE đang lỗi phía máy chủ (HTTP ${numeric}).`
      };
    }
    return {
      code: ERROR_CODES.UPSTREAM_ERROR,
      retryable: false,
      message: `DNSE trả về HTTP ${numeric}.`
    };
  }

  /** Remove anything that looks like a credential before a message reaches UI/log/storage. */
  function redactSecrets(value, secrets = []) {
    let text = String(value == null ? "" : value);
    for (const secret of secrets) {
      const raw = String(secret || "");
      if (raw.length >= 6) text = text.split(raw).join("[redacted]");
    }
    return text
      .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[redacted]")
      .replace(/Signature\s+keyId="[^"]*"[^\n]*/gi, "Signature [redacted]")
      .slice(0, 400);
  }

  function isDnseConfigured(credentials) {
    const apiKey = String(credentials?.apiKey || "").trim();
    const apiSecret = String(credentials?.apiSecret || "").trim();
    return apiKey.length >= 8 && apiSecret.length >= 8;
  }

  /** Settings are strict: anything unexpected falls back to SSI, DNSE never auto-enables. */
  function normalizeMarketDataSettings(value) {
    const input = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const provider = input.provider === "dnse" && input.dnseOptIn === true ? "dnse" : "ssi";
    return {
      schema_version: "finpilot-market-data-settings-v1",
      provider,
      dnseOptIn: input.dnseOptIn === true,
      dnseFallbackToSsi: input.dnseFallbackToSsi !== false
    };
  }

  const api = {
    BASE_URL,
    OHLC_PATH,
    SUPPORTED_RESOLUTIONS,
    INDEX_SYMBOLS,
    DEFAULT_TIMEOUT_MS,
    MAX_PAGES,
    ERROR_CODES,
    normalizeSymbol,
    isIndexSymbol,
    normalizeResolution,
    resolveMarketType,
    buildDateHeader,
    buildSigningString,
    encodeSignatureHeader,
    buildSignatureHeader,
    buildRequestHeaders,
    buildHistoryUrl,
    parseOhlcPage,
    mergeOhlcPages,
    planNextPage,
    computeHistoryWindow,
    buildCacheKey,
    mapHttpStatus,
    redactSecrets,
    isDnseConfigured,
    normalizeMarketDataSettings
  };

  globalScope.FinPilotDnseMarketData = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
