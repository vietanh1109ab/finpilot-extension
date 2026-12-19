"use strict";
// Resets the page state between live E2E flows so one flow cannot poison the next.
// Runs against a disposable Brave profile over CDP; never touches the user's browser.
const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";
const ROOT_SELECTOR = '#finpilot-extension-root[data-build-version="0.13.2"]';

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message || "CDP command failed"));
    else resolve(message);
  };
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  return {
    send(method, params = {}) {
      const callId = ++id;
      ws.send(JSON.stringify({ id: callId, method, params }));
      return new Promise((resolve, reject) => pending.set(callId, { resolve, reject }));
    },
    close() { ws.close(); }
  };
}

async function evaluate(client, expression) {
  const response = await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (response.result?.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.text || "Runtime.evaluate failed");
  }
  return response.result?.result?.value;
}

async function main() {
  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const page = targets.find((target) => target.type === "page" && target.url.includes("iboard.ssi.com.vn"));
  if (!page) throw new Error(`Không tìm thấy tab iBoard trên CDP ${CDP_URL}`);

  const client = await connect(page.webSocketDebuggerUrl);
  const startedAt = Date.now();
  try {
    await client.send("Runtime.enable");
    await client.send("Page.bringToFront");
    const result = await evaluate(client, `(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const rootFor = () => document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      for (let index = 0; index < 100 && !rootFor(); index += 1) await sleep(200);
      const root = rootFor();
      if (!root) return { ok: false, reason: "extension_root_missing" };
      const actions = [];

      const widgetClose = root.querySelector(".fp-widget-close");
      if (widgetClose) { widgetClose.click(); actions.push("widget_closed"); await sleep(150); }

      const panel = root.querySelector(".fp-chat-panel");
      if (panel && !panel.classList.contains("fp-hidden")) {
        root.querySelector(".fp-chat-close")?.click();
        actions.push("panel_closed");
        await sleep(150);
      }

      const layer = root.querySelector(".fp-onboarding-layer");
      if (layer && !layer.classList.contains("fp-hidden")) {
        const dismiss = root.querySelector(".fp-onboarding-skip") || root.querySelector(".fp-onboarding-close");
        dismiss?.click();
        actions.push("onboarding_dismissed");
        await sleep(200);
      }

      const onboardingOpen = Boolean(layer && !layer.classList.contains("fp-hidden"));
      return {
        ok: !onboardingOpen,
        actions,
        launcher: Boolean(root.querySelector(".fp-launcher")),
        panelOpen: Boolean(panel && !panel.classList.contains("fp-hidden")),
        onboardingOpen
      };
    })()`);
    console.log(JSON.stringify({ ...result, elapsedMs: Date.now() - startedAt }));
    if (!result?.ok) process.exitCode = 1;
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
