const crypto = require("crypto");

const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9223";
const TEMP_PROFILE_ONLY = process.env.FINPILOT_E2E_TEMP_PROFILE === "1";
const ROOT_SELECTOR = '#finpilot-extension-root[data-build-version="0.13.2"]';

const cases = [
  ["dieu tra cho toi ma ACB ngay hom nay", "live_market", false],
  ["điều tra cho tôi mã ACB ngày hôm nay", "live_market", false],
  ["phan tich hom nay ACB dang bi ep gia khong", "live_market", false],
  ["ACB hien tai ben mua hay ben ban thang", "live_market", false],
  ["RSI la gi?", "general_education", true],
  ["MA la gi?", "general_education", true],
  ["ep gia la gi?", "general_education", true],
  ["FOMO có nguy hiểm không?", "general_education", true],
  ["du doan LPB tuan toi", "prediction", false, "1D"],
  ["kich ban FPT sap toi", "prediction", false],
  ["tai sao ngay 12/5/2025 nen FPT giam", "historical_candle", false, "1D"],
  ["tai sao ngay 25/02/2025 nen FPT giam", "historical_candle", false, "1D"],
  ["phan tich FPT trong thang 6/2026", "historical_range", false, "1D"],
  ["FPT thang vua qua the nao", "historical_range", false],
  ["giai thich cay nen ngay 18/06/2026 cua ACB", "historical_candle", false]
];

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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function evaluate(client, expression, contextId) {
  const response = await client.send("Runtime.evaluate", {
    expression,
    contextId,
    returnByValue: true,
    awaitPromise: true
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
        // Reloaded pages leave old context IDs visible briefly.
      }
    }
    await sleep(250);
  }
  throw new Error("FinPilot extension context was not ready");
}

async function main() {
  if (!TEMP_PROFILE_ONLY) {
    throw new Error("FINPILOT_E2E_TEMP_PROFILE=1 is required; the intent harness temporarily enables a debug RPC");
  }
  let client = null;
  let extensionContextId = null;
  let debugCapabilityInstalled = false;
  try {
    const targets = await (await fetch(`${CDP_URL}/json`)).json();
    const page = targets.find((target) =>
      target.type === "page" && target.url.includes("iboard.ssi.com.vn")
    );
    if (!page) {
      throw new Error(`No iBoard tab found on CDP ${CDP_URL}.`);
    }

    client = await connect(page.webSocketDebuggerUrl);
    await client.send("Runtime.enable");
    await client.send("Page.enable");
    const token = crypto.randomBytes(32).toString("hex");
    extensionContextId = await findExtensionContext(client);
    await evaluate(client, `chrome.storage.local.set({
      finpilotE2eDebug: {
        enabled: true,
        token: ${JSON.stringify(token)},
        expires_at: Date.now() + 10 * 60 * 1000
      }
    })`, extensionContextId);
    debugCapabilityInstalled = true;
    await client.send("Page.reload", { ignoreCache: false });
    await sleep(1500);
    extensionContextId = await findExtensionContext(client);
    const readyDeadline = Date.now() + 15000;
    while (Date.now() < readyDeadline) {
      if (await evaluate(client, 'document.documentElement.dataset.finpilotDebug === "ready"')) break;
      await sleep(250);
    }
    const expression = `(() => new Promise((resolve) => {
    if (document.documentElement.dataset.finpilotDebug !== "ready") {
      resolve({ ok: false, reason: "FinPilot debug hook is not ready" });
      return;
    }
    const cases = ${JSON.stringify(cases)};
    const results = [];
    let index = 0;
    const timeout = setTimeout(() => {
      cleanup();
      resolve({ ok: false, reason: "Timed out waiting for FinPilot intent debug" });
    }, 8000);
    function cleanup() {
      clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
    }
    function askNext() {
      if (index >= cases.length) {
        cleanup();
        resolve({ ok: true, results });
        return;
      }
      const [query] = cases[index];
      window.postMessage({
        source: "finpilot-debug-request",
        token: ${JSON.stringify(token)},
        type: "classify-intent",
        request_id: "intent-" + index,
        query
      }, "*");
    }
    function onMessage(event) {
      const message = event.data;
      if (!message || message.source !== "finpilot-debug-response") {
        return;
      }
      const caseIndex = Number(String(message.request_id || "").replace("intent-", ""));
      if (!Number.isInteger(caseIndex) || caseIndex !== index) {
        return;
      }
      const [query, expectedKind, expectedGlossary, expectedTimeframe] = cases[index];
      const result = message.result || {};
      results.push({
        query,
        expectedKind,
        actualKind: result.intent && result.intent.kind,
        expectedGlossary,
        actualGlossary: result.glossary,
        expectedTimeframe: expectedTimeframe || null,
        actualTimeframe: result.intent && result.intent.timeframe,
        ticker: result.ticker || (result.intent && result.intent.symbol) || null
      });
      index += 1;
      askNext();
    }
    window.addEventListener("message", onMessage);
    askNext();
  }))()`;
    const response = await client.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    const value = response.result?.result?.value;
    if (!value?.ok) {
      throw new Error(value?.reason || JSON.stringify(response.result?.exceptionDetails || response));
    }

    const failures = value.results.filter((item) =>
      item.actualKind !== item.expectedKind ||
      item.actualGlossary !== item.expectedGlossary ||
      (item.expectedTimeframe && item.actualTimeframe !== item.expectedTimeframe)
    );
    console.table(value.results);
    if (failures.length) {
      console.error("Intent regression failed:");
      console.table(failures);
      throw new Error(`Intent regression failed: ${failures.length}/${value.results.length}`);
    }
    console.log(`Intent regression passed: ${value.results.length}/${value.results.length}`);
  } finally {
    if (client && debugCapabilityInstalled) {
      try {
        extensionContextId = await findExtensionContext(client, 5000);
        await evaluate(client, 'chrome.storage.local.remove("finpilotE2eDebug")', extensionContextId);
      } catch (error) {
        console.error(`Intent debug cleanup warning: ${error.message || error}`);
      }
    }
    client?.close();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
