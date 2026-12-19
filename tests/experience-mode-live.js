const fs = require("fs");

const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";
const SCREENSHOT_PATH = process.env.FINPILOT_MODE_SCREENSHOT || "C:\\Temp\\finpilot-pro-mode-e2e.png";
const ROOT_SELECTOR = '#finpilot-extension-root[data-build-version="0.13.2"]';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
      return;
    }
    if (message.method === "Runtime.executionContextCreated") {
      contexts.push(message.params.context);
      return;
    }
    if (message.method === "Runtime.executionContextDestroyed") {
      const index = contexts.findIndex((context) => context.id === message.params.executionContextId);
      if (index >= 0) contexts.splice(index, 1);
      return;
    }
    if (message.method === "Runtime.executionContextsCleared") {
      contexts.length = 0;
    }
  };

  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  return {
    contexts,
    send(method, params = {}) {
      const callId = ++id;
      ws.send(JSON.stringify({ id: callId, method, params }));
      return new Promise((resolve, reject) => pending.set(callId, { resolve, reject }));
    },
    close() {
      ws.close();
    }
  };
}

async function evaluate(client, expression, contextId) {
  const response = await client.send("Runtime.evaluate", {
    expression,
    contextId,
    awaitPromise: true,
    returnByValue: true
  });
  if (response.result?.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.text || "Runtime.evaluate failed");
  }
  return response.result?.result?.value;
}

async function findExtensionContext(client, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const contextId of [...new Set(client.contexts.map((context) => context.id))]) {
      try {
        const ready = await evaluate(client, `Boolean(
          document.querySelector(${JSON.stringify(ROOT_SELECTOR)})
          && globalThis.chrome?.storage?.local
        )`, contextId);
        if (ready) return contextId;
      } catch (_error) {
        // Old execution contexts can remain listed briefly after reload.
      }
    }
    await sleep(250);
  }
  throw new Error("FinPilot extension context was not ready");
}

async function trustedClick(client, contextId, selector) {
  const point = await evaluate(client, `(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element || element.disabled) return null;
    element.scrollIntoView({ block: 'center', inline: 'center' });
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`, contextId);
  if (!point) return false;
  await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 });
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1 });
  return true;
}

async function switchMode(client, contextId, mode) {
  const prepared = await evaluate(client, `(async () => {
    const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
    if (root.querySelector('.fp-chat-panel')?.classList.contains('fp-hidden')) {
      root.querySelector('.fp-launcher')?.click();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!root.querySelector('.fp-panel-menu')) {
      root.querySelector('.fp-chat-menu-toggle')?.click();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    root.querySelector('.fp-chat-menu-item[data-view="settings"]')?.click();
    await new Promise((resolve) => setTimeout(resolve, 120));
    const button = root.querySelector('.fp-chat-mode[data-mode="${mode}"]');
    if (!button) return { ready: false, reason: 'mode_button_missing' };
    return { ready: true };
  })()`, contextId);
  if (!prepared?.ready || !await trustedClick(client, contextId, `.fp-chat-mode[data-mode="${mode}"]`)) {
    return prepared?.ready ? { ready: false, reason: "trusted_click_failed" } : prepared;
  }
  return evaluate(client, `(async () => {
    const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const stored = await chrome.storage.local.get(['finpilotExperienceMode']);
      const expected = ${JSON.stringify(mode)};
      const title = root.querySelector('.fp-chat-title')?.textContent?.trim() || '';
      const active = root.querySelector('.fp-chat-mode.fp-active')?.dataset?.mode || '';
      if (stored.finpilotExperienceMode === expected && root.dataset.experienceMode === expected && active === expected) {
        return { ready: true, stored: stored.finpilotExperienceMode, rootMode: root.dataset.experienceMode, active, title };
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return { ready: false, reason: 'mode_not_synchronized', rootMode: root.dataset.experienceMode };
  })()`, contextId);
}

async function inspectPlanCapabilities(client, contextId) {
  return evaluate(client, `(async () => {
    const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
    if (!root.querySelector('.fp-panel-menu')) {
      root.querySelector('.fp-chat-menu-toggle')?.click();
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    root.querySelector('.fp-chat-menu-item[data-view="plans"]')?.click();
    await new Promise((resolve) => setTimeout(resolve, 150));
    return {
      mode: root.dataset.experienceMode || '',
      hasProGate: Boolean(root.querySelector('.fp-pro-feature-gate')),
      hasQualityLab: Boolean(root.querySelector('.fp-setup-quality-lab')),
      hasQualityExport: Boolean(root.querySelector('.fp-setup-quality-export'))
    };
  })()`, contextId);
}

async function main() {
  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const target = targets.find((item) => item.type === "page" && item.url === "https://iboard.ssi.com.vn/");
  if (!target) throw new Error("No iBoard page target found");

  const client = await connect(target.webSocketDebuggerUrl);
  let contextId = null;
  let modeBackup = null;
  try {
    await client.send("Runtime.enable");
    await client.send("Page.enable");
    contextId = await findExtensionContext(client);
    modeBackup = await evaluate(client, `(async () => {
      const stored = await chrome.storage.local.get(['finpilotExperienceMode']);
      return {
        present: Object.prototype.hasOwnProperty.call(stored, 'finpilotExperienceMode'),
        value: stored.finpilotExperienceMode
      };
    })()`, contextId);

    const pro = await switchMode(client, contextId, "advanced");
    if (!pro?.ready || pro.title !== "FinPilot Pro") {
      throw new Error(`Could not switch to Pro mode: ${JSON.stringify(pro)}`);
    }
    const proCapabilities = await inspectPlanCapabilities(client, contextId);
    if (proCapabilities.hasProGate || !proCapabilities.hasQualityLab || !proCapabilities.hasQualityExport) {
      throw new Error(`Pro capabilities are not visible: ${JSON.stringify(proCapabilities)}`);
    }

    const screenshot = await client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(SCREENSHOT_PATH, Buffer.from(screenshot.result.data, "base64"));

    await client.send("Page.reload", { ignoreCache: true });
    await sleep(5000);
    contextId = await findExtensionContext(client);
    const persisted = await evaluate(client, `(async () => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const stored = await chrome.storage.local.get(['finpilotExperienceMode']);
      if (root.querySelector('.fp-chat-panel')?.classList.contains('fp-hidden')) root.querySelector('.fp-launcher')?.click();
      await new Promise((resolve) => setTimeout(resolve, 120));
      return {
        stored: stored.finpilotExperienceMode || '',
        rootMode: root.dataset.experienceMode || '',
        title: root.querySelector('.fp-chat-title')?.textContent?.trim() || ''
      };
    })()`, contextId);
    if (persisted.stored !== "advanced" || persisted.rootMode !== "advanced" || persisted.title !== "FinPilot Pro") {
      throw new Error(`Pro mode did not survive reload: ${JSON.stringify(persisted)}`);
    }

    const restored = await switchMode(client, contextId, "f0");
    if (!restored?.ready || restored.title !== "FinPilot F0") {
      throw new Error(`Could not restore F0 mode: ${JSON.stringify(restored)}`);
    }
    const f0Capabilities = await inspectPlanCapabilities(client, contextId);
    if (!f0Capabilities.hasProGate || f0Capabilities.hasQualityLab || f0Capabilities.hasQualityExport) {
      throw new Error(`F0 exposed Pro capabilities: ${JSON.stringify(f0Capabilities)}`);
    }

    console.log(JSON.stringify({
      ok: true,
      pro,
      proCapabilities,
      persisted,
      restored,
      f0Capabilities,
      screenshot: SCREENSHOT_PATH
    }, null, 2));
  } finally {
    if (contextId && modeBackup) {
      try {
        await evaluate(client, `(async () => {
          const backup = ${JSON.stringify(modeBackup)};
          await chrome.storage.local.remove(['finpilotExperienceMode']);
          if (backup.present) {
            await chrome.storage.local.set({ finpilotExperienceMode: backup.value });
          }
          return true;
        })()`, contextId);
      } catch (_error) {
        // The temporary profile is removed after the E2E run.
      }
    }
    client.close();
    await sleep(80);
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
