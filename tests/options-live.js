const fs = require("fs");

const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";
const EXTENSION_ID = String(process.env.FINPILOT_EXTENSION_ID || "").trim();
const SCREENSHOT_PATH = process.env.FINPILOT_OPTIONS_SCREENSHOT || "C:\\Temp\\finpilot-options-live.png";
const ALERT_SETTINGS_STORAGE_KEY = "finpilotAlertSettings";

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const contexts = [];
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message || "CDP command failed"));
      else resolve(message);
    } else if (message.method === "Runtime.executionContextCreated") {
      contexts.push(message.params.context);
    } else if (message.method === "Runtime.executionContextDestroyed") {
      const index = contexts.findIndex((context) => context.id === message.params.executionContextId);
      if (index >= 0) contexts.splice(index, 1);
    } else if (message.method === "Runtime.executionContextsCleared") {
      contexts.length = 0;
    }
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  return {
    send(method, params = {}) {
      const callId = ++id;
      ws.send(JSON.stringify({ id: callId, method, params }));
      return new Promise((resolve, reject) => pending.set(callId, { resolve, reject }));
    },
    close() {
      ws.close();
    },
    contexts
  };
}

async function evaluate(client, expression, contextId) {
  const response = await client.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    ...(contextId ? { contextId } : {})
  });
  if (response.result?.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.text || "Runtime.evaluate failed");
  }
  return response.result?.result?.value;
}

async function dispatchTrustedClick(client, point) {
  await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
  await client.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1
  });
  await client.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1
  });
}

async function openOptionsFromIboard(targets) {
  const page = targets.find((target) => target.type === "page" && target.url.includes("iboard.ssi.com.vn"));
  if (!page) return false;
  const client = await connect(page.webSocketDebuggerUrl);
  try {
    await client.send("Runtime.enable");
    await new Promise((resolve) => setTimeout(resolve, 300));
    for (const context of client.contexts) {
      try {
        const extensionId = await evaluate(client, `(() => {
          if (!globalThis.chrome?.runtime?.id || !globalThis.chrome?.storage?.local) return '';
          return chrome.runtime.id;
        })()`, context.id);
        if (/^[a-p]{32}$/.test(extensionId || "")) {
          const optionsUrl = `chrome-extension://${extensionId}/options.html`;
          const response = await fetch(`${CDP_URL}/json/new?${encodeURIComponent(optionsUrl)}`, { method: "PUT" });
          if (!response.ok) throw new Error(`Could not open options target (${response.status})`);
          return true;
        }
      } catch (_error) {
        // Ignore page and transient frame contexts without extension APIs.
      }
    }
    return false;
  } finally {
    client.close();
  }
}

async function waitForOptionsTarget() {
  const deadline = Date.now() + 15000;
  const expectedUrl = EXTENSION_ID ? `chrome-extension://${EXTENSION_ID}/options.html` : "";
  let openRequested = false;
  while (Date.now() < deadline) {
    const targets = await (await fetch(`${CDP_URL}/json`)).json();
    const page = targets.find((target) => target.type === "page" && (
      expectedUrl ? target.url === expectedUrl : target.url.startsWith("chrome-extension://") && target.url.endsWith("/options.html")
    ));
    if (page) return page;
    if (!openRequested) {
      openRequested = await openOptionsFromIboard(targets);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Không tìm thấy trang FinPilot Options trên CDP");
}

async function main() {
  const page = await waitForOptionsTarget();
  const client = await connect(page.webSocketDebuggerUrl);
  let settingsBackup;
  try {
    await client.send("Runtime.enable");
    await client.send("Page.enable");
    settingsBackup = await evaluate(client, `(async () => {
      const stored = await chrome.storage.local.get([${JSON.stringify(ALERT_SETTINGS_STORAGE_KEY)}]);
      return {
        present: Object.prototype.hasOwnProperty.call(stored, ${JSON.stringify(ALERT_SETTINGS_STORAGE_KEY)}),
        value: stored[${JSON.stringify(ALERT_SETTINGS_STORAGE_KEY)}]
      };
    })()`);

    const initial = await evaluate(client, `(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline && !document.querySelector('#ai-status')?.textContent?.trim()) {
        await sleep(100);
      }
      const values = ['api-key', 'alert-secret'].map((id) => document.getElementById(id)?.value || '');
      const saveButton = document.getElementById('alert-save');
      saveButton?.scrollIntoView({ block: 'center', inline: 'center' });
      await sleep(80);
      const rect = saveButton?.getBoundingClientRect();
      return {
        title: document.querySelector('h1')?.textContent?.trim() || '',
        aiStatus: document.getElementById('ai-status')?.textContent?.trim() || '',
        newsStatus: document.getElementById('news-status')?.textContent?.trim() || '',
        alertStatus: document.getElementById('alert-status')?.textContent?.trim() || '',
        secretValuesEmpty: values.every((value) => !value),
        hasAiControls: ['consent-ai', 'api-key', 'ai-save', 'ai-test', 'ai-clear'].every((id) => Boolean(document.getElementById(id))),
        hasNewsConsentControls: ['consent-news', 'news-status'].every((id) => Boolean(document.getElementById(id))),
        hasRemovedBudgetControls: ['ai-budget-requests', 'ai-budget-tokens', 'ai-budget-save', 'ai-usage-refresh', 'ai-usage-status'].some((id) => Boolean(document.getElementById(id))),
        hasRemovedStandalonePrivacyControls: ['privacy-title', 'consent-save', 'consent-status'].some((id) => Boolean(document.getElementById(id))),
        hasAlertControls: ['alert-enabled', 'consent-email', 'alert-watchlist', 'alert-mode', 'alert-email', 'alert-secret', 'alert-webhook', 'alert-save', 'alert-test'].every((id) => Boolean(document.getElementById(id))),
        hasBackupControls: ['backup-title', 'data-export', 'data-import', 'data-clear'].every((id) => Boolean(document.getElementById(id))),
        savePoint: rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null
      };
    })()`);
    if (!initial.savePoint) throw new Error("Không tìm thấy nút lưu cấu hình cảnh báo");

    await evaluate(client, `(() => {
      const setValue = (id, value) => {
        const element = document.getElementById(id);
        element.value = value;
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
      };
      document.getElementById('alert-enabled').checked = true;
      setValue('alert-watchlist', 'FPT');
      setValue('alert-email', 'finpilot-test@example.com');
      setValue('alert-secret', 'temporary-secret');
      setValue('alert-webhook', 'https://example.com/exec');
      return true;
    })()`);
    await dispatchTrustedClick(client, initial.savePoint);

    const validation = await evaluate(client, `(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const text = document.getElementById('alert-status')?.textContent?.trim() || '';
        if (text.includes('Google Apps Script')) {
          return {
            status: text,
            state: document.getElementById('alert-status')?.dataset?.state || ''
          };
        }
        await sleep(100);
      }
      return { status: document.getElementById('alert-status')?.textContent?.trim() || '', state: '' };
    })()`);

    const storedAfter = await evaluate(client, `(async () => {
      const stored = await chrome.storage.local.get([${JSON.stringify(ALERT_SETTINGS_STORAGE_KEY)}]);
      return {
        present: Object.prototype.hasOwnProperty.call(stored, ${JSON.stringify(ALERT_SETTINGS_STORAGE_KEY)}),
        value: stored[${JSON.stringify(ALERT_SETTINGS_STORAGE_KEY)}]
      };
    })()`);
    validation.storageUnchanged = storedAfter.present === settingsBackup.present
      && JSON.stringify(storedAfter.value) === JSON.stringify(settingsBackup.value);

    const screenshot = await client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    fs.writeFileSync(SCREENSHOT_PATH, Buffer.from(screenshot.result.data, "base64"));

    if (
      initial.title !== "Cài đặt FinPilot"
      || !initial.hasAiControls
      || !initial.hasNewsConsentControls
      || initial.hasRemovedBudgetControls
      || initial.hasRemovedStandalonePrivacyControls
      || !initial.hasAlertControls
      || !initial.hasBackupControls
      || !initial.secretValuesEmpty
      || !validation.status.includes("Google Apps Script")
      || validation.state !== "error"
      || !validation.storageUnchanged
    ) {
      throw new Error(JSON.stringify({ initial, validation }));
    }
    console.log(JSON.stringify({ ok: true, initial, validation, screenshot: SCREENSHOT_PATH }, null, 2));
  } finally {
    if (settingsBackup) {
      try {
        await evaluate(client, `(async () => {
          const backup = ${JSON.stringify(settingsBackup)};
          if (backup.present) {
            await chrome.storage.local.set({ [${JSON.stringify(ALERT_SETTINGS_STORAGE_KEY)}]: backup.value });
          } else {
            await chrome.storage.local.remove([${JSON.stringify(ALERT_SETTINGS_STORAGE_KEY)}]);
          }
          return true;
        })()`);
      } catch (_error) {
        // The caller should still use a temporary E2E profile.
      }
    }
    try {
      await client.send("Page.close");
    } catch (_error) {
      // The options target may already be closing after a failed assertion.
    }
    client.close();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
