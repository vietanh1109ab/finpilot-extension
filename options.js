"use strict";

const AI_API_KEY_STORAGE_KEY = "finpilot_ai_api_key";
const ALERT_SETTINGS_STORAGE_KEY = "finpilotAlertSettings";
const PRIVACY_CONSENT_STORAGE_KEY = "finpilotPrivacyConsentV1";
const STATUS_CLEAR_DELAY_MS = 5000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const APPS_SCRIPT_EXEC_PATTERN = /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/i;
const OPTIONAL_ORIGINS = Object.freeze({
  news: ["https://cafef.vn/*"],
  email: ["https://script.google.com/*", "https://script.googleusercontent.com/*"]
});

const elements = {
  apiKey: document.getElementById("api-key"),
  aiSave: document.getElementById("ai-save"),
  aiTest: document.getElementById("ai-test"),
  aiClear: document.getElementById("ai-clear"),
  aiStatus: document.getElementById("ai-status"),
  newsStatus: document.getElementById("news-status"),
  alertEnabled: document.getElementById("alert-enabled"),
  alertWatchlist: document.getElementById("alert-watchlist"),
  alertMode: document.getElementById("alert-mode"),
  alertEmail: document.getElementById("alert-email"),
  alertSecret: document.getElementById("alert-secret"),
  alertWebhook: document.getElementById("alert-webhook"),
  alertSave: document.getElementById("alert-save"),
  alertTest: document.getElementById("alert-test"),
  alertStatus: document.getElementById("alert-status"),
  consentAi: document.getElementById("consent-ai"),
  consentNews: document.getElementById("consent-news"),
  consentEmail: document.getElementById("consent-email"),
  dataExport: document.getElementById("data-export"),
  dataImport: document.getElementById("data-import"),
  dataClear: document.getElementById("data-clear"),
  dataFile: document.getElementById("data-file"),
  dataStatus: document.getElementById("data-status"),
  marketProvider: document.getElementById("market-provider"),
  dnseOptIn: document.getElementById("dnse-opt-in"),
  dnseApiKey: document.getElementById("dnse-api-key"),
  dnseApiSecret: document.getElementById("dnse-api-secret"),
  dnseSave: document.getElementById("dnse-save"),
  dnseClear: document.getElementById("dnse-clear"),
  dnseTest: document.getElementById("dnse-test"),
  dnseStatus: document.getElementById("dnse-status")
};

const statusTimers = new WeakMap();

function setStatus(element, text, state = "idle", persist = false) {
  element.textContent = text;
  element.dataset.state = state;
  const previousTimer = statusTimers.get(element);
  if (previousTimer) {
    window.clearTimeout(previousTimer);
  }
  if (!persist && text) {
    const timer = window.setTimeout(() => {
      element.textContent = "";
      element.dataset.state = "idle";
      statusTimers.delete(element);
    }, STATUS_CLEAR_DELAY_MS);
    statusTimers.set(element, timer);
  }
}

function setButtonsBusy(buttons, busy) {
  buttons.forEach((button) => {
    button.disabled = busy;
  });
}

function getConsentControls() {
  return [elements.consentAi, elements.consentNews, elements.consentEmail];
}

function setConsentControlsBusy(busy) {
  setButtonsBusy(getConsentControls(), busy);
}

function maskSecret(value) {
  const text = String(value || "");
  if (!text) {
    return "";
  }
  return `Đã lưu ••••${text.slice(-4)}`;
}

function sendRuntimeMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      const runtimeError = chrome.runtime.lastError;
      if (runtimeError) {
        reject(new Error(runtimeError.message));
        return;
      }
      resolve(response);
    });
  });
}

async function requestOptionalOrigins(origins, label) {
  const requested = [...new Set((Array.isArray(origins) ? origins : []).filter(Boolean))];
  if (!requested.length || !chrome.permissions?.request) {
    return true;
  }
  const granted = await chrome.permissions.request({ origins: requested });
  if (!granted) {
    throw new Error(`Chưa được cấp quyền truy cập ${label}. FinPilot không bật tính năng này.`);
  }
  return true;
}

async function loadAiState() {
  const stored = await chrome.storage.local.get([AI_API_KEY_STORAGE_KEY]);
  const apiKey = String(stored?.[AI_API_KEY_STORAGE_KEY] || "").trim();
  elements.apiKey.value = "";
  elements.apiKey.placeholder = apiKey ? maskSecret(apiKey) : "Dán key tại đây";
  setStatus(
    elements.aiStatus,
    apiKey ? "Đã có API key trong profile này." : "Chưa cấu hình API key.",
    apiKey ? "idle" : "pending",
    true
  );
}

async function testStoredAiKey() {
  const response = await sendRuntimeMessage({ type: "FINPILOT_AI_TEST" });
  if (!response?.ok || !response?.result?.connected) {
    throw new Error(response?.error || "AI chưa xác nhận kết nối");
  }
}

async function saveAndTestAiKey() {
  const apiKey = elements.apiKey.value.trim();
  if (!apiKey) {
    setStatus(elements.aiStatus, "Hãy nhập API key cần lưu.", "error");
    return;
  }

  setButtonsBusy([elements.aiSave, elements.aiTest, elements.aiClear], true);
  setStatus(elements.aiStatus, "Đang lưu và kiểm tra kết nối...", "pending", true);
  const previous = await chrome.storage.local.get([AI_API_KEY_STORAGE_KEY]);
  try {
    await chrome.storage.local.set({ [AI_API_KEY_STORAGE_KEY]: apiKey });
    await testStoredAiKey();
    await loadAiState();
    setStatus(elements.aiStatus, "Đã lưu API key và kết nối AI thành công.");
  } catch (error) {
    if (previous?.[AI_API_KEY_STORAGE_KEY]) {
      await chrome.storage.local.set({
        [AI_API_KEY_STORAGE_KEY]: previous[AI_API_KEY_STORAGE_KEY]
      });
    } else {
      await chrome.storage.local.remove([AI_API_KEY_STORAGE_KEY]);
    }
    await loadAiState();
    setStatus(elements.aiStatus, error?.message || "Không kiểm tra được kết nối AI.", "error");
  } finally {
    elements.apiKey.value = "";
    setButtonsBusy([elements.aiSave, elements.aiTest, elements.aiClear], false);
  }
}

async function testExistingAiKey() {
  setButtonsBusy([elements.aiSave, elements.aiTest, elements.aiClear], true);
  setStatus(elements.aiStatus, "Đang kiểm tra key đã lưu...", "pending", true);
  try {
    await testStoredAiKey();
    setStatus(elements.aiStatus, "Kết nối AI hoạt động.");
  } catch (error) {
    setStatus(elements.aiStatus, error?.message || "Không kiểm tra được kết nối AI.", "error");
  } finally {
    setButtonsBusy([elements.aiSave, elements.aiTest, elements.aiClear], false);
  }
}

async function clearAiKey() {
  setButtonsBusy([elements.aiSave, elements.aiTest, elements.aiClear], true);
  try {
    await chrome.storage.local.remove([AI_API_KEY_STORAGE_KEY]);
    await loadAiState();
    setStatus(elements.aiStatus, "Đã xóa API key khỏi profile này.");
  } catch (error) {
    setStatus(elements.aiStatus, error?.message || "Không xóa được API key.", "error");
  } finally {
    setButtonsBusy([elements.aiSave, elements.aiTest, elements.aiClear], false);
  }
}

function normalizeAlertSettings(value) {
  if (!globalThis.FinPilotRadarEngine?.normalizeSettings) {
    throw new Error("Radar engine chưa sẵn sàng");
  }
  return globalThis.FinPilotRadarEngine.normalizeSettings(value);
}

async function readAlertSettings() {
  const stored = await chrome.storage.local.get([ALERT_SETTINGS_STORAGE_KEY]);
  return normalizeAlertSettings(stored?.[ALERT_SETTINGS_STORAGE_KEY] || {});
}

function fillAlertForm(settings) {
  elements.alertEnabled.checked = Boolean(settings.emailEnabled);
  elements.alertWatchlist.value = (settings.emailWatchlist || []).join(", ");
  elements.alertMode.value = settings.emailMode;
  elements.alertEmail.value = settings.email || "";
  elements.alertWebhook.value = settings.webhookUrl || "";
  elements.alertSecret.value = "";
  elements.alertSecret.placeholder = settings.sharedSecret
    ? maskSecret(settings.sharedSecret)
    : "Ít nhất 8 ký tự";
}

async function loadAlertSettings() {
  const settings = await readAlertSettings();
  fillAlertForm(settings);
  setStatus(
    elements.alertStatus,
    settings.emailEnabled ? "Email cảnh báo đang bật." : "Email cảnh báo đang tắt.",
    settings.emailEnabled ? "idle" : "pending",
    true
  );
}

function validateAlertSettings(settings, options = {}) {
  if (!settings.emailEnabled && !options.requireDelivery) {
    return;
  }
  if (!settings.emailWatchlist.length) {
    throw new Error("Hãy thêm ít nhất một mã hợp lệ gồm 3 chữ cái.");
  }
  if (!EMAIL_PATTERN.test(settings.email)) {
    throw new Error("Email nhận cảnh báo chưa hợp lệ.");
  }
  if (!APPS_SCRIPT_EXEC_PATTERN.test(settings.webhookUrl)) {
    throw new Error("Webhook phải là Google Apps Script deployment kết thúc bằng /exec.");
  }
  if (settings.sharedSecret.length < 8) {
    throw new Error("Shared secret phải có ít nhất 8 ký tự.");
  }
}

async function collectAlertSettings(options = {}) {
  const previous = await readAlertSettings();
  const sharedSecret = elements.alertSecret.value.trim() || previous.sharedSecret;
  const settings = normalizeAlertSettings({
    ...previous,
    emailEnabled: elements.alertEnabled.checked,
    emailWatchlist: elements.alertWatchlist.value,
    emailMode: elements.alertMode.value,
    email: elements.alertEmail.value,
    webhookUrl: elements.alertWebhook.value,
    sharedSecret
  });
  validateAlertSettings(settings, options);
  return settings;
}

async function persistAlertSettings(options = {}) {
  const settings = await collectAlertSettings(options);
  if (settings.emailEnabled) {
    await requestOptionalOrigins(OPTIONAL_ORIGINS.email, "Google Apps Script");
  }
  await chrome.storage.local.set({ [ALERT_SETTINGS_STORAGE_KEY]: settings });
  fillAlertForm(settings);
  return settings;
}

async function saveAlertSettings() {
  setButtonsBusy([elements.alertSave, elements.alertTest], true);
  setStatus(elements.alertStatus, "Đang lưu cấu hình...", "pending", true);
  try {
    const settings = await persistAlertSettings();
    setStatus(
      elements.alertStatus,
      settings.emailEnabled ? "Đã lưu và bật email cảnh báo." : "Đã lưu; email cảnh báo đang tắt."
    );
  } catch (error) {
    setStatus(elements.alertStatus, error?.message || "Không lưu được cấu hình cảnh báo.", "error");
  } finally {
    setButtonsBusy([elements.alertSave, elements.alertTest], false);
  }
}

async function testAlertSettings() {
  setButtonsBusy([elements.alertSave, elements.alertTest], true);
  setStatus(elements.alertStatus, "Đang lưu cấu hình và gửi email thử...", "pending", true);
  try {
    await persistAlertSettings({ requireDelivery: true });
    const response = await sendRuntimeMessage({ type: "FINPILOT_ALERT_TEST" });
    if (!response?.ok || !response?.result?.sent) {
      throw new Error(response?.error || response?.result?.reason || "Webhook chưa xác nhận gửi email");
    }
    setStatus(elements.alertStatus, "Webhook đã xác nhận email thử.");
  } catch (error) {
    setStatus(elements.alertStatus, error?.message || "Không gửi được email thử.", "error");
  } finally {
    setButtonsBusy([elements.alertSave, elements.alertTest], false);
  }
}

function privacyEngine() {
  if (!globalThis.FinPilotPrivacyEngine) {
    throw new Error("Privacy engine chưa sẵn sàng");
  }
  return globalThis.FinPilotPrivacyEngine;
}

function backupEngine() {
  if (!globalThis.FinPilotStorageBackupEngine) {
    throw new Error("Backup engine chưa sẵn sàng");
  }
  return globalThis.FinPilotStorageBackupEngine;
}

function getConsentScopeMeta(scope) {
  if (scope === "ai") {
    return {
      checkbox: elements.consentAi,
      statusElement: elements.aiStatus,
      origins: [],
      permissionLabel: "dịch vụ AI",
      enabledText: "Đã cho phép gửi dữ liệu tới dịch vụ AI.",
      disabledText: "Đã tắt gửi dữ liệu tới dịch vụ AI."
    };
  }
  if (scope === "news") {
    return {
      checkbox: elements.consentNews,
      statusElement: elements.newsStatus,
      origins: OPTIONAL_ORIGINS.news,
      permissionLabel: "nguồn tin CafeF",
      enabledText: "Đã cho phép truy vấn CafeF.",
      disabledText: "Đã tắt truy vấn CafeF."
    };
  }
  if (scope === "email") {
    return {
      checkbox: elements.consentEmail,
      statusElement: elements.alertStatus,
      origins: OPTIONAL_ORIGINS.email,
      permissionLabel: "Google Apps Script",
      enabledText: "Đã cho phép gửi cảnh báo tới Google Apps Script.",
      disabledText: "Đã tắt quyền gửi cảnh báo tới Google Apps Script."
    };
  }
  throw new Error("Phạm vi quyền riêng tư không hợp lệ.");
}

async function readPrivacyConsent() {
  const engine = privacyEngine();
  const stored = await chrome.storage.local.get([PRIVACY_CONSENT_STORAGE_KEY]);
  return engine.normalizeConsent(stored?.[PRIVACY_CONSENT_STORAGE_KEY]);
}

function applyPrivacyConsentToDom(consent) {
  elements.consentAi.checked = Boolean(consent.ai);
  elements.consentNews.checked = Boolean(consent.news);
  elements.consentEmail.checked = Boolean(consent.email);
}

async function loadPrivacyConsent() {
  setConsentControlsBusy(true);
  const consent = await readPrivacyConsent();
  applyPrivacyConsentToDom(consent);
  setConsentControlsBusy(false);
  setStatus(
    elements.newsStatus,
    consent.news ? "Đang cho phép truy vấn CafeF." : "Đang chặn truy vấn CafeF.",
    consent.news ? "idle" : "pending",
    true
  );
  return consent;
}

async function saveConsentScope(scope) {
  const meta = getConsentScopeMeta(scope);
  if (meta.checkbox.disabled) return;
  const desiredValue = meta.checkbox.checked;
  setConsentControlsBusy(true);
  let persisted = null;
  try {
    // Request host access directly from the checkbox gesture, before storage I/O.
    if (desiredValue && meta.origins.length) {
      await requestOptionalOrigins(meta.origins, meta.permissionLabel);
    }
    persisted = await readPrivacyConsent();
    const nextConsent = privacyEngine().createConsent({
      ai: persisted.ai,
      news: persisted.news,
      email: persisted.email,
      [scope]: desiredValue
    });
    await chrome.storage.local.set({ [PRIVACY_CONSENT_STORAGE_KEY]: nextConsent });
    applyPrivacyConsentToDom(nextConsent);
    setStatus(meta.statusElement, desiredValue ? meta.enabledText : meta.disabledText);
    return nextConsent;
  } catch (error) {
    try {
      applyPrivacyConsentToDom(persisted || await readPrivacyConsent());
    } catch {
      meta.checkbox.checked = !desiredValue;
    }
    setStatus(
      meta.statusElement,
      error?.message || "Không lưu được lựa chọn quyền riêng tư.",
      "error"
    );
    return persisted;
  } finally {
    setConsentControlsBusy(false);
  }
}

async function exportSafeBackup() {
  setButtonsBusy([elements.dataExport, elements.dataImport, elements.dataClear], true);
  try {
    const engine = backupEngine();
    const stored = await chrome.storage.local.get(engine.DATA_KEYS);
    const backup = engine.buildBackup(stored, {
      extensionVersion: chrome.runtime.getManifest().version,
      createdAt: Date.now()
    });
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `finpilot-backup-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    const summary = engine.summarizeBackup(backup);
    setStatus(elements.dataStatus, `Đã xuất ${summary.setup_plans} setup, ${summary.setup_reviews} hậu kiểm và ${summary.alerts} cảnh báo.`);
  } catch (error) {
    setStatus(elements.dataStatus, error?.message || "Không xuất được backup.", "error");
  } finally {
    setButtonsBusy([elements.dataExport, elements.dataImport, elements.dataClear], false);
  }
}

function validateRestoredEntries(entries) {
  const validations = [
    ["finpilotSetupPlans", globalThis.FinPilotSetupPlanEngine?.normalizeSetupPlans],
    ["finpilotSetupReviews", globalThis.FinPilotSetupReviewEngine?.normalizeSetupReviews],
    ["finpilotSetupQualityRecords", globalThis.FinPilotSetupQualityEngine?.normalizeSetupQualityRecords]
  ];
  for (const [key, normalize] of validations) {
    if (!(key in entries)) continue;
    if (typeof normalize !== "function") {
      throw new Error(`Không nạp được validator cho ${key}.`);
    }
    const normalized = normalize(entries[key]);
    if (normalized.length !== entries[key].length) {
      throw new Error(`Backup có record không hợp lệ tại ${key}.`);
    }
    entries[key] = normalized;
  }
  if (entries.finpilotAlertSettings) {
    entries.finpilotAlertSettings = normalizeAlertSettings(entries.finpilotAlertSettings);
  }
  if (entries[PRIVACY_CONSENT_STORAGE_KEY]) {
    const normalizedConsent = privacyEngine().normalizeConsent(entries[PRIVACY_CONSENT_STORAGE_KEY]);
    if (normalizedConsent.updated_at === "1970-01-01T00:00:00.000Z") {
      throw new Error("Backup chứa lựa chọn quyền riêng tư không hợp lệ.");
    }
    entries[PRIVACY_CONSENT_STORAGE_KEY] = normalizedConsent;
  }
  return entries;
}

async function restoreBackupFile(file) {
  if (!file) return;
  setButtonsBusy([elements.dataExport, elements.dataImport, elements.dataClear], true);
  setStatus(elements.dataStatus, "Đang kiểm tra backup...", "pending", true);
  try {
    const engine = backupEngine();
    const parsed = JSON.parse(await file.text());
    const existing = await chrome.storage.local.get([ALERT_SETTINGS_STORAGE_KEY]);
    const entries = validateRestoredEntries(engine.buildRestoreEntries(parsed, existing));
    await chrome.storage.local.set(entries);
    await Promise.all([loadAlertSettings(), loadPrivacyConsent()]);
    const summary = engine.summarizeBackup(parsed);
    setStatus(elements.dataStatus, `Đã khôi phục ${summary.setup_plans} setup và ${summary.setup_reviews} hậu kiểm. Email vẫn tắt cho tới khi bạn bật lại.`);
  } catch (error) {
    setStatus(elements.dataStatus, error?.message || "Không khôi phục được backup.", "error", true);
  } finally {
    elements.dataFile.value = "";
    setButtonsBusy([elements.dataExport, elements.dataImport, elements.dataClear], false);
  }
}

async function clearAllFinPilotData() {
  const confirmed = window.confirm("Xóa toàn bộ dữ liệu, cấu hình và secret FinPilot trong profile này? Hành động này không thể hoàn tác nếu chưa có backup.");
  if (!confirmed) return;
  setButtonsBusy([elements.dataExport, elements.dataImport, elements.dataClear], true);
  try {
    const engine = backupEngine();
    await chrome.storage.local.remove([...engine.DATA_KEYS, ...engine.SECRET_KEYS, ...(engine.TRANSIENT_KEYS || [])]);
    if (chrome.storage.session?.remove) {
      await chrome.storage.session.remove(["finpilotDnseApiKey", "finpilotDnseApiSecret"]);
    }
    await Promise.all([loadAiState(), loadAlertSettings(), loadPrivacyConsent(), loadMarketDataSource()]);
    setStatus(elements.dataStatus, "Đã xóa toàn bộ dữ liệu FinPilot khỏi profile này.");
  } catch (error) {
    setStatus(elements.dataStatus, error?.message || "Không xóa được dữ liệu FinPilot.", "error", true);
  } finally {
    setButtonsBusy([elements.dataExport, elements.dataImport, elements.dataClear], false);
  }
}

// --- Experimental market data source (Phase 1: DNSE REST OHLC, opt-in only) ---
// Credentials live in chrome.storage.session (trusted contexts only, memory only).
// chrome.storage.local is readable by every content script, so it only keeps settings.
const DNSE_SESSION_KEYS = ["finpilotDnseApiKey", "finpilotDnseApiSecret"];

function marketDataEngine() {
  const engine = globalThis.FinPilotDnseMarketData;
  if (!engine) throw new Error("Thiếu thành phần cấu hình nguồn dữ liệu.");
  return engine;
}

function sessionStorage() {
  const area = chrome.storage.session;
  if (!area?.get) throw new Error("Trình duyệt chưa hỗ trợ chrome.storage.session.");
  return area;
}

async function readDnseSessionCredentials() {
  const area = sessionStorage();
  const stored = await area.get(DNSE_SESSION_KEYS);
  return {
    apiKey: String(stored?.finpilotDnseApiKey || "").trim(),
    apiSecret: String(stored?.finpilotDnseApiSecret || "").trim()
  };
}

/** Move credentials written by earlier builds (storage.local) into the session area. */
async function migrateLegacyDnseCredentials() {
  const legacy = await chrome.storage.local.get(DNSE_SESSION_KEYS);
  const key = String(legacy?.finpilotDnseApiKey || "").trim();
  const secret = String(legacy?.finpilotDnseApiSecret || "").trim();
  if (!key && !secret) return;
  if (key && secret) {
    await sessionStorage().set({ finpilotDnseApiKey: key, finpilotDnseApiSecret: secret });
  }
  await chrome.storage.local.remove(DNSE_SESSION_KEYS);
}

async function clearDnseCache() {
  await chrome.storage.local.remove(["finpilotDnseHistoryCache"]);
}

function setMarketDataBusy(busy) {
  setButtonsBusy([elements.dnseSave, elements.dnseClear, elements.dnseTest, elements.marketProvider, elements.dnseOptIn], busy);
}

async function loadMarketDataSource() {
  const engine = marketDataEngine();
  try {
    if (chrome.storage.session?.setAccessLevel) {
      await chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
    }
  } catch (_error) {
    // Older Chrome builds keep the default (trusted) access level.
  }
  await migrateLegacyDnseCredentials();
  const stored = await chrome.storage.local.get(["finpilotMarketDataSettings"]);
  const settings = engine.normalizeMarketDataSettings(stored.finpilotMarketDataSettings);
  const credentials = await readDnseSessionCredentials();
  elements.marketProvider.value = settings.provider;
  elements.dnseOptIn.checked = settings.dnseOptIn;
  const hasKey = Boolean(credentials.apiKey);
  const hasSecret = Boolean(credentials.apiSecret);
  elements.dnseApiKey.value = "";
  elements.dnseApiSecret.value = "";
  elements.dnseApiKey.placeholder = hasKey ? "Đã lưu (session) — nhập lại để thay" : "Chỉ nhập khi kiểm thử";
  elements.dnseApiSecret.placeholder = hasSecret ? "Đã lưu (session) — nhập lại để thay" : "Chỉ nhập khi kiểm thử";
  setStatus(
    elements.dnseStatus,
    settings.provider === "dnse" && hasKey && hasSecret
      ? "Nguồn hiện tại: DNSE (thử nghiệm). Key chỉ sống trong phiên trình duyệt này."
      : "Nguồn hiện tại: SSI iBoard (mặc định).",
    settings.provider === "dnse" ? "pending" : "idle",
    true
  );
}

async function saveMarketDataSource() {
  const engine = marketDataEngine();
  if (elements.dnseSave.disabled) return;
  setMarketDataBusy(true);
  try {
    const provider = elements.marketProvider.value === "dnse" ? "dnse" : "ssi";
    const optIn = elements.dnseOptIn.checked === true;
    if (provider === "dnse" && !optIn) {
      throw new Error("Bật ô xác nhận DNSE là bản thử nghiệm trước khi chọn nguồn DNSE.");
    }
    const existing = await readDnseSessionCredentials();
    const key = String(elements.dnseApiKey.value || "").trim() || existing.apiKey;
    const secret = String(elements.dnseApiSecret.value || "").trim() || existing.apiSecret;
    if (provider === "dnse" && !engine.isDnseConfigured({ apiKey: key, apiSecret: secret })) {
      throw new Error("Cần nhập đủ DNSE API key và API secret (tối thiểu 8 ký tự) trước khi bật DNSE.");
    }
    const settings = engine.normalizeMarketDataSettings({
      provider,
      dnseOptIn: optIn,
      dnseFallbackToSsi: true
    });
    const credentialsChanged = Boolean(elements.dnseApiKey.value || elements.dnseApiSecret.value);
    if (elements.dnseApiKey.value || elements.dnseApiSecret.value) {
      await sessionStorage().set({
        ...(elements.dnseApiKey.value ? { finpilotDnseApiKey: String(elements.dnseApiKey.value).trim() } : {}),
        ...(elements.dnseApiSecret.value ? { finpilotDnseApiSecret: String(elements.dnseApiSecret.value).trim() } : {})
      });
    }
    await chrome.storage.local.set({ finpilotMarketDataSettings: settings });
    await chrome.storage.local.remove(DNSE_SESSION_KEYS);
    if (credentialsChanged) await clearDnseCache();
    elements.dnseApiKey.value = "";
    elements.dnseApiSecret.value = "";
    await loadMarketDataSource();
    setStatus(
      elements.dnseStatus,
      settings.provider === "dnse"
        ? "Đã lưu. DNSE chỉ dùng cho lịch sử OHLC; lỗi sẽ tự quay về SSI."
        : "Đã lưu. Nguồn dữ liệu: SSI iBoard.",
      "pending"
    );
  } catch (error) {
    setStatus(elements.dnseStatus, error?.message || "Không lưu được cấu hình nguồn dữ liệu.", "error", true);
  } finally {
    setMarketDataBusy(false);
  }
}

async function clearDnseCredentials() {
  if (elements.dnseClear.disabled) return;
  setMarketDataBusy(true);
  try {
    const area = sessionStorage();
    await area.remove(DNSE_SESSION_KEYS);
    await chrome.storage.local.remove(DNSE_SESSION_KEYS);
    await clearDnseCache();
    const engine = marketDataEngine();
    const stored = await chrome.storage.local.get(["finpilotMarketDataSettings"]);
    const settings = engine.normalizeMarketDataSettings(stored.finpilotMarketDataSettings);
    await chrome.storage.local.set({
      finpilotMarketDataSettings: engine.normalizeMarketDataSettings({
        provider: "ssi",
        dnseOptIn: settings.dnseOptIn,
        dnseFallbackToSsi: true
      })
    });
    await loadMarketDataSource();
    setStatus(elements.dnseStatus, "Đã xoá key DNSE và quay lại nguồn SSI.");
  } catch (error) {
    setStatus(elements.dnseStatus, error?.message || "Không xoá được key DNSE.", "error", true);
  } finally {
    setMarketDataBusy(false);
  }
}

async function testDnseConnectionFromOptions() {
  if (elements.dnseTest.disabled) return;
  elements.dnseTest.disabled = true;
  setStatus(elements.dnseStatus, "Đang kiểm tra kết nối DNSE…", "pending", true);
  try {
    const response = await chrome.runtime.sendMessage({ type: "FINPILOT_DNSE_TEST" });
    if (!response?.ok) throw new Error(response?.error || "Không kiểm tra được kết nối DNSE.");
    const result = response.result || {};
    if (result.ok) {
      setStatus(
        elements.dnseStatus,
        `Kết nối DNSE OK · ${result.latency_ms} ms · ${result.bars} nến · lệch đồng hồ ${result.clock_skew_ms ?? "?"} ms.`,
        "pending"
      );
    } else {
      setStatus(elements.dnseStatus, `${result.message || "DNSE từ chối"} (${result.code || "unknown"})`, "error", true);
    }
  } catch (error) {
    setStatus(elements.dnseStatus, error?.message || "Không kiểm tra được kết nối DNSE.", "error", true);
  } finally {
    elements.dnseTest.disabled = false;
  }
}

elements.aiSave.addEventListener("click", () => void saveAndTestAiKey());
elements.aiTest.addEventListener("click", () => void testExistingAiKey());
elements.aiClear.addEventListener("click", () => void clearAiKey());
elements.alertSave.addEventListener("click", () => void saveAlertSettings());
elements.alertTest.addEventListener("click", () => void testAlertSettings());
elements.consentAi.addEventListener("change", () => void saveConsentScope("ai"));
elements.consentNews.addEventListener("change", () => void saveConsentScope("news"));
elements.consentEmail.addEventListener("change", () => void saveConsentScope("email"));
elements.dataExport.addEventListener("click", () => void exportSafeBackup());
elements.dataImport.addEventListener("click", () => elements.dataFile.click());
elements.dataFile.addEventListener("change", () => void restoreBackupFile(elements.dataFile.files?.[0]));
elements.dataClear.addEventListener("click", () => void clearAllFinPilotData());
elements.dnseSave.addEventListener("click", () => void saveMarketDataSource());
elements.dnseClear.addEventListener("click", () => void clearDnseCredentials());
elements.dnseTest.addEventListener("click", () => void testDnseConnectionFromOptions());

Promise.all([loadAiState(), loadAlertSettings(), loadPrivacyConsent(), loadMarketDataSource()]).catch((error) => {
  setStatus(elements.aiStatus, error?.message || "Không đọc được cấu hình extension.", "error", true);
  setStatus(elements.newsStatus, error?.message || "Không đọc được lựa chọn quyền riêng tư.", "error", true);
  setStatus(elements.alertStatus, error?.message || "Không đọc được cấu hình extension.", "error", true);
  setStatus(elements.dnseStatus, error?.message || "Không đọc được cấu hình nguồn dữ liệu.", "error", true);
});
