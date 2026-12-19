(function (globalScope) {
  "use strict";

  const STORAGE_KEY = "finpilotPrivacyConsentV1";
  const SCHEMA_VERSION = "finpilot-privacy-consent-v1";
  const SCOPES = Object.freeze(["ai", "news", "email"]);

  function createConsent(input = {}, now = Date.now()) {
    const timestamp = Number(now);
    if (!Number.isFinite(timestamp)) {
      throw new Error("Thời điểm lưu quyền riêng tư không hợp lệ.");
    }
    return {
      schema_version: SCHEMA_VERSION,
      ai: input.ai === true,
      news: input.news === true,
      email: input.email === true,
      updated_at: new Date(timestamp).toISOString()
    };
  }

  function normalizeConsent(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return createConsent({}, 0);
    }
    if (value.schema_version !== SCHEMA_VERSION) {
      return createConsent({}, 0);
    }
    const updatedAt = Date.parse(String(value.updated_at || ""));
    return createConsent(value, Number.isFinite(updatedAt) ? updatedAt : 0);
  }

  function hasConsent(value, scope) {
    if (!SCOPES.includes(scope)) {
      return false;
    }
    return normalizeConsent(value)[scope] === true;
  }

  function assertConsent(value, scope) {
    if (!hasConsent(value, scope)) {
      const labels = {
        ai: "dịch vụ AI",
        news: "nguồn tin CafeF",
        email: "webhook email"
      };
      throw new Error(`Bạn chưa cho phép gửi dữ liệu tới ${labels[scope] || "dịch vụ ngoài"}. Hãy mở Extension Options.`);
    }
    return true;
  }

  const api = {
    STORAGE_KEY,
    SCHEMA_VERSION,
    SCOPES,
    createConsent,
    normalizeConsent,
    hasConsent,
    assertConsent
  };

  globalScope.FinPilotPrivacyEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
