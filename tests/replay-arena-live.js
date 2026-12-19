const fs = require("fs");

// Live end-to-end check for the Bar Replay Arena. Drives the real extension on
// a live iBoard tab over CDP: opens the Arena view, fetches a historical series
// through the SSI history API, renders candles, takes a decision, advances the
// replay and reads the resulting score. Requires a temporary browser profile.

const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";
const TEMP_PROFILE_ONLY = process.env.FINPILOT_E2E_TEMP_PROFILE === "1";
const SYMBOL = String(process.env.FINPILOT_ARENA_SYMBOL || "FPT").trim().toUpperCase();
const SCREENSHOT_PATH = process.env.FINPILOT_ARENA_SCREENSHOT || "C:\\Temp\\finpilot-replay-arena-live.png";
const ROOT_SELECTOR = '#finpilot-extension-root[data-build-version="0.13.2"]';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connect(wsUrl, options = {}) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const contexts = [];
  const logs = [];

  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) {
        reject(new Error(message.error.message || "CDP command failed"));
      } else {
        resolve(message);
      }
      return;
    }
    if (options.collectContexts !== false && message.method === "Runtime.executionContextCreated") {
      contexts.push(message.params.context);
    }
    if (options.collectContexts !== false && message.method === "Runtime.executionContextDestroyed") {
      const index = contexts.findIndex((context) => context.id === message.params.executionContextId);
      if (index >= 0) contexts.splice(index, 1);
    }
    if (options.collectContexts !== false && message.method === "Runtime.executionContextsCleared") {
      contexts.length = 0;
    }
    if (message.method === "Runtime.consoleAPICalled") {
      logs.push({
        type: message.params?.type || "log",
        text: (message.params?.args || []).map((item) => item.value ?? item.description ?? "").join(" ")
      });
    }
    if (message.method === "Runtime.exceptionThrown") {
      logs.push({ type: "exception", text: message.params?.exceptionDetails?.text || "Runtime exception" });
    }
  };

  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  return {
    contexts,
    logs,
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

async function findExtensionContext(client, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const contextIds = [...new Set(client.contexts.map((context) => context.id))];
    for (const contextId of contextIds) {
      try {
        const matches = await evaluate(client, `(() => Boolean(
          document.querySelector(${JSON.stringify(ROOT_SELECTOR)})
          && globalThis.FinPilotReplayArenaEngine
          && globalThis.chrome?.storage?.local
        ))()`, contextId);
        if (matches) return contextId;
      } catch (_error) {
        // Stale contexts from before a reload can linger briefly.
      }
    }
    await sleep(250);
  }
  throw new Error("FinPilot isolated context was not ready");
}

async function findIboardTarget() {
  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const target = targets.find((item) => item.type === "page" && item.url === "https://iboard.ssi.com.vn/");
  if (!target) throw new Error("No iBoard page target found");
  return target;
}

async function main() {
  if (!TEMP_PROFILE_ONLY) {
    throw new Error("FINPILOT_E2E_TEMP_PROFILE=1 is required; use a temporary browser profile");
  }

  const target = await findIboardTarget();
  const pageClient = await connect(target.webSocketDebuggerUrl);
  let contextId = null;

  try {
    await pageClient.send("Runtime.enable");
    await pageClient.send("Page.enable");
    await pageClient.send("Page.bringToFront");
    contextId = await findExtensionContext(pageClient);

    // Open the panel and navigate to the Arena view.
    const opened = await evaluate(pageClient, `(async () => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      if (root?.querySelector('.fp-chat-panel')?.classList.contains('fp-hidden')) {
        root.querySelector('.fp-launcher')?.click();
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (!root?.querySelector('.fp-panel-menu')) {
        root?.querySelector('.fp-chat-menu-toggle')?.click();
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const arenaItem = root?.querySelector('.fp-chat-menu-item[data-view="arena"]');
      const hasArenaMenu = Boolean(arenaItem);
      arenaItem?.click();
      await new Promise((resolve) => setTimeout(resolve, 150));
      const reset = root?.querySelector('.fp-arena-reset');
      return {
        hasArenaMenu,
        hasArenaView: Boolean(root?.querySelector('.fp-arena-view')),
        hasSymbolInput: Boolean(root?.querySelector('.fp-arena-symbol')),
        needsReset: Boolean(reset && !root?.querySelector('.fp-arena-symbol')),
        title: root?.querySelector('.fp-subview-header strong')?.textContent?.trim() || ''
      };
    })()`, contextId);
    if (opened?.needsReset) {
      if (!await trustedClick(pageClient, contextId, `${ROOT_SELECTOR} .fp-arena-reset`)) {
        throw new Error("Could not reset the previous Arena session");
      }
      await sleep(150);
      opened.hasSymbolInput = await evaluate(pageClient, `Boolean(document.querySelector(${JSON.stringify(ROOT_SELECTOR)} + ' .fp-arena-symbol'))`, contextId);
    }
    if (!opened?.hasArenaMenu || !opened.hasArenaView || !opened.hasSymbolInput) {
      throw new Error(`Arena view did not open: ${JSON.stringify(opened)}`);
    }

    // Type the symbol and start a session (real SSI history fetch).
    const startReady = await evaluate(pageClient, `(() => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const input = root?.querySelector('.fp-arena-symbol');
      input.value = ${JSON.stringify(SYMBOL)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return Boolean(root?.querySelector('.fp-arena-begin:not([disabled])'));
    })()`, contextId);
    if (!startReady || !await trustedClick(pageClient, contextId, `${ROOT_SELECTOR} .fp-arena-begin`)) {
      throw new Error("Arena start button was not available for a trusted click");
    }
    const started = await evaluate(pageClient, `(async () => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const deadline = Date.now() + 18000;
      while (Date.now() < deadline) {
        const chart = root?.querySelector('.fp-arena-chart');
        const decideButtons = root?.querySelectorAll('.fp-arena-decide') || [];
        const error = root?.querySelector('.fp-arena-error')?.textContent?.trim() || '';
        if (chart && decideButtons.length >= 3) {
          return {
            ready: true,
            candleCount: root.querySelectorAll('.fp-arena-candle').length,
            decideButtons: decideButtons.length,
            promptText: root.querySelector('.fp-arena-prompt')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
            symbol: root.querySelector('.fp-arena-session-head strong')?.textContent?.trim() || ''
          };
        }
        if (error) return { ready: false, error };
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return { ready: false, error: 'timeout waiting for session' };
    })()`, contextId);
    if (!started?.ready) {
      throw new Error(`Could not start an Arena session for ${SYMBOL}: ${JSON.stringify(started)}`);
    }
    if (started.candleCount < 3 || started.symbol !== SYMBOL) {
      throw new Error(`Arena chart looks wrong: ${JSON.stringify(started)}`);
    }

    // Wait until the decision form is rendered, then set real stop/target levels.
    const decisionInputs = await evaluate(pageClient, `(async () => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const deadline = Date.now() + 5000;
      let prompt = null;
      let stopInput = null;
      let targetInput = null;
      while (Date.now() < deadline) {
        prompt = root?.querySelector('.fp-arena-prompt strong');
        stopInput = root?.querySelector('.fp-arena-stop-price');
        targetInput = root?.querySelector('.fp-arena-target-price');
        if (prompt && stopInput && targetInput) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const closeText = prompt?.textContent?.trim() || '';
      const normalizedClose = closeText
        .replace(/\\s/g, '')
        .replace(/\\./g, '')
        .replace(',', '.');
      const close = Number(normalizedClose);
      if (!prompt || !stopInput || !targetInput || !Number.isFinite(close) || close <= 0) {
        return {
          ready: false,
          closeText,
          normalizedClose,
          promptHtml: root?.querySelector('.fp-arena-prompt')?.outerHTML || '',
          inputState: {
            stop: Boolean(stopInput),
            target: Boolean(targetInput),
            decide: root?.querySelectorAll('.fp-arena-decide')?.length || 0
          }
        };
      }
      stopInput.value = String(Math.round(close * 0.97 * 100) / 100);
      targetInput.value = String(Math.round(close * 1.04 * 100) / 100);
      stopInput.dispatchEvent(new Event('input', { bubbles: true }));
      targetInput.dispatchEvent(new Event('input', { bubbles: true }));
      const stopValue = Number(stopInput.value);
      const targetValue = Number(targetInput.value);
      return { ready: true, close, closeText, normalizedClose, stopValue, targetValue };
    })()`, contextId);
    if (!decisionInputs?.ready) {
      throw new Error(`Arena decision form was not ready: ${JSON.stringify({ started, decisionInputs })}`);
    }
    if (!await trustedClick(pageClient, contextId, `${ROOT_SELECTOR} .fp-arena-decide[data-direction="long"]`)) {
      throw new Error("Arena long decision was not available for a trusted click");
    }
    await sleep(180);
    const decisionState = await evaluate(pageClient, `(() => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      return {
        inTrade: Boolean(root?.querySelector('.fp-arena-advance')),
        tradeStats: Boolean(root?.querySelector('.fp-arena-trade-stats'))
      };
    })()`, contextId);
    const decided = { ...decisionInputs, ...decisionState };
    if (
      !(decided?.stopValue < decided?.close)
      || !(decided?.targetValue > decided?.close)
      || !decided.inTrade
      || !decided.tradeStats
    ) {
       throw new Error(`Arena decision did not enter trade state: ${JSON.stringify({ started, decided })}`);
    }

    // Advance the replay to resolution.
    let advances = 0;
    while (advances < 80) {
      const state = await evaluate(pageClient, `(() => {
        const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
        return {
          resolved: Boolean(root?.querySelector('.fp-arena-score')),
          canAdvance: Boolean(root?.querySelector('.fp-arena-advance:not([disabled])'))
        };
      })()`, contextId);
      if (state.resolved || !state.canAdvance) break;
      if (!await trustedClick(pageClient, contextId, `${ROOT_SELECTOR} .fp-arena-advance`)) break;
      advances += 1;
      await sleep(70);
    }
    const resolved = await evaluate(pageClient, `(() => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const scoreEl = root?.querySelector('.fp-arena-score-total strong');
      return {
        resolved: Boolean(root?.querySelector('.fp-arena-score')),
        advances: ${advances},
        total: scoreEl ? Number(scoreEl.textContent.trim()) : null,
        outcomeText: root?.querySelector('.fp-arena-score-total span')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
        breakdownRows: root?.querySelectorAll('.fp-arena-score-breakdown li').length || 0,
        hasReplayAgain: Boolean(root?.querySelector('.fp-arena-again'))
      };
    })()`, contextId);
    if (
      !resolved?.resolved
      || !Number.isFinite(resolved.total)
      || resolved.total < 0
      || resolved.total > 100
      || resolved.breakdownRows < 3
      || !resolved.hasReplayAgain
    ) {
      throw new Error(`Arena did not resolve into a valid score: ${JSON.stringify(resolved)}`);
    }

    const screenshot = await pageClient.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(SCREENSHOT_PATH, Buffer.from(screenshot.result.data, "base64"));

    console.log(JSON.stringify({
      ok: true,
      symbol: SYMBOL,
      opened,
      started,
      decided,
      resolved,
      screenshot: SCREENSHOT_PATH,
      logs: pageClient.logs.slice(-8)
    }, null, 2));
  } finally {
    pageClient.close();
    await sleep(60);
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
