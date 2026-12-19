"use strict";

/**
 * Live check for the Phase 1 DNSE adapter, on a disposable Brave profile.
 *
 * It opts the profile into DNSE with intentionally invalid credentials, then loads a
 * chart in the analysis workspace and expects the UI to keep working on SSI and to say
 * that it fell back. This proves the default user path survives a broken DNSE config
 * without touching the SSI-only flows.
 */

const assert = require("assert");
const fs = require("fs");

const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";
const ROOT_SELECTOR = '#finpilot-extension-root[data-build-version="0.13.2"]';
const EVIDENCE_PATH = process.env.FINPILOT_DNSE_FALLBACK_EVIDENCE || "C:\\Temp\\finpilot-dnse-fallback-live.json";

async function connect(wsUrl) {
  const socket = new WebSocket(wsUrl);
  let seq = 0;
  const pending = new Map();
  socket.onmessage = (event) => {
    const data = JSON.parse(event.data);
    const task = pending.get(data.id);
    if (!task) return;
    pending.delete(data.id);
    data.error ? task.reject(new Error(data.error.message)) : task.resolve(data.result);
  };
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  return {
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    close() { socket.close(); }
  };
}

async function evaluate(client, expression) {
  const response = await client.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  return response.result?.value;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(client, expression, timeout = 40000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (await evaluate(client, expression)) return true;
    await pause(200);
  }
  return false;
}

async function click(client, selector) {
  const point = await evaluate(client, `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el || el.disabled) throw new Error("Control unavailable: " + ${JSON.stringify(selector)});
    el.scrollIntoView({ block: "center" });
    const rect = el.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
  await pause(200);
}

async function main() {
  if (process.env.FINPILOT_E2E_TEMP_PROFILE !== "1") {
    throw new Error("DNSE fallback live test only runs on a disposable profile");
  }
  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const extension = targets.find((entry) => entry.url.startsWith("chrome-extension://"));
  if (!extension) throw new Error("FinPilot extension target not found");
  const origin = extension.url.match(/^chrome-extension:\/\/[a-p]{32}/)?.[0];
  if (!origin) throw new Error("Invalid extension origin");

  const page = await (await fetch(`${CDP_URL}/json/new?${encodeURIComponent(`${origin}/workspace.html?symbol=FPT`)}`, { method: "PUT" })).json();
  const client = await connect(page.webSocketDebuggerUrl);
  const result = { ok: false };
  try {
    await client.send("Runtime.enable");
    await client.send("Page.enable");
    await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    assert(await waitFor(client, `Boolean(globalThis.chrome?.runtime?.id && document.getElementById("chart-title"))`), "extension context not ready");

    // Opt in with credentials that cannot pass DNSE HMAC auth (wrong secret).
    // Credentials go to chrome.storage.session (trusted contexts only).
    const configured = await evaluate(client, `(async () => {
      await chrome.storage.local.set({
        finpilotMarketDataSettings: {
          schema_version: "finpilot-market-data-settings-v1",
          provider: "dnse",
          dnseOptIn: true,
          dnseFallbackToSsi: true
        }
      });
      await chrome.storage.session.set({
        finpilotDnseApiKey: "live-test-invalid-key-0001",
        finpilotDnseApiSecret: "live-test-invalid-secret-0001"
      });
      const stored = await chrome.storage.local.get(["finpilotMarketDataSettings"]);
      const secrets = await chrome.storage.local.get(["finpilotDnseApiKey", "finpilotDnseApiSecret"]);
      return {
        settings: stored.finpilotMarketDataSettings,
        localCredentialKeys: Object.keys(secrets)
      };
    })()`);
    result.configured = configured;
    assert.strictEqual(configured?.settings?.provider, "dnse");
    assert.deepStrictEqual(configured.localCredentialKeys, [], "credentials must not sit in chrome.storage.local");

    await evaluate(client, `document.getElementById("symbol").value = "FPT"; document.getElementById("history-date").value = document.getElementById("history-date").value || "";`);
    await click(client, "#load-button");
    const loaded = await waitFor(client, `(() => {
      const title = document.getElementById("chart-title")?.textContent || "";
      const source = document.getElementById("source-status")?.textContent || "";
      return title.includes("FPT ·") && source.startsWith("SSI");
    })()`, 45000);
    result.loaded = loaded;
    assert(loaded, "chart did not load from SSI while DNSE was failing");

    result.sourceStatus = await evaluate(client, `document.getElementById("source-status").textContent`);
    result.statusText = await evaluate(client, `document.getElementById("status").textContent`);
    result.chartTitle = await evaluate(client, `document.getElementById("chart-title").textContent`);
    result.barsInForm = await evaluate(client, `Number(document.getElementById("range-end").value)`);
    result.dnseCacheKeys = await evaluate(client, `(async () => {
      const stored = await chrome.storage.local.get(["finpilotDnseHistoryCache"]);
      return stored.finpilotDnseHistoryCache ? Object.keys(stored.finpilotDnseHistoryCache) : [];
    })()`);

    assert(result.sourceStatus.startsWith("SSI"), `source label must stay SSI, got ${result.sourceStatus}`);
    assert(result.statusText.includes("dự phòng"), `status must disclose the fallback, got ${result.statusText}`);
    assert(result.barsInForm >= 30, "fallback series is too short to be real SSI history");
    assert.deepStrictEqual(result.dnseCacheKeys, [], "a failed DNSE call must not be cached as DNSE data");

    // Restore a clean profile state for the following flows.
    await evaluate(client, `(async () => {
      await chrome.storage.local.remove([
        "finpilotMarketDataSettings",
        "finpilotDnseApiKey",
        "finpilotDnseApiSecret",
        "finpilotDnseHistoryCache"
      ]);
      if (chrome.storage.session?.remove) {
        await chrome.storage.session.remove(["finpilotDnseApiKey", "finpilotDnseApiSecret"]);
      }
      return true;
    })()`);
    result.cleaned = true;
    result.ok = true;
    try {
      fs.writeFileSync(EVIDENCE_PATH, JSON.stringify(result, null, 2), "utf8");
    } catch (_error) {
      // Evidence file is best-effort; the assertions above are the real proof.
    }
    console.log(JSON.stringify(result, null, 2));
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
