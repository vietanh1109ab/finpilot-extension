(function (globalScope) {
  "use strict";

  const FORMAT = "finpilot-storage-backup";
  const SCHEMA_VERSION = "finpilot-storage-backup-v1";
  const MAX_SERIALIZED_CHARS = 5 * 1024 * 1024;
  const ALERT_SETTINGS_KEY = "finpilotAlertSettings";
  const DATA_KEYS = Object.freeze([
    "finpilotWorkbenchV1",
    "finpilotExperienceMode",
    "finpilotMarketDataSettings",
    "finpilotSetupPlans",
    "finpilotSetupReviews",
    "finpilotSetupQualityRecords",
    "finpilotAnalysisHistory",
    "finpilotArenaStats",
    "finpilotArenaRecords",
    "finpilotAiBudgetV1",
    "finpilotAiUsageLedgerV1",
    "finpilotAlertHistory",
    "finpilotAlertUiState",
    "finpilotAlertEmailStatuses",
    "finpilotPrivacyConsentV1",
    ALERT_SETTINGS_KEY
  ]);
  const SECRET_KEYS = Object.freeze([
    "finpilot_ai_api_key",
    // DNSE credentials now live in chrome.storage.session; these two remain listed so
    // "clear all" still wipes copies left by earlier builds.
    "finpilotDnseApiKey",
    "finpilotDnseApiSecret",
    "finpilotAlertEmailQueue",
    "finpilotAlertEmailLog"
  ]);
  const TRANSIENT_KEYS = Object.freeze([
    "finpilotAiCache",
    "finpilotChatCache",
    "finpilotCafeFNewsCache",
    "finpilotSsiHistoryCache",
    "finpilotDnseHistoryCache",
    "finpilotF0Onboarding"
  ]);
  const ARRAY_KEYS = new Set([
    "finpilotSetupPlans",
    "finpilotSetupReviews",
    "finpilotSetupQualityRecords",
    "finpilotAnalysisHistory",
    "finpilotArenaRecords",
    "finpilotAlertHistory"
  ]);
  const OBJECT_KEYS = new Set([
    "finpilotWorkbenchV1",
    "finpilotMarketDataSettings",
    "finpilotArenaStats",
    "finpilotAiBudgetV1",
    "finpilotAiUsageLedgerV1",
    "finpilotAlertEmailStatuses",
    "finpilotAlertUiState",
    "finpilotPrivacyConsentV1",
    ALERT_SETTINGS_KEY
  ]);

  function buildBackup(storage, metadata = {}) {
    const source = isRecord(storage) ? storage : {};
    const data = {};
    for (const key of DATA_KEYS) {
      if (!(key in source)) {
        continue;
      }
      const value = key === ALERT_SETTINGS_KEY
        ? sanitizeAlertSettings(source[key])
        : cloneJson(source[key]);
      if (isValidValue(key, value)) {
        data[key] = value;
      }
    }
    return normalizeBackup({
      format: FORMAT,
      schema_version: SCHEMA_VERSION,
      created_at: normalizeTimestamp(metadata.createdAt) || new Date().toISOString(),
      extension_version: normalizeVersion(metadata.extensionVersion),
      source: "chrome.storage.local",
      excludes_secrets: true,
      data
    });
  }

  function normalizeBackup(value) {
    if (
      !isRecord(value)
      || value.format !== FORMAT
      || value.schema_version !== SCHEMA_VERSION
      || value.excludes_secrets !== true
      || !isRecord(value.data)
    ) {
      throw new Error("File backup FinPilot không đúng định dạng.");
    }
    const unknownKeys = Object.keys(value.data).filter((key) => !DATA_KEYS.includes(key));
    if (unknownKeys.length) {
      throw new Error(`Backup chứa storage key không được phép: ${unknownKeys[0]}`);
    }
    const data = {};
    for (const [key, raw] of Object.entries(value.data)) {
      const normalized = key === ALERT_SETTINGS_KEY ? sanitizeAlertSettings(raw) : cloneJson(raw);
      if (!isValidValue(key, normalized)) {
        throw new Error(`Dữ liệu backup không hợp lệ tại ${key}.`);
      }
      data[key] = normalized;
    }
    const normalized = {
      format: FORMAT,
      schema_version: SCHEMA_VERSION,
      created_at: normalizeTimestamp(value.created_at),
      extension_version: normalizeVersion(value.extension_version),
      source: "chrome.storage.local",
      excludes_secrets: true,
      data
    };
    if (!normalized.created_at) {
      throw new Error("Backup thiếu thời điểm tạo hợp lệ.");
    }
    const serialized = JSON.stringify(normalized);
    if (serialized.length > MAX_SERIALIZED_CHARS) {
      throw new Error("Backup vượt quá giới hạn 5 MB.");
    }
    return normalized;
  }

  function buildRestoreEntries(backupInput, existingStorage = {}) {
    const backup = normalizeBackup(backupInput);
    const entries = cloneJson(backup.data);
    if (entries[ALERT_SETTINGS_KEY]) {
      const existing = isRecord(existingStorage?.[ALERT_SETTINGS_KEY])
        ? existingStorage[ALERT_SETTINGS_KEY]
        : {};
      entries[ALERT_SETTINGS_KEY] = {
        ...entries[ALERT_SETTINGS_KEY],
        emailEnabled: false,
        email: String(existing.email || ""),
        webhookUrl: String(existing.webhookUrl || ""),
        sharedSecret: String(existing.sharedSecret || "")
      };
    }
    return entries;
  }

  function summarizeBackup(backupInput) {
    const backup = normalizeBackup(backupInput);
    const data = backup.data;
    return {
      created_at: backup.created_at,
      extension_version: backup.extension_version,
      setup_plans: arrayLength(data.finpilotSetupPlans),
      setup_reviews: arrayLength(data.finpilotSetupReviews),
      quality_records: arrayLength(data.finpilotSetupQualityRecords),
      analysis_history: arrayLength(data.finpilotAnalysisHistory),
      alerts: arrayLength(data.finpilotAlertHistory),
      has_arena_stats: isRecord(data.finpilotArenaStats),
      arena_records: arrayLength(data.finpilotArenaRecords),
      keys: Object.keys(data).length
    };
  }

  function sanitizeAlertSettings(value) {
    if (!isRecord(value)) {
      return {};
    }
    const sanitized = cloneJson(value);
    delete sanitized.email;
    delete sanitized.webhookUrl;
    delete sanitized.sharedSecret;
    sanitized.emailEnabled = false;
    return sanitized;
  }

  function isValidValue(key, value) {
    if (key === "finpilotExperienceMode") {
      return value === "f0" || value === "advanced";
    }
    if (ARRAY_KEYS.has(key)) {
      return Array.isArray(value);
    }
    if (OBJECT_KEYS.has(key)) {
      return isRecord(value);
    }
    return false;
  }

  function normalizeTimestamp(value) {
    const parsed = Date.parse(String(value || ""));
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }

  function normalizeVersion(value) {
    const version = String(value || "").trim();
    return /^\d+\.\d+\.\d+$/.test(version) ? version : "unknown";
  }

  function cloneJson(value) {
    if (value === undefined) {
      return undefined;
    }
    return JSON.parse(JSON.stringify(value));
  }

  function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function arrayLength(value) {
    return Array.isArray(value) ? value.length : 0;
  }

  const api = {
    FORMAT,
    SCHEMA_VERSION,
    MAX_SERIALIZED_CHARS,
    DATA_KEYS,
    SECRET_KEYS,
    TRANSIENT_KEYS,
    buildBackup,
    normalizeBackup,
    buildRestoreEntries,
    summarizeBackup,
    sanitizeAlertSettings
  };

  globalScope.FinPilotStorageBackupEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
