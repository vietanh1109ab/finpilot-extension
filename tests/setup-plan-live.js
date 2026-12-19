const fs = require("fs");
const path = require("path");
const qualityEngine = require("../setup-quality-engine.js");

const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";
const API_KEY = String(process.env.FINPILOT_TEST_API_KEY || "").trim();
const SKIP_AI = process.env.FINPILOT_SKIP_AI === "1";
const TEMP_PROFILE_ONLY = process.env.FINPILOT_E2E_TEMP_PROFILE === "1";
const LIVE_SYMBOL = String(process.env.FINPILOT_LIVE_SYMBOL || "FPT").trim().toUpperCase();
const SCREENSHOT_PATH = process.env.FINPILOT_SETUP_SCREENSHOT || "C:\\Temp\\finpilot-setup-plan-live.png";
const DOWNLOAD_DIR = process.env.FINPILOT_SETUP_DOWNLOAD_DIR || "C:\\Temp\\FinPilotSetupQualityDownloads";
const ROOT_SELECTOR = '#finpilot-extension-root[data-build-version="0.13.2"]';
const STORAGE_KEYS = [
  "finpilot_ai_api_key",
  "finpilotAlertSettings",
  "finpilotAlertHistory",
  "finpilotAlertEmailStatuses",
  "finpilotSetupPlans",
  "finpilotSetupReviews",
  "finpilotSetupQualityRecords",
  "finpilotExperienceMode"
];

function resetDownloadDirectory() {
  const resolved = path.resolve(DOWNLOAD_DIR);
  const resolvedTempRoot = path.resolve("C:\\Temp");
  const tempRoot = `${resolvedTempRoot}${path.sep}`;
  if (
    resolved.toLowerCase() === resolvedTempRoot.toLowerCase()
    || !`${resolved}${path.sep}`.toLowerCase().startsWith(tempRoot.toLowerCase())
  ) {
    throw new Error(`FINPILOT_SETUP_DOWNLOAD_DIR must stay under C:\\Temp: ${resolved}`);
  }
  fs.rmSync(resolved, { recursive: true, force: true });
  fs.mkdirSync(resolved, { recursive: true });
  return resolved;
}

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

async function ensureTrackableWidget(client, contextId) {
  const prepared = await evaluate(client, `(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
    if (root?.querySelector('.fp-widget:not(.fp-hidden) .fp-setup-track')) {
      return { ready: true, alreadyOpen: true };
    }
    root?.querySelector('.fp-chat-panel:not(.fp-hidden) .fp-chat-close')?.click();
    root?.querySelector('.fp-widget:not(.fp-hidden) .fp-widget-close')?.click();
    const cell = Array.from(document.querySelectorAll('.ag-cell[col-id="stockSymbol"]')).find((node) => (
      String(node.textContent || '').trim() === ${JSON.stringify(LIVE_SYMBOL)}
    )) || Array.from(document.querySelectorAll('*')).find((node) => {
      const rect = node.getBoundingClientRect();
      return node.children.length === 0
        && String(node.textContent || '').trim() === ${JSON.stringify(LIVE_SYMBOL)}
        && rect.width > 15 && rect.height > 10 && rect.top > 250 && rect.left < 180;
    });
    if (!cell) return { ready: false, reason: 'symbol_cell_missing' };
    cell.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    await sleep(100);
    return { ready: true, alreadyOpen: false };
  })()`, contextId);
  if (!prepared?.ready) return prepared;

  await sleep(1800);
  await evaluate(client, `(() => {
    const dayRange = Array.from(document.querySelectorAll('*')).find((node) => {
      const rect = node.getBoundingClientRect();
      return node.children.length === 0
        && String(node.textContent || '').trim().toLowerCase() === '1d'
        && rect.top > innerHeight * 0.65
        && rect.left < innerWidth * 0.65;
    });
    dayRange?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    return Boolean(dayRange);
  })()`, contextId);
  await sleep(4200);
  const chart = await evaluate(client, `(() => {
    const candidates = Array.from(document.querySelectorAll('iframe, canvas, [class*="chart" i]'))
      .map((node) => ({ node, rect: node.getBoundingClientRect() }))
      .filter(({ node, rect }) => !node.closest(${JSON.stringify(ROOT_SELECTOR)}) && rect.width > 450 && rect.height > 240)
      .sort((left, right) => (right.rect.width * right.rect.height) - (left.rect.width * left.rect.height));
    const rect = candidates[0]?.rect;
    return rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null;
  })()`, contextId);
  if (!chart) return { ready: false, reason: 'chart_missing' };

  const points = [
    [0.74, 0.26],
    [0.72, 0.3],
    [0.68, 0.28],
    [0.78, 0.38],
    [0.2, 0.31],
    [0.3, 0.31],
    [0.4, 0.32],
    [0.5, 0.36],
    [0.6, 0.35],
    [0.7, 0.43],
    [0.8, 0.4]
  ];
  async function runPointPass() {
    for (const [xRatio, yRatio] of points) {
      const x = Math.round(chart.left + chart.width * xRatio);
      const y = Math.round(chart.top + chart.height * yRatio);
      await client.send("Input.dispatchKeyEvent", {
        type: "rawKeyDown", key: "Alt", code: "AltLeft", windowsVirtualKeyCode: 18, nativeVirtualKeyCode: 18, modifiers: 1
      });
      await sleep(180);
      await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1, modifiers: 1 });
      await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1, modifiers: 1 });
      await client.send("Input.dispatchKeyEvent", {
        type: "keyUp", key: "Alt", code: "AltLeft", windowsVirtualKeyCode: 18, nativeVirtualKeyCode: 18
      });
      await sleep(2200);
      const ready = await evaluate(client, `(() => Boolean(
        document.querySelector(${JSON.stringify(ROOT_SELECTOR)} + ' .fp-widget:not(.fp-hidden) .fp-setup-track')
      ))()`, contextId);
      if (ready) return true;
    }
    return false;
  }

  let ready = await runPointPass();
  let passes = 1;
  if (!ready) {
    // One bounded second pass: the SSI modal/chart can finish loading late (lunch break,
    // slow session). Re-open the modal once and retry the same points; a real failure is
    // still reported below instead of being retried forever.
    await evaluate(client, `(() => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      root?.querySelector('.fp-widget:not(.fp-hidden) .fp-widget-close')?.click();
      const cell = Array.from(document.querySelectorAll('.ag-cell[col-id="stockSymbol"]')).find((node) => (
        String(node.textContent || '').trim() === ${JSON.stringify(LIVE_SYMBOL)}
      ));
      cell?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      return Boolean(cell);
    })()`, contextId);
    await sleep(2500);
    await evaluate(client, `(() => {
      const dayRange = Array.from(document.querySelectorAll('*')).find((node) => {
        const rect = node.getBoundingClientRect();
        return node.children.length === 0
          && String(node.textContent || '').trim().toLowerCase() === '1d'
          && rect.top > innerHeight * 0.65
          && rect.left < innerWidth * 0.65;
      });
      dayRange?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      return true;
    })()`, contextId);
    await sleep(5000);
    ready = await runPointPass();
    passes = 2;
  }
  if (ready) return { ready: true, alreadyOpen: prepared.alreadyOpen, chart, passes };
  return { ready: false, reason: 'track_button_missing_after_chart_clicks', chart, passes };
}

async function findExtensionContext(client, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const contextIds = [...new Set(client.contexts.map((context) => context.id))];
    for (const contextId of contextIds) {
      try {
        const matches = await evaluate(client, `(() => Boolean(
          document.querySelector(${JSON.stringify(ROOT_SELECTOR)})
          && globalThis.FinPilotSetupPlanEngine
          && globalThis.FinPilotSetupQualityEngine
          && globalThis.FinPilotRadarEngine
          && globalThis.chrome?.storage?.local
        ))()`, contextId);
        if (matches) return contextId;
      } catch (_error) {
        // Contexts from before a reload can remain in the local list briefly.
      }
    }
    await sleep(250);
  }
  throw new Error("FinPilot isolated context was not ready");
}

async function waitForStoredState(client, contextId, expression, timeoutMs = 15000, label = "FinPilot stored state") {
  const deadline = Date.now() + timeoutMs;
  let lastResult = null;
  while (Date.now() < deadline) {
    lastResult = await evaluate(client, expression, contextId);
    if (lastResult?.ready) return lastResult;
    await sleep(300);
  }
  throw new Error(`Timed out waiting for ${label}: ${JSON.stringify(lastResult)}`);
}

async function findIboardTarget() {
  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const target = targets.find((item) => item.type === "page" && item.url === "https://iboard.ssi.com.vn/");
  if (!target) throw new Error("No iBoard page target found");
  return target;
}

async function createSecondWindow(browserClient) {
  const response = await browserClient.send("Target.createTarget", {
    url: "https://iboard.ssi.com.vn/",
    newWindow: true,
    background: false
  });
  const targetId = response.result?.targetId;
  if (!targetId) throw new Error("Could not create a second iBoard window");

  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const targets = await (await fetch(`${CDP_URL}/json`)).json();
    const target = targets.find((item) => item.id === targetId && item.type === "page");
    if (target?.webSocketDebuggerUrl) return target;
    await sleep(250);
  }
  throw new Error("Second iBoard target did not become available");
}

async function main() {
  if (!TEMP_PROFILE_ONLY) {
    throw new Error("FINPILOT_E2E_TEMP_PROFILE=1 is required; this harness resets extension storage and must use a temporary browser profile");
  }
  if (!SKIP_AI && API_KEY.length < 20) {
    throw new Error("FINPILOT_TEST_API_KEY is required for the live AI check");
  }

  const downloadDirectory = resetDownloadDirectory();
  const target = await findIboardTarget();
  const version = await (await fetch(`${CDP_URL}/json/version`)).json();
  const pageClient = await connect(target.webSocketDebuggerUrl);
  const browserClient = await connect(version.webSocketDebuggerUrl, { collectContexts: false });
  let secondTarget = null;
  let secondClient = null;
  let contextId = null;
  let storageBackup = null;

  try {
    await browserClient.send("Browser.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: downloadDirectory,
      eventsEnabled: true
    });
    await pageClient.send("Runtime.enable");
    await pageClient.send("Page.enable");
    contextId = await findExtensionContext(pageClient);

    storageBackup = await evaluate(pageClient, `(async () => {
      const keys = ${JSON.stringify(STORAGE_KEYS)};
      const stored = await chrome.storage.local.get(keys);
      const history = (stored.finpilotAlertHistory || []).filter((item) => !item?.setup_plan_id);
      await chrome.storage.local.set({
        finpilotSetupPlans: [],
        finpilotSetupReviews: [],
        finpilotSetupQualityRecords: [],
        finpilotAlertHistory: history
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      return {
        values: stored,
        presentKeys: keys.filter((key) => Object.prototype.hasOwnProperty.call(stored, key))
      };
    })()`, contextId);

    const widgetPreparation = await ensureTrackableWidget(pageClient, contextId);
    if (!widgetPreparation?.ready) {
      throw new Error(`Could not prepare a trackable setup widget: ${JSON.stringify(widgetPreparation)}`);
    }

    const shellState = await evaluate(pageClient, `(async () => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      if (root?.querySelector('.fp-chat-panel')?.classList.contains('fp-hidden')) {
        root.querySelector('.fp-launcher')?.click();
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      if (!root?.querySelector('.fp-panel-menu')) {
        root?.querySelector('.fp-chat-menu-toggle')?.click();
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      return {
        hasPlansMenu: Boolean(root?.querySelector('.fp-chat-menu-item[data-view="plans"]')),
        hasSetupEngine: Boolean(globalThis.FinPilotSetupPlanEngine),
        hasReviewEngine: Boolean(globalThis.FinPilotSetupReviewEngine),
        hasQualityEngine: Boolean(globalThis.FinPilotSetupQualityEngine),
        hasTrackButton: Boolean(root?.querySelector('.fp-widget:not(.fp-hidden) .fp-setup-track'))
      };
    })()`, contextId);
    if (
      !shellState?.hasPlansMenu
      || !shellState.hasSetupEngine
      || !shellState.hasReviewEngine
      || !shellState.hasQualityEngine
      || !shellState.hasTrackButton
    ) {
      throw new Error(`Setup Plan UI is incomplete: ${JSON.stringify(shellState)}`);
    }

    const aiResult = SKIP_AI ? { skipped: true } : await evaluate(pageClient, `(async () => {
      const apiKey = ${JSON.stringify(API_KEY)};
      await chrome.storage.local.set({ finpilot_ai_api_key: apiKey });
      const send = (message) => new Promise((resolve) => {
        chrome.runtime.sendMessage(message, (response) => resolve({
          response,
          runtimeError: chrome.runtime.lastError?.message || ''
        }));
      });
      const connection = await send({ type: 'FINPILOT_AI_TEST' });
      const chat = await send({
        type: 'FINPILOT_CHAT',
        mode: 'general',
        payload: {
          question: 'Hay tra loi mot cau ngan bang tieng Viet de xac nhan FinPilot dang ket noi AI.',
          conversation_context: { answer_style: 'f0' }
        },
        cacheKey: 'setup-plan-live-' + Date.now()
      });
      return {
        connected: Boolean(connection.response?.ok && connection.response?.result?.connected),
        connectionError: connection.runtimeError || connection.response?.error || '',
        chatOk: Boolean(chat.response?.ok && chat.response?.result?.answer),
        chatError: chat.runtimeError || chat.response?.error || '',
        answerPreview: String(chat.response?.result?.answer || '').slice(0, 180)
      };
    })()`, contextId);
    if (!SKIP_AI && (!aiResult?.connected || !aiResult.chatOk)) {
      throw new Error(`Live AI check failed: ${JSON.stringify(aiResult)}`);
    }

    const trackSelector = `${ROOT_SELECTOR} .fp-widget:not(.fp-hidden) .fp-setup-track`;
    // The suite may already contain plans from earlier flows; remember them so the
    // assertions below inspect the plan this widget click just created.
    const beforePlanIds = await evaluate(pageClient, `(async () => {
      const stored = await chrome.storage.local.get(['finpilotSetupPlans', 'finpilotAlertSettings']);
      return {
        planIds: (stored.finpilotSetupPlans || []).map((item) => item?.id).filter(Boolean),
        alertSettings: stored.finpilotAlertSettings || null
      };
    })()`, contextId);
    if (!await trustedClick(pageClient, contextId, trackSelector)) {
      throw new Error("Widget setup tracking button is unavailable for a trusted click");
    }
    const tracked = await evaluate(pageClient, `(async () => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const button = root?.querySelector('.fp-widget:not(.fp-hidden) .fp-setup-track');
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        const stored = await chrome.storage.local.get([
          'finpilotSetupPlans',
          'finpilotSetupQualityRecords',
          'finpilotAlertSettings'
        ]);
        const plan = (stored.finpilotSetupPlans || []).find((item) => item?.id && !${JSON.stringify(beforePlanIds.planIds)}.includes(item.id))
          || (stored.finpilotSetupPlans || [])
            .slice()
            .sort((left, right) => Date.parse(right?.created_at || 0) - Date.parse(left?.created_at || 0))[0];
        const qualityRecord = stored.finpilotSetupQualityRecords?.find((item) => item?.plan_id === plan?.id);
        if (plan && qualityRecord && stored.finpilotAlertSettings?.enabled) {
          return {
            ready: true,
            planId: plan.id,
            symbol: plan.symbol,
            timeframe: plan.timeframe,
            planStatus: plan.status,
            evaluationMode: plan.evaluation_mode,
            activationAt: plan.activation_at,
            strategyVersion: plan.strategy_version,
            inputDigest: plan.input_digest,
            qualityPlanStatus: qualityRecord.latest_plan_status,
            qualityEvidenceStages: (qualityRecord.evidence || []).map((item) => item.stage),
            radarEnabled: Boolean(stored.finpilotAlertSettings?.enabled),
            alertSettingsBefore: ${JSON.stringify(beforePlanIds.alertSettings)},
            toastText: root?.querySelector('.fp-toast:not(.fp-hidden)')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
            buttonDisabled: Boolean(button.disabled)
          };
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      const stored = await chrome.storage.local.get([
        'finpilotSetupPlans',
        'finpilotSetupQualityRecords',
        'finpilotAlertSettings'
      ]);
      return {
        ready: false,
        reason: 'plan_not_persisted',
        buttonDisabled: Boolean(button.disabled),
        buttonText: button.textContent?.trim() || '',
        toastText: root?.querySelector('.fp-toast:not(.fp-hidden)')?.textContent?.replace(/\s+/g, ' ').trim() || '',
        planCount: Array.isArray(stored.finpilotSetupPlans) ? stored.finpilotSetupPlans.length : 0,
        qualityRecordCount: Array.isArray(stored.finpilotSetupQualityRecords) ? stored.finpilotSetupQualityRecords.length : 0,
        radarEnabled: Boolean(stored.finpilotAlertSettings?.enabled)
      };
    })()`, contextId);
    if (
      !tracked?.ready
      || !tracked.radarEnabled
      || tracked.evaluationMode !== "bar_close"
      || !tracked.activationAt
      || !tracked.strategyVersion
      || !/^fnv1a32:[a-z0-9]+$/.test(tracked.inputDigest || "")
      || tracked.qualityPlanStatus !== tracked.planStatus
      || !tracked.qualityEvidenceStages.includes("watching")
    ) {
      throw new Error(`Widget setup tracking failed: ${JSON.stringify(tracked)}`);
    }

    const stabilized = await evaluate(pageClient, `(async () => {
      const stored = await chrome.storage.local.get([
        'finpilotSetupPlans',
        'finpilotSetupReviews',
        'finpilotSetupQualityRecords',
        'finpilotAlertHistory',
        'finpilotAlertSettings'
      ]);
      const plans = globalThis.FinPilotSetupPlanEngine.normalizeSetupPlans(stored.finpilotSetupPlans || []);
      const index = plans.findIndex((plan) => plan.id === ${JSON.stringify(tracked.planId)});
      if (index < 0) return { ready: false, reason: 'tracked_plan_missing' };
      const stabilizedAt = Date.now();
      plans[index] = {
        ...plans[index],
        status: 'watching',
        updated_at: new Date(stabilizedAt).toISOString(),
        expires_at: new Date(stabilizedAt + 10 * 60 * 1000).toISOString(),
        transition: null
      };
      const reviews = (stored.finpilotSetupReviews || []).filter((item) => item?.plan_id !== ${JSON.stringify(tracked.planId)});
      const history = (stored.finpilotAlertHistory || []).filter((item) => item?.setup_plan_id !== ${JSON.stringify(tracked.planId)});
      const qualityRecord = globalThis.FinPilotSetupQualityEngine.createSetupQualityRecord(plans[index], {
        symbol: plans[index].symbol,
        timeframe: plans[index].timeframe,
        price: plans[index].anchor?.close,
        capturedAt: plans[index].updated_at
      }, stabilizedAt);
      if (!qualityRecord) return { ready: false, reason: 'quality_record_not_reset' };
      const qualityRecords = [
        qualityRecord,
        ...(stored.finpilotSetupQualityRecords || []).filter((item) => item?.plan_id !== ${JSON.stringify(tracked.planId)})
      ];
      await chrome.storage.local.set({
        finpilotSetupPlans: plans,
        finpilotSetupReviews: reviews,
        finpilotSetupQualityRecords: qualityRecords,
        finpilotAlertHistory: history,
        finpilotAlertSettings: { ...(stored.finpilotAlertSettings || {}), enabled: false }
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
      const latest = await chrome.storage.local.get(['finpilotAlertSettings']);
      const button = document.querySelector(${JSON.stringify(ROOT_SELECTOR)})
        ?.querySelector('.fp-widget:not(.fp-hidden) .fp-setup-track');
      return {
        ready: plans[index].status === 'watching',
        radarDisabled: !latest.finpilotAlertSettings?.enabled,
        qualityEvidenceCount: qualityRecord.evidence.length,
        buttonDisabled: Boolean(button?.disabled),
        buttonText: button?.textContent?.trim() || ''
      };
    })()`, contextId);
    if (!stabilized?.ready || !stabilized.radarDisabled || !stabilized.buttonDisabled || stabilized.qualityEvidenceCount !== 1) {
      throw new Error(`Could not stabilize the live setup fixture: ${JSON.stringify(stabilized)}`);
    }

    await evaluate(pageClient, `(() => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const close = root?.querySelector('.fp-chat-close');
      close?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      return true;
    })()`, contextId);
    await pageClient.send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27
    });
    await pageClient.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27
    });
    await sleep(700);

    const watchingView = await evaluate(pageClient, `(async () => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      if (root.querySelector('.fp-chat-panel')?.classList.contains('fp-hidden')) root.querySelector('.fp-launcher')?.click();
      await new Promise((resolve) => setTimeout(resolve, 80));
      if (!root.querySelector('.fp-panel-menu')) {
        root.querySelector('.fp-chat-menu-toggle')?.click();
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      root.querySelector('.fp-chat-menu-item[data-view="plans"]')?.click();
      await new Promise((resolve) => setTimeout(resolve, 120));
      const panel = root.querySelector('.fp-chat-panel');
      const normalizedPanelText = String(panel?.textContent || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return {
        title: root.querySelector('.fp-subview-header strong')?.textContent?.trim() || '',
        watchingCards: root.querySelectorAll('.fp-setup-status-watching').length,
        hasFootnote: normalizedPanelText.includes('khong phai lenh mua/ban')
      };
    })()`, contextId);
    if (watchingView.watchingCards < 1) {
      throw new Error(`Plans center did not show the watching setup: ${JSON.stringify(watchingView)}`);
    }

    await pageClient.send("Page.reload", { ignoreCache: true });
    await sleep(5000);
    contextId = await findExtensionContext(pageClient);
    const reloaded = await waitForStoredState(pageClient, contextId, `(async () => {
      const stored = await chrome.storage.local.get([
        'finpilotSetupPlans',
        'finpilotSetupReviews',
        'finpilotSetupQualityRecords',
        'finpilotAlertHistory'
      ]);
      const plan = (stored.finpilotSetupPlans || []).find((item) => item?.id === ${JSON.stringify(tracked.planId)});
      const alerts = (stored.finpilotAlertHistory || []).filter((item) => item?.setup_plan_id === ${JSON.stringify(tracked.planId)});
      const reviews = (stored.finpilotSetupReviews || []).filter((item) => item?.plan_id === ${JSON.stringify(tracked.planId)});
      const qualityRecord = (stored.finpilotSetupQualityRecords || []).find((item) => item?.plan_id === ${JSON.stringify(tracked.planId)});
      return {
        ready: plan?.status === 'watching' && alerts.length === 0 && reviews.length === 0
          && qualityRecord?.latest_plan_status === 'watching' && qualityRecord?.evidence?.length === 1,
        status: plan?.status || '',
        alertCount: alerts.length,
        reviewCount: reviews.length,
        qualityPlanStatus: qualityRecord?.latest_plan_status || '',
        qualityEvidenceCount: qualityRecord?.evidence?.length || 0
      };
    })()`, 10000, "reload persistence");

    secondTarget = await createSecondWindow(browserClient);
    secondClient = await connect(secondTarget.webSocketDebuggerUrl);
    await secondClient.send("Runtime.enable");
    const secondContextId = await findExtensionContext(secondClient, 20000);
    await browserClient.send("Target.activateTarget", { targetId: secondTarget.id });
    await secondClient.send("Page.bringToFront");
    await sleep(3000);
    const visibility = {
      first: await evaluate(pageClient, "document.visibilityState", contextId),
      second: await evaluate(secondClient, "document.visibilityState", secondContextId)
    };
    const readinessExpression = `(async () => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const stored = await chrome.storage.local.get(['finpilotAlertSettings']);
      const symbolCells = Array.from(document.querySelectorAll('.ag-cell[col-id="stockSymbol"]'));
      const renderedSymbols = symbolCells.map((cell) => {
        const row = cell.closest('.ag-row[row-index]');
        const rect = row?.getBoundingClientRect?.();
        return {
          symbol: String(cell.textContent || '').trim(),
          top: rect ? Math.round(rect.top) : null,
          bottom: rect ? Math.round(rect.bottom) : null,
          width: rect ? Math.round(rect.width) : null,
          height: rect ? Math.round(rect.height) : null
        };
      }).filter((item) => item.height >= 8 && item.width >= 40 && item.bottom >= 240);
      return {
        readyState: document.readyState,
        root: Boolean(root),
        radarEnabled: Boolean(stored.finpilotAlertSettings?.enabled),
        radarIndicatorActive: Boolean(root?.querySelector('.fp-launcher')?.classList.contains('fp-radar-running')),
        radarSampleAttemptCount: Number(root?.dataset.radarSampleAttemptCount || 0),
        radarSnapshotCount: Number(root?.dataset.radarSnapshotCount || 0),
        radarLastSnapshotSymbol: String(root?.dataset.radarLastSnapshotSymbol || ''),
        symbolCellCount: symbolCells.length,
        renderedCount: renderedSymbols.length,
        trackedRow: renderedSymbols.find((item) => item.symbol === ${JSON.stringify(tracked.symbol)}) || null,
        hasSymbol: Array.from(document.querySelectorAll('*')).some((node) => (
          node.children.length === 0 && String(node.textContent || '').trim() === ${JSON.stringify(tracked.symbol)}
        ))
      };
    })()`;
    const firstReadiness = await evaluate(pageClient, readinessExpression, contextId);
    const secondReadiness = await evaluate(secondClient, readinessExpression, secondContextId);

    const confirmationFixture = await evaluate(pageClient, `(async () => {
      const stored = await chrome.storage.local.get([
        'finpilotSetupPlans',
        'finpilotSetupReviews',
        'finpilotSetupQualityRecords',
        'finpilotAlertHistory',
        'finpilotAlertSettings'
      ]);
      const plans = globalThis.FinPilotSetupPlanEngine.normalizeSetupPlans(stored.finpilotSetupPlans || []);
      const index = plans.findIndex((plan) => plan.id === ${JSON.stringify(tracked.planId)});
      if (index < 0) throw new Error('Tracked plan missing after reload');
      const fixtureAt = Date.now();
      const originalPlan = plans[index];
      const historyTargets = [fixtureAt, fixtureAt - 3 * 24 * 60 * 60 * 1000, fixtureAt - 7 * 24 * 60 * 60 * 1000];
      const numericPlanTimeframe = Number(originalPlan.timeframe);
      const expectedHistoryTimeframe = Number.isFinite(numericPlanTimeframe) && numericPlanTimeframe > 0
        ? String(numericPlanTimeframe) + 'm'
        : originalPlan.timeframe;
      let historyResponse = null;
      let confirmationBar = null;
      for (const targetTimestamp of historyTargets) {
        historyResponse = await chrome.runtime.sendMessage({
          type: 'FINPILOT_SSI_HISTORY',
          payload: {
            symbol: originalPlan.symbol,
            timeframe: originalPlan.timeframe,
            targetTimestamp: new Date(targetTimestamp).toISOString()
          }
        });
        confirmationBar = (historyResponse?.result?.analysis_history || [])
          .map((bar) => ({
            bar,
            barTimestamp: Date.parse(bar?.timestamp || ''),
            endTime: Date.parse(bar?.end_time || ''),
            close: Number(bar?.close)
          }))
          .filter(({ bar, barTimestamp, endTime, close }) => (
            Number.isFinite(barTimestamp)
            && Number.isFinite(endTime)
            && Number.isFinite(close)
            && close > 0
            && endTime <= fixtureAt
          ))
          .sort((left, right) => left.endTime - right.endTime || left.barTimestamp - right.barTimestamp)
          .at(-1);
        if (
          historyResponse?.ok
          && historyResponse.result?.timeframe === expectedHistoryTimeframe
          && confirmationBar
        ) break;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      if (
        !historyResponse?.ok
        || historyResponse.result?.timeframe !== expectedHistoryTimeframe
        || !confirmationBar
      ) {
        throw new Error(JSON.stringify({
          reason: historyResponse?.error || 'Could not load a real SSI confirmation candle',
          ok: Boolean(historyResponse?.ok),
          planTimeframe: originalPlan.timeframe,
          historyTimeframe: historyResponse?.result?.timeframe || '',
          analysisHistoryCount: historyResponse?.result?.analysis_history?.length || 0,
          barSamples: [
            historyResponse?.result?.analysis_history?.[0],
            historyResponse?.result?.analysis_history?.at?.(-1)
          ].filter(Boolean).map((bar) => ({
            timeframe: bar.timeframe,
            timestamp: bar.timestamp,
            endTime: bar.end_time,
            close: bar.close
          })),
          historicalRequest: historyResponse?.result?.diagnostics?.historicalRequest || null,
          normalizationErrors: historyResponse?.result?.diagnostics?.normalization?.errors || []
        }));
      }
      const fixtureCreatedAt = confirmationBar.barTimestamp - 1;
      const fixturePlan = globalThis.FinPilotSetupPlanEngine.createSetupPlan({
        id: originalPlan.id,
        source: originalPlan.source,
        symbol: originalPlan.symbol,
        timeframe: originalPlan.timeframe,
        selected: originalPlan.anchor,
        activationAt: fixtureCreatedAt,
        expiresAt: fixtureAt + 10 * 60 * 1000,
        evaluationMode: 'bar_close',
        strategyVersion: originalPlan.strategy_version,
        battle: {
          state: originalPlan.thesis.battle_state,
          side: originalPlan.thesis.side,
          label: originalPlan.thesis.label,
          observation: originalPlan.thesis.observation,
          interpretation: originalPlan.thesis.interpretation,
          confidence: originalPlan.thesis.confidence,
          confirmation: { type: 'price_above', price: 0.0001, label: 'Live confirm' },
          invalidation: { type: 'none' }
        }
      }, fixtureCreatedAt);
      if (!fixturePlan) throw new Error('Could not build the live confirmation fixture');
      const latest = await chrome.storage.local.get(['finpilotAlertSettings']);
      await chrome.storage.local.set({
        finpilotAlertSettings: { ...(latest.finpilotAlertSettings || {}), enabled: true }
      });
      return {
        ready: true,
        evaluatedAt: fixtureAt,
        plan: fixturePlan,
        snapshot: {
          symbol: originalPlan.symbol,
          timeframe: originalPlan.timeframe,
          price: confirmationBar.close,
          capturedAt: confirmationBar.endTime,
          isBarClosed: true,
          barTimestamp: confirmationBar.bar.timestamp,
          source: 'ssi_history_live_e2e'
        }
      };
    })()`, contextId);
    if (!confirmationFixture?.ready || !confirmationFixture.plan || !confirmationFixture.snapshot) {
      throw new Error(`Could not prepare the live confirmation snapshot: ${JSON.stringify(confirmationFixture)}`);
    }

    const radarActivationExpression = `(async () => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const stored = await chrome.storage.local.get(['finpilotAlertSettings']);
      const radarEnabled = Boolean(stored.finpilotAlertSettings?.enabled);
      const radarIndicatorActive = Boolean(root?.querySelector('.fp-launcher')?.classList.contains('fp-radar-running'));
      return {
        ready: radarEnabled && radarIndicatorActive,
        radarEnabled,
        radarIndicatorActive,
        visibility: document.visibilityState
      };
    })()`;
    await Promise.all([
      waitForStoredState(pageClient, contextId, radarActivationExpression, 10000, 'first Radar activation'),
      waitForStoredState(secondClient, secondContextId, radarActivationExpression, 10000, 'second Radar activation')
    ]);
    const activeControllers = {
      first: await evaluate(pageClient, readinessExpression, contextId),
      second: await evaluate(secondClient, readinessExpression, secondContextId)
    };
    const visibleControllers = Object.entries(visibility).filter(([, state]) => state === "visible");
    if (
      visibleControllers.length < 1
      || !activeControllers.first?.radarEnabled
      || !activeControllers.second?.radarEnabled
      || !activeControllers.first?.radarIndicatorActive
      || !activeControllers.second?.radarIndicatorActive
    ) {
      throw new Error(`Radar visibility state is invalid: ${JSON.stringify({ visibility, activeControllers })}`);
    }

    const pulseRadarExpression = `(() => {
      const viewport = Array.from(document.querySelectorAll('.ag-body-viewport'))
        .map((candidate) => {
          const rect = candidate.getBoundingClientRect();
          return {
            candidate,
            rect,
            score: rect.height + Math.max(0, candidate.scrollHeight - candidate.clientHeight)
          };
        })
        .filter(({ rect }) => rect.bottom > 240 && rect.height > 180)
        .sort((left, right) => right.score - left.score)[0]?.candidate;
      if (!viewport) return false;
      const marker = document.createComment('finpilot-live-radar-pulse');
      viewport.appendChild(marker);
      marker.remove();
      return true;
    })()`;
    const pulseResults = await Promise.all([
      evaluate(pageClient, pulseRadarExpression, contextId),
      evaluate(secondClient, pulseRadarExpression, secondContextId)
    ]);
    if (!pulseResults.every(Boolean)) {
      throw new Error(`Could not pulse both Radar controllers: ${JSON.stringify(pulseResults)}`);
    }

    await sleep(2500);
    const readSampleState = (beforeAttempts, beforeSnapshots) => `(() => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      return {
        ready: true,
        visibility: document.visibilityState,
        beforeAttempts: ${beforeAttempts},
        afterAttempts: Number(root?.dataset.radarSampleAttemptCount || 0),
        beforeSnapshots: ${beforeSnapshots},
        afterSnapshots: Number(root?.dataset.radarSnapshotCount || 0),
        lastSampleItemCount: Number(root?.dataset.radarLastSampleItemCount || 0),
        lastSymbol: String(root?.dataset.radarLastSnapshotSymbol || '')
      };
    })()`;
    const sampledControllers = {
      first: await evaluate(pageClient, readSampleState(
        activeControllers.first.radarSampleAttemptCount,
        activeControllers.first.radarSnapshotCount
      ), contextId),
      second: await evaluate(secondClient, readSampleState(
        activeControllers.second.radarSampleAttemptCount,
        activeControllers.second.radarSnapshotCount
      ), secondContextId)
    };
    const unsampledVisibleControllers = Object.entries(sampledControllers).filter(([, sample]) => (
      sample.visibility === "visible" && sample.afterAttempts <= sample.beforeAttempts
    ));
    if (unsampledVisibleControllers.length) {
      throw new Error(`Visible Radar controller did not sample: ${JSON.stringify({
        sampledControllers,
        firstReadiness,
        secondReadiness,
        activeControllers,
        logs: [...pageClient.logs, ...secondClient.logs].slice(-20)
      })}`);
    }

    await evaluate(pageClient, `(async () => {
      const stored = await chrome.storage.local.get(['finpilotAlertSettings']);
      await chrome.storage.local.set({
        finpilotAlertSettings: { ...(stored.finpilotAlertSettings || {}), enabled: false }
      });
      return true;
    })()`, contextId);
    const radarDeactivationExpression = `(async () => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const stored = await chrome.storage.local.get(['finpilotAlertSettings']);
      const radarEnabled = Boolean(stored.finpilotAlertSettings?.enabled);
      const radarIndicatorActive = Boolean(root?.querySelector('.fp-launcher')?.classList.contains('fp-radar-running'));
      return {
        ready: !radarEnabled && !radarIndicatorActive,
        radarEnabled,
        radarIndicatorActive,
        visibility: document.visibilityState
      };
    })()`;
    await Promise.all([
      waitForStoredState(pageClient, contextId, radarDeactivationExpression, 10000, 'first Radar deactivation'),
      waitForStoredState(secondClient, secondContextId, radarDeactivationExpression, 10000, 'second Radar deactivation')
    ]);

    const appliedFixture = await evaluate(pageClient, `(async () => {
      const stored = await chrome.storage.local.get([
        'finpilotSetupPlans',
        'finpilotSetupReviews',
        'finpilotSetupQualityRecords',
        'finpilotAlertHistory'
      ]);
      const plans = globalThis.FinPilotSetupPlanEngine.normalizeSetupPlans(stored.finpilotSetupPlans || []);
      const index = plans.findIndex((plan) => plan.id === ${JSON.stringify(tracked.planId)});
      if (index < 0) return { ready: false, reason: 'tracked_plan_missing' };
      const fixturePlan = ${JSON.stringify(confirmationFixture.plan)};
      plans[index] = fixturePlan;
      const reviews = (stored.finpilotSetupReviews || []).filter((item) => item?.plan_id !== fixturePlan.id);
      const history = (stored.finpilotAlertHistory || []).filter((item) => item?.setup_plan_id !== fixturePlan.id);
      const qualityRecord = globalThis.FinPilotSetupQualityEngine.createSetupQualityRecord(fixturePlan, {
        symbol: fixturePlan.symbol,
        timeframe: fixturePlan.timeframe,
        price: fixturePlan.anchor?.close,
        capturedAt: fixturePlan.updated_at
      }, ${JSON.stringify(confirmationFixture.evaluatedAt)});
      if (!qualityRecord) return { ready: false, reason: 'quality_record_not_created' };
      const qualityRecords = [
        qualityRecord,
        ...(stored.finpilotSetupQualityRecords || []).filter((item) => item?.plan_id !== fixturePlan.id)
      ];
      await chrome.storage.local.set({
        finpilotSetupPlans: plans,
        finpilotSetupReviews: reviews,
        finpilotSetupQualityRecords: qualityRecords,
        finpilotAlertHistory: history
      });
      return {
        ready: true,
        planStatus: fixturePlan.status,
        qualityEvidenceCount: qualityRecord.evidence.length
      };
    })()`, contextId);
    if (!appliedFixture?.ready || appliedFixture.planStatus !== 'watching' || appliedFixture.qualityEvidenceCount !== 1) {
      throw new Error(`Could not apply the closed-bar fixture: ${JSON.stringify(appliedFixture)}`);
    }

    const evaluateClosedBarExpression = `(async () => chrome.runtime.sendMessage({
      type: 'FINPILOT_SETUP_MUTATE',
      action: 'evaluate_snapshot',
      payload: {
        snapshot: ${JSON.stringify(confirmationFixture.snapshot)},
        evaluatedAt: ${JSON.stringify(confirmationFixture.evaluatedAt)}
      }
    }))()`;
    const mutationResults = await Promise.all([
      evaluate(pageClient, evaluateClosedBarExpression, contextId),
      evaluate(secondClient, evaluateClosedBarExpression, secondContextId)
    ]);
    const changedMutationCount = mutationResults.filter((result) => result?.ok && result.result?.changed).length;
    if (
      mutationResults.some((result) => !result?.ok)
      || changedMutationCount > 1
      || mutationResults.some((result) => !result.result?.plans?.some((plan) => (
        plan.id === tracked.planId && plan.status === 'confirmed'
      )))
    ) {
      throw new Error(`Concurrent closed-bar mutation failed: ${JSON.stringify(mutationResults)}`);
    }

    let confirmed;
    try {
      confirmed = await waitForStoredState(pageClient, contextId, `(async () => {
        const stored = await chrome.storage.local.get([
          'finpilotSetupPlans',
          'finpilotSetupReviews',
          'finpilotSetupQualityRecords',
          'finpilotAlertHistory'
        ]);
        const plan = (stored.finpilotSetupPlans || []).find((item) => item?.id === ${JSON.stringify(tracked.planId)});
        const alerts = (stored.finpilotAlertHistory || []).filter((item) => item?.setup_plan_id === ${JSON.stringify(tracked.planId)});
        const review = (stored.finpilotSetupReviews || []).find((item) => item?.plan_id === ${JSON.stringify(tracked.planId)});
        const qualityRecord = (stored.finpilotSetupQualityRecords || []).find((item) => item?.plan_id === ${JSON.stringify(tracked.planId)});
        const evidenceStages = (qualityRecord?.evidence || []).map((item) => item.stage);
        return {
          ready: plan?.status === 'confirmed' && alerts.length === 1 && review?.status === 'tracking'
            && qualityRecord?.latest_plan_status === 'confirmed'
            && qualityRecord?.latest_review_status === 'tracking'
            && evidenceStages.includes('plan_transition')
            && evidenceStages.includes('review_created'),
          status: plan?.status || '',
          alertCount: alerts.length,
          reviewStatus: review?.status || '',
          qualityPlanStatus: qualityRecord?.latest_plan_status || '',
          qualityReviewStatus: qualityRecord?.latest_review_status || '',
          evidenceStages,
          eventIds: alerts.map((item) => item.event_id)
        };
      })()`, 20000, "multi-window setup confirmation");
    } catch (error) {
      const probeExpression = `(async () => {
        const stored = await chrome.storage.local.get(['finpilotSetupPlans']);
        const plan = (stored.finpilotSetupPlans || []).find((item) => item?.id === ${JSON.stringify(tracked.planId)});
        const snapshot = ${JSON.stringify(confirmationFixture.snapshot)};
        const evaluation = globalThis.FinPilotSetupPlanEngine.evaluateSetupPlan(
          plan,
          snapshot,
          ${JSON.stringify(confirmationFixture.evaluatedAt)}
        );
        return {
          snapshot,
          planStatus: plan?.status || '',
          evaluationChanged: Boolean(evaluation?.changed),
          evaluationReason: evaluation?.reason || '',
          evaluationStatus: evaluation?.plan?.status || ''
        };
      })()`;
      const firstProbe = await evaluate(pageClient, probeExpression, contextId);
      const secondProbe = await evaluate(secondClient, probeExpression, secondContextId);
      throw new Error(`${error.message}; visibility=${JSON.stringify(visibility)}; first=${JSON.stringify(firstReadiness)}; second=${JSON.stringify(secondReadiness)}; active=${JSON.stringify(activeControllers)}; mutations=${JSON.stringify(mutationResults)}; firstProbe=${JSON.stringify(firstProbe)}; secondProbe=${JSON.stringify(secondProbe)}; logs=${JSON.stringify([...pageClient.logs, ...secondClient.logs].slice(-20))}`);
    }

    await browserClient.send("Target.activateTarget", { targetId: target.id });
    await pageClient.send("Page.bringToFront");
    await sleep(500);
    await evaluate(pageClient, `(async () => {
      await chrome.storage.local.set({ finpilotExperienceMode: 'advanced' });
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        if (root?.dataset.experienceMode === 'advanced') return true;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error('Setup Coach live test could not enter Pro mode');
    })()`, contextId);
    const confirmedView = await evaluate(pageClient, `(async () => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      if (root.querySelector('.fp-chat-panel')?.classList.contains('fp-hidden')) root.querySelector('.fp-launcher')?.click();
      await new Promise((resolve) => setTimeout(resolve, 80));
      if (!root.querySelector('.fp-panel-menu')) {
        root.querySelector('.fp-chat-menu-toggle')?.click();
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
      root.querySelector('.fp-chat-menu-item[data-view="plans"]')?.click();
      await new Promise((resolve) => setTimeout(resolve, 120));
      const panel = root.querySelector('.fp-chat-panel');
      const normalizedPanelText = String(panel?.textContent || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return {
        title: root.querySelector('.fp-subview-header strong')?.textContent?.trim() || '',
        confirmedCards: root.querySelectorAll('.fp-setup-status-confirmed').length,
        reviewCards: root.querySelectorAll('.fp-setup-review').length,
        hasScorecard: Boolean(root.querySelector('.fp-setup-scorecard')),
        hasQualityLab: Boolean(root.querySelector('.fp-setup-quality-lab')),
        hasReadiness: Boolean(root.querySelector('.fp-setup-readiness')),
        readinessText: root.querySelector('.fp-setup-readiness')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
        feedbackButtons: root.querySelectorAll('.fp-setup-feedback').length,
        hasExport: Boolean(root.querySelector('.fp-setup-quality-export')),
        hasFootnote: normalizedPanelText.includes('khong phai ty le thang')
      };
    })()`, contextId);
    if (confirmedView.confirmedCards < 1) {
      throw new Error(`Plans center did not show the confirmed setup: ${JSON.stringify(confirmedView)}`);
    }
    if (
      confirmedView.reviewCards < 1
      || !confirmedView.hasScorecard
      || !confirmedView.hasQualityLab
      || !confirmedView.hasReadiness
      || !confirmedView.readinessText.includes("Đang thu dữ liệu")
      || confirmedView.feedbackButtons !== 3
      || !confirmedView.hasExport
    ) {
      throw new Error(`Setup Coach review was not visible: ${JSON.stringify(confirmedView)}`);
    }

    const feedbackSelector = `${ROOT_SELECTOR} .fp-setup-feedback[data-plan-id="${tracked.planId}"][data-feedback="useful"]`;
    const feedbackClick = await trustedClick(pageClient, contextId, feedbackSelector);
    if (!feedbackClick) {
      throw new Error("Could not click the Setup Quality useful feedback action");
    }
    const feedbackResult = await waitForStoredState(pageClient, contextId, `(async () => {
      const stored = await chrome.storage.local.get(['finpilotSetupQualityRecords']);
      const qualityRecord = (stored.finpilotSetupQualityRecords || []).find((item) => item?.plan_id === ${JSON.stringify(tracked.planId)});
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const button = root?.querySelector('.fp-setup-feedback[data-plan-id=${JSON.stringify(tracked.planId)}][data-feedback="useful"]');
      return {
        ready: qualityRecord?.feedback === 'useful' && button?.classList.contains('fp-active') && button?.getAttribute('aria-pressed') === 'true',
        feedback: qualityRecord?.feedback || '',
        active: Boolean(button?.classList.contains('fp-active')),
        evidenceCount: qualityRecord?.evidence?.length || 0
      };
    })()`, 10000, "Setup Quality feedback persistence");

    const exportClick = await trustedClick(
      pageClient,
      contextId,
      `${ROOT_SELECTOR} .fp-setup-quality-export`
    );
    if (!exportClick) {
      throw new Error("Could not trigger the Setup Quality JSON export");
    }
    const exportDeadline = Date.now() + 10000;
    let exportPath = "";
    while (Date.now() < exportDeadline) {
      const candidate = fs.readdirSync(downloadDirectory)
        .find((name) => name.endsWith(".json") && !name.endsWith(".crdownload"));
      if (candidate) {
        exportPath = path.join(downloadDirectory, candidate);
        break;
      }
      await sleep(200);
    }
    if (!exportPath) {
      throw new Error("Setup Quality export did not create a JSON file");
    }
    const exportedQuality = JSON.parse(fs.readFileSync(exportPath, "utf8"));
    const replayResult = qualityEngine.replaySetupQualityExport(exportedQuality);
    const readinessResult = qualityEngine.assessSetupQualityDataset(exportedQuality);
    const exportedRecord = exportedQuality.quality_records?.find((item) => item?.plan_id === tracked.planId);
    if (
      exportedQuality.format !== "finpilot_setup_quality"
      || exportedRecord?.feedback !== "useful"
      || !replayResult?.ok
      || replayResult.scope !== "transition_status_v1"
      || replayResult.metrics_replayed !== false
      || readinessResult.status !== "insufficient_data"
      || readinessResult.profitability_supported !== false
      || readinessResult.counts.total_records !== 1
      || readinessResult.coverage.explicit_provenance_rate !== 1
    ) {
      throw new Error(`Setup Quality export/replay failed: ${JSON.stringify({ exportedRecord, replayResult, readinessResult })}`);
    }
    const qualityExport = {
      recordCount: exportedQuality.quality_records.length,
      feedback: exportedRecord.feedback,
      evidenceCount: exportedRecord.evidence.length,
      replayScope: replayResult.scope,
      metricsReplayed: replayResult.metrics_replayed,
      replayMatched: replayResult.matched,
      replayTotalEvidence: replayResult.total_evidence,
      readinessStatus: readinessResult.status,
      profitabilitySupported: readinessResult.profitability_supported,
      explicitProvenanceRate: readinessResult.coverage.explicit_provenance_rate
    };

    const screenshot = await pageClient.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false
    });
    fs.writeFileSync(SCREENSHOT_PATH, Buffer.from(screenshot.result.data, "base64"));

    console.log(JSON.stringify({
      ok: true,
      ai: aiResult,
      tracked,
      stabilized,
      watchingView,
      reloaded,
      confirmed,
      confirmedView,
      feedbackResult,
      qualityExport,
      multiWindow: {
        visibility,
        firstReadiness,
        secondReadiness,
        activeControllers,
        pulseResults,
        sampledControllers,
        ...confirmed
      },
      screenshot: SCREENSHOT_PATH
    }, null, 2));
  } finally {
    if (secondTarget?.id || secondTarget?.targetId) {
      try {
        await browserClient.send("Target.closeTarget", { targetId: secondTarget.id || secondTarget.targetId });
      } catch (_error) {
        // The caller will close the entire temporary browser process.
      }
    }
    if (contextId && storageBackup) {
      try {
        await evaluate(pageClient, `(async () => {
          const keys = ${JSON.stringify(STORAGE_KEYS)};
          const backup = ${JSON.stringify(storageBackup)};
          await chrome.storage.local.remove(keys);
          const values = Object.fromEntries(backup.presentKeys.map((key) => [key, backup.values[key]]));
          if (Object.keys(values).length) await chrome.storage.local.set(values);
          return true;
        })()`, contextId);
      } catch (_error) {
        // The temporary browser profile is deleted by the caller as a final fallback.
      }
    }
    try {
      await browserClient.send("Browser.setDownloadBehavior", {
        behavior: "deny",
        eventsEnabled: false
      });
    } catch (_error) {
      // The temporary browser profile is removed by the caller.
    }
    secondClient?.close();
    pageClient.close();
    browserClient.close();
    fs.rmSync(downloadDirectory, { recursive: true, force: true });
    await sleep(80);
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
