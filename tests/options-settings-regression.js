"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const privacyEngine = require("../privacy-engine.js");
const radarEngine = require("../radar-engine.js");
const storageBackupEngine = require("../storage-backup-engine.js");

const root = path.resolve(__dirname, "..");
const optionsSource = fs.readFileSync(path.join(root, "options.js"), "utf8");

function createElement(id) {
  const listeners = new Map();
  return {
    id,
    value: "",
    checked: false,
    disabled: false,
    placeholder: "",
    textContent: "",
    dataset: {},
    files: [],
    addEventListener(type, listener) {
      if (!listeners.has(type)) {
        listeners.set(type, []);
      }
      listeners.get(type).push(listener);
    },
    async dispatch(type) {
      const registered = listeners.get(type) || [];
      for (const listener of registered) {
        await listener({ target: this });
      }
    },
    click() {}
  };
}

async function flushMicrotasks() {
  for (let index = 0; index < 8; index += 1) {
    await Promise.resolve();
  }
}

(async () => {
  const elementMap = new Map();
  const getElementById = (id) => {
    if (!elementMap.has(id)) {
      elementMap.set(id, createElement(id));
    }
    return elementMap.get(id);
  };

  const storageData = {};
  const setCalls = [];
  const permissionRequests = [];
  let nextPermissionResult = true;

  const context = vm.createContext({
    console,
    Date,
    Error,
    Number,
    Object,
    Promise,
    Set,
    String,
    WeakMap,
    Blob: class {},
    URL: {
      createObjectURL: () => "blob:finpilot",
      revokeObjectURL() {}
    },
    window: {
      setTimeout: () => 1,
      clearTimeout() {},
      confirm: () => false
    },
    document: {
      getElementById,
      createElement: () => createElement("anchor")
    },
    chrome: {
      runtime: {
        lastError: null,
        getManifest: () => ({ version: "0.13.2" }),
        sendMessage: (_msg, callback) => callback({ ok: true })
      },
      permissions: {
        request: async (request) => {
          permissionRequests.push(JSON.parse(JSON.stringify(request)));
          if (typeof nextPermissionResult === "function") {
            return nextPermissionResult(request);
          }
          return nextPermissionResult;
        }
      },
      storage: {
        local: {
          get: async (keys) => {
            const list = Array.isArray(keys) ? keys : [keys];
            const out = {};
            for (const key of list) {
              if (Object.prototype.hasOwnProperty.call(storageData, key)) {
                out[key] = JSON.parse(JSON.stringify(storageData[key]));
              }
            }
            return out;
          },
          set: async (entries) => {
            setCalls.push(JSON.parse(JSON.stringify(entries)));
            Object.assign(storageData, JSON.parse(JSON.stringify(entries)));
          },
          remove: async (keys) => {
            const list = Array.isArray(keys) ? keys : [keys];
            for (const key of list) {
              delete storageData[key];
            }
          }
        }
      }
    }
  });
  context.globalThis = context;
  context.FinPilotPrivacyEngine = privacyEngine;
  context.FinPilotRadarEngine = radarEngine;
  context.FinPilotStorageBackupEngine = storageBackupEngine;

  new vm.Script(`${optionsSource}\nglobalThis.__testSaveConsentScope = saveConsentScope;`).runInContext(context);
  await flushMicrotasks();

  const consentAi = getElementById("consent-ai");
  const consentNews = getElementById("consent-news");
  const consentEmail = getElementById("consent-email");
  const aiStatus = getElementById("ai-status");
  const newsStatus = getElementById("news-status");
  const alertStatus = getElementById("alert-status");

  assert.strictEqual(consentAi.checked, false, "default AI consent must be unchecked");
  assert.strictEqual(consentNews.checked, false, "default news consent must be unchecked");
  assert.strictEqual(consentEmail.checked, false, "default email consent must be unchecked");

  // 1. Successful AI consent save (no optional host permission prompt required)
  consentAi.checked = true;
  await context.__testSaveConsentScope("ai");
  assert.strictEqual(permissionRequests.length, 0, "AI consent should not request optional origins");
  assert.strictEqual(setCalls.length, 1, "AI consent must write storage once");
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.ai, true);
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.news, false);
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.email, false);
  assert.strictEqual(aiStatus.dataset.state, "idle");
  assert.match(aiStatus.textContent, /dịch vụ AI/);

  // 2. Successful news consent save requests only CafeF origin and preserves AI consent
  nextPermissionResult = true;
  consentNews.checked = true;
  await context.__testSaveConsentScope("news");
  assert.strictEqual(permissionRequests.length, 1, "news consent must request optional origin");
  assert.deepStrictEqual(permissionRequests[0], { origins: ["https://cafef.vn/*"] });
  assert.strictEqual(setCalls.length, 2, "news consent must persist to storage");
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.ai, true, "AI consent must be preserved");
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.news, true, "news consent must be enabled");
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.email, false, "email consent must stay false");
  assert.strictEqual(newsStatus.dataset.state, "idle");
  assert.match(newsStatus.textContent, /CafeF/);

  // 3. Denied permission on email consent rolls checkbox back, does not write storage, and preserves other scopes
  nextPermissionResult = false;
  consentEmail.checked = true;
  await context.__testSaveConsentScope("email");
  assert.strictEqual(permissionRequests.length, 2, "email consent must request Google Apps Script origins");
  assert.deepStrictEqual(permissionRequests[1], {
    origins: ["https://script.google.com/*", "https://script.googleusercontent.com/*"]
  });
  assert.strictEqual(setCalls.length, 2, "denied permission must not write consent to storage");
  assert.strictEqual(consentEmail.checked, false, "denied email consent checkbox must roll back to false");
  assert.strictEqual(consentAi.checked, true, "AI checkbox must remain checked");
  assert.strictEqual(consentNews.checked, true, "news checkbox must remain checked");
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.ai, true);
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.news, true);
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.email, false);
  assert.strictEqual(alertStatus.dataset.state, "error");
  assert.match(alertStatus.textContent, /Google Apps Script/);

  // 4. Disabling news consent does not request permissions and preserves AI consent
  consentNews.checked = false;
  await context.__testSaveConsentScope("news");
  assert.strictEqual(permissionRequests.length, 2, "disabling news consent must not request origins");
  assert.strictEqual(setCalls.length, 3, "disabling news consent must persist");
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.ai, true, "AI consent must remain true");
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.news, false, "news consent must be false");
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.email, false, "email consent must remain false");

  // Host access must be requested synchronously from the gesture; controls block overlapping edits.
  let resolveGate;
  nextPermissionResult = () => new Promise((resolve) => {
    resolveGate = resolve;
  });
  consentNews.checked = true;
  const requestsBefore = permissionRequests.length;
  const firstWrite = context.__testSaveConsentScope("news");
  assert.strictEqual(permissionRequests.length, requestsBefore + 1, "permission request must run before yielding to storage or a queue");
  assert.strictEqual(consentAi.disabled, true, "AI checkbox must be disabled during write");
  assert.strictEqual(consentNews.disabled, true, "news checkbox must be disabled during write");
  assert.strictEqual(consentEmail.disabled, true, "email checkbox must be disabled during write");
  consentAi.checked = false;
  const secondWrite = context.__testSaveConsentScope("ai");
  resolveGate(true);
  await Promise.all([firstWrite, secondWrite]);
  assert.strictEqual(consentAi.disabled, false, "AI checkbox must be re-enabled after write");
  assert.strictEqual(consentNews.disabled, false, "news checkbox must be re-enabled after write");
  assert.strictEqual(consentEmail.disabled, false, "email checkbox must be re-enabled after write");
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.news, true, "news write must persist");
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.ai, true, "disabled control must not start an overlapping write");
  assert.strictEqual(storageData.finpilotPrivacyConsentV1.email, false);

  console.log("options settings regression passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
