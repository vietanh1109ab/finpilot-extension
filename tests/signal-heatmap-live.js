const fs = require("fs");
const crypto = require("crypto");

const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";
const LIVE_REQUIRED = process.env.FINPILOT_LIVE_REQUIRED === "1";
const TEMP_PROFILE_ONLY = process.env.FINPILOT_E2E_TEMP_PROFILE === "1";
const TEST_SETUP_TRACK = process.env.FINPILOT_TEST_SETUP_TRACK === "1";
const START_RANGE = String(process.env.FINPILOT_SIGNAL_RANGE || "").trim().toLowerCase();
const LIVE_SYMBOL = String(process.env.FINPILOT_LIVE_SYMBOL || "FPT").trim().toUpperCase();
const SCREENSHOT_PATH = process.env.FINPILOT_SIGNAL_SCREENSHOT || "C:\\Temp\\finpilot-signal-beacons.png";
const SETUP_STORAGE_KEYS = [
  "finpilotAlertSettings",
  "finpilotAlertHistory",
  "finpilotAlertEmailStatuses",
  "finpilotSetupPlans",
  "finpilotSetupReviews",
  "finpilotSetupQualityRecords"
];

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const contexts = [];
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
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
    contexts,
    send(method, params = {}) {
      const callId = ++id;
      ws.send(JSON.stringify({ id: callId, method, params }));
      return new Promise((resolve) => pending.set(callId, resolve));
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

async function dispatchTrustedClick(client, point) {
  await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 });
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1 });
}

function skipOrFail(message) {
  if (LIVE_REQUIRED) throw new Error(message);
  console.log(`SKIP: ${message}`);
}

async function findFinPilotContext(client, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const contextIds = [...new Set(client.contexts.map((context) => context.id))];
    for (const contextId of contextIds) {
      try {
        const state = await evaluate(client, `(() => ({
          top: window.top === window,
          href: location.href,
          hasRoot: Boolean(document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"]')),
          hasBridge: Boolean(window.FinPilotTradingViewBridge?.requestSignalSnapshot)
        }))()`, contextId);
        if (state?.top && state.hasRoot && state.hasBridge) return contextId;
      } catch (_error) {
        // Ignore transient or inaccessible frame contexts.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return null;
}

async function activateRangeControlInFrame(client, label) {
  const contextIds = [...new Set(client.contexts.map((context) => context.id))];
  const normalizedLabel = String(label || "").trim().toLowerCase();
  for (const contextId of contextIds) {
    try {
      const result = await evaluate(client, `(() => {
        if (window.top === window) return { found: false, top: true };
        const label = ${JSON.stringify(normalizedLabel)};
        const match = Array.from(document.querySelectorAll('*'))
          .map((node) => ({
            node,
            text: String(node.textContent || '').trim().replace(/\\s+/g, '').toLowerCase(),
            rect: node.getBoundingClientRect()
          }))
          .filter(({ text, rect }) => text === label
            && rect.width > 8 && rect.width < 70
            && rect.height > 8 && rect.height < 44
            && rect.left < innerWidth * 0.65
            && rect.top > innerHeight * 0.55)
          .sort((left, right) => (left.rect.width * left.rect.height) - (right.rect.width * right.rect.height))[0];
        if (!match) return { found: false, top: false, href: location.href };
        match.node.dispatchEvent(new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          button: 0
        }));
        match.node.click();
        return {
          found: true,
          top: false,
          href: location.href,
          text: match.text,
          rect: {
            left: match.rect.left,
            top: match.rect.top,
            width: match.rect.width,
            height: match.rect.height
          }
        };
      })()`, contextId);
      if (result?.found) return { ...result, contextId };
    } catch (_error) {
      // Ignore transient frame contexts while TradingView rerenders.
    }
  }
  return { found: false };
}

async function pollSignalImmediate(client, contextId, timeoutMs = 2500) {
  const deadline = Date.now() + timeoutMs;
  let state = { status: "", markerCount: 0 };
  while (Date.now() < deadline) {
    state = await evaluate(client, `(() => {
      const root = document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"]');
      return {
        status: root?.querySelector('.fp-signal-status')?.textContent?.trim() || '',
        markerCount: root?.querySelectorAll('.fp-signal-marker').length || 0
      };
    })()`, contextId);
    if ((state.status && state.status.includes("Đang đổi khung")) || state.markerCount === 0) return state;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return state;
}

async function waitForSignalRefresh(client, contextId, timeoutMs = 8000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const state = await evaluate(client, `(() => {
      const root = document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"]');
      return {
        status: root?.querySelector('.fp-signal-status')?.textContent?.trim() || '',
        markerCount: root?.querySelectorAll('.fp-signal-marker').length || 0
      };
    })()`, contextId);
    if (state.markerCount > 0 || (state.status
      && !state.status.includes('Đang đổi')
      && !state.status.includes('Đang cập nhật')
      && !state.status.includes('Đang đọc'))) {
      return { refreshed: true, elapsedMs: Date.now() - startedAt, ...state };
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return { refreshed: false, elapsedMs: Date.now() - startedAt };
}

async function main() {
  if (!TEMP_PROFILE_ONLY) {
    throw new Error("FINPILOT_E2E_TEMP_PROFILE=1 is required; the signal renderer probe uses a temporary debug capability");
  }
  let targets;
  try {
    const response = await fetch(`${CDP_URL}/json`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    targets = await response.json();
  } catch (error) {
    skipOrFail(`Không kết nối được Brave CDP 9223: ${error.message || error}`);
    return;
  }

  const page = targets.find((target) => target.type === "page" && target.url.includes("iboard.ssi.com.vn"));
  if (!page) {
    skipOrFail("Không có tab iBoard đang mở trên Brave CDP 9223.");
    return;
  }

  const client = await connect(page.webSocketDebuggerUrl);
  let contextId = null;
  let storageBackup = null;
  let debugBackup = null;
  const debugToken = crypto.randomBytes(32).toString("hex");
  try {
    await client.send("Runtime.enable");
    await client.send("Page.enable");
    await client.send("Page.bringToFront");
    contextId = await findFinPilotContext(client);
    if (!contextId) {
      throw new Error("FinPilot extension context was not ready before installing the signal debug capability.");
    }
    debugBackup = await evaluate(client, `(async () => {
      const stored = await chrome.storage.local.get(['finpilotE2eDebug']);
      return {
        present: Object.prototype.hasOwnProperty.call(stored, 'finpilotE2eDebug'),
        value: stored.finpilotE2eDebug || null
      };
    })()`, contextId);
    await evaluate(client, `chrome.storage.local.set({
      finpilotE2eDebug: {
        enabled: true,
        token: ${JSON.stringify(debugToken)},
        expires_at: Date.now() + 10 * 60 * 1000
      }
    })`, contextId);
    await client.send("Page.reload", { ignoreCache: true });
    await new Promise((resolve) => setTimeout(resolve, 4000));
    contextId = await findFinPilotContext(client);
    if (!contextId) {
      throw new Error("Tab iBoard có mở nhưng không tìm thấy FinPilot 0.13.2/TradingView bridge trong isolated world.");
    }
    const debugDeadline = Date.now() + 15000;
    while (Date.now() < debugDeadline) {
      const ready = await evaluate(client, `document.documentElement.dataset.finpilotDebug === 'ready'`, contextId);
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const debugReady = await evaluate(client, `document.documentElement.dataset.finpilotDebug === 'ready'`, contextId);
    if (!debugReady) {
      throw new Error("Temporary signal renderer debug capability was not installed.");
    }
    await evaluate(client, `(() => {
      window.__finpilotBridgeLeakAudit = [];
      window.addEventListener('message', (event) => {
        const message = event.data;
        if (message?.source === 'finpilot-tv-isolated' || message?.source === 'finpilot-tv-main') {
          window.__finpilotBridgeLeakAudit.push({
            source: message.source,
            type: String(message.type || ''),
            hasCredential: Boolean(message.requestToken)
          });
        }
      });
      for (const type of ['finpilot:tradingview-bars', 'finpilot:tradingview-signals']) {
        window.addEventListener(type, () => {
          window.__finpilotBridgeLeakAudit.push({ source: 'dom-custom-event', type, hasCredential: false });
        });
      }
      return true;
    })()`);
    if (TEST_SETUP_TRACK) {
      storageBackup = await evaluate(client, `(async () => {
        const keys = ${JSON.stringify(SETUP_STORAGE_KEYS)};
        const stored = await chrome.storage.local.get(keys);
        return {
          values: stored,
          presentKeys: keys.filter((key) => Object.prototype.hasOwnProperty.call(stored, key))
        };
      })()`, contextId);
    }
    const chartPreparation = await evaluate(client, `(() => {
      const root = document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"]');
      if (root?.querySelector('.fp-signal-chart-toggle')) {
        return { ready: true, alreadyOpen: true, symbol: ${JSON.stringify(LIVE_SYMBOL)} };
      }
      const symbolCell = Array.from(document.querySelectorAll('.ag-cell[col-id="stockSymbol"]')).find((cell) => (
        String(cell.textContent || '').trim() === ${JSON.stringify(LIVE_SYMBOL)}
      )) || Array.from(document.querySelectorAll('*')).find((node) => {
        const rect = node.getBoundingClientRect();
        return node.children.length === 0
          && String(node.textContent || '').trim() === ${JSON.stringify(LIVE_SYMBOL)}
          && rect.width > 15 && rect.height > 10 && rect.top > 250 && rect.left < 180;
      });
      if (!symbolCell) return { ready: false, reason: 'symbol_cell_missing' };
      symbolCell.scrollIntoView({ block: 'center', inline: 'center' });
      symbolCell.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      const rect = symbolCell.getBoundingClientRect();
      return {
        ready: true,
        alreadyOpen: false,
        point: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      };
    })()`, contextId);
    if (!chartPreparation?.ready) {
      throw new Error(`Could not prepare chart ${LIVE_SYMBOL}: ${JSON.stringify(chartPreparation)}`);
    }
    if (!chartPreparation.alreadyOpen && chartPreparation.point) {
      await dispatchTrustedClick(client, chartPreparation.point);
      await evaluate(client, "window.dispatchEvent(new Event('resize')); true", contextId);
    }
    const chartState = await evaluate(client, `(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        const root = document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"]');
        if (root?.querySelector('.fp-signal-chart-toggle')) {
          return { ready: true, symbol: ${JSON.stringify(LIVE_SYMBOL)} };
        }
        window.dispatchEvent(new Event('resize'));
        await sleep(200);
      }
      const root = document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"]');
      const charts = Array.from(document.querySelectorAll('iframe, canvas, svg, [class*="chart" i], [id*="chart" i]'))
        .map((node) => node.getBoundingClientRect())
        .filter((rect) => rect.width >= 420 && rect.height >= 240 && rect.top < innerHeight - 80);
      return {
        ready: false,
        reason: 'signal_toggle_not_ready',
        docked: root?.dataset?.docked || '',
        signalLayerClass: root?.querySelector('.fp-signal-layer')?.className || '',
        chartCount: charts.length,
        chartSample: charts.slice(0, 2).map((rect) => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height }))
      };
    })()`, contextId);
    if (!chartState?.ready) {
      throw new Error(`Could not open chart ${LIVE_SYMBOL}: ${JSON.stringify({ chartPreparation, chartState })}`);
    }

    let startRange = { requested: START_RANGE, found: false };
    if (START_RANGE) {
      startRange = await activateRangeControlInFrame(client, START_RANGE);
      if (startRange.found) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
    }

    let result = await evaluate(client, `(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const root = document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"]');
      const bridge = window.FinPilotTradingViewBridge;
      if (!root || !bridge?.requestSignalSnapshot) {
        return { status: 'extension_missing', reason: 'FinPilot hoặc signal bridge chưa sẵn sàng.' };
      }

      const getSignalToggle = async () => {
        const deadline = Date.now() + 2000;
        while (Date.now() < deadline) {
          const toggle = root.querySelector('.fp-signal-chart-toggle');
          if (toggle) return toggle;
          await sleep(50);
        }
        return null;
      };

      let toggle = await getSignalToggle();
      if (!toggle) return { status: 'extension_missing', reason: 'Không tìm thấy công tắc Tín hiệu ON/OFF trên toolbar chart.' };
      const initiallyEnabled = toggle.getAttribute('aria-pressed') === 'true';
      if (initiallyEnabled) {
        toggle.click();
        await sleep(120);
        toggle = await getSignalToggle();
      }
      const offToolbarState = {
        toggleText: toggle?.textContent?.replace(/\s+/g, ' ').trim() || '',
        legendCount: root.querySelectorAll('.fp-signal-legend').length
      };
      const restoreSignalState = async () => {
        if (initiallyEnabled) return;
        const currentToggle = await getSignalToggle();
        if (currentToggle?.getAttribute('aria-pressed') === 'true') {
          currentToggle.click();
          await sleep(80);
        }
      };

      let latestSnapshot = null;
      let snapshotCount = 0;
      const unsubscribe = bridge.subscribe((event) => {
        if (event?.type !== 'signals') return;
        const detail = event.payload;
        const mapping = detail?.visual_mapping;
        if (!mapping || mapping.schema_version !== 'finpilot-signal-coordinate-v1') return;
        snapshotCount += 1;
        if (!latestSnapshot || detail.frame_kind === 'tradingview-frame') latestSnapshot = detail;
      });
      toggle?.click();
      await sleep(120);
      const onToolbarState = {
        toggleText: root.querySelector('.fp-signal-chart-toggle')?.textContent?.replace(/\s+/g, ' ').trim() || '',
        legendCount: root.querySelectorAll('.fp-signal-legend').length
      };

      const deadline = Date.now() + 25000;
      let nextSnapshotRetryAt = Date.now() + 1200;
      let markerElements = [];
      while (Date.now() < deadline) {
        if (!latestSnapshot && Date.now() >= nextSnapshotRetryAt) {
          try {
            bridge.requestSignalSnapshot();
          } catch (_error) {
            // A retry is best-effort; the normal toolbar request remains authoritative.
          }
          nextSnapshotRetryAt = Date.now() + 1800;
        }
        markerElements = Array.from(root.querySelectorAll('.fp-signal-layer:not(.fp-hidden) .fp-signal-marker'));
        if (latestSnapshot && markerElements.length > 0) break;
        await sleep(120);
      }
      let mapping = latestSnapshot?.visual_mapping;
      if (!mapping) {
        unsubscribe();
        await restoreSignalState();
        return {
          status: 'no_snapshot',
          reason: 'Không nhận được coordinate snapshot trong 25 giây; hãy mở chart có ít nhất 20 nến.',
          snapshotCount
        };
      }
      if (String(mapping.snapshot_id || '') !== String(latestSnapshot.request_id || '')) {
        unsubscribe();
        await restoreSignalState();
        return { status: 'invalid_mapping', reason: 'snapshot_id không khớp request_id.' };
      }
      let positions = Array.isArray(mapping.positions) ? mapping.positions : [];
      let finitePositions = positions.filter((position) => (
        Number.isFinite(Number(position?.x_px)) && Number.isFinite(Number(position?.x_ratio))
      ));
      if (!Number.isFinite(Number(mapping.bar_spacing_px)) || finitePositions.length !== positions.length || !positions.length) {
        unsubscribe();
        await restoreSignalState();
        return { status: 'invalid_mapping', reason: 'visual_mapping có vị trí hoặc spacing không hữu hạn.' };
      }
      let rendererProbe = { used: false, natural_marker_count: markerElements.length };
      if (!markerElements.length) {
        const signalEngine = globalThis.FinPilotSignalEngine;
        const probeMarkers = signalEngine?.buildSignalMarkers?.(
          latestSnapshot,
          Math.max(300, Number(mapping.plot_width_px) || 0),
          { maxMarkers: 3, minScore: -999 }
        ) || [];
        const scoreSample = signalEngine?.scoreBars?.(latestSnapshot.bars || [], { minScore: -999 }) || [];
        rendererProbe = {
          used: true,
          source: 'live_chart_snapshot',
          natural_marker_count: 0,
          candidate_count: scoreSample.length,
          probe_marker_count: probeMarkers.length,
          top_scores: scoreSample
            .map((item) => Number(item?.score))
            .filter(Number.isFinite)
            .sort((left, right) => right - left)
            .slice(0, 5)
        };
        if (probeMarkers.length > 0) {
          const debugResult = await new Promise((resolve) => {
            const requestId = 'signal-render-' + Date.now();
            const timeout = setTimeout(() => {
              window.removeEventListener('message', onMessage);
              resolve({ ok: false, reason: 'debug_timeout' });
            }, 5000);
            function onMessage(event) {
              const message = event.data;
              if (message?.source !== 'finpilot-debug-response' || message.request_id !== requestId) return;
              clearTimeout(timeout);
              window.removeEventListener('message', onMessage);
              resolve(message);
            }
            window.addEventListener('message', onMessage);
            window.postMessage({
              source: 'finpilot-debug-request',
              token: ${JSON.stringify(debugToken)},
              type: 'render-signal-payload',
              request_id: requestId,
              payload: latestSnapshot
            }, '*');
          });
          rendererProbe.debug_result = debugResult;
          markerElements = Array.from(root.querySelectorAll('.fp-signal-layer:not(.fp-hidden) .fp-signal-marker'));
        }
        rendererProbe.rendered_marker_count = markerElements.length;
        mapping = latestSnapshot?.visual_mapping;
        positions = Array.isArray(mapping?.positions) ? mapping.positions : [];
        finitePositions = positions.filter((position) => (
          Number.isFinite(Number(position?.x_px)) && Number.isFinite(Number(position?.x_ratio))
        ));
      }
      unsubscribe();
      if (!markerElements.length) {
        await restoreSignalState();
        return {
          status: 'no_markers',
          reason: 'Snapshot hợp lệ nhưng không có signal đủ điểm và renderer probe cũng không tạo được marker từ nến thật.',
          requestId: latestSnapshot.request_id,
          positionCount: positions.length,
          rendererProbe
        };
      }
      if (
        !mapping
        || String(mapping.snapshot_id || '') !== String(latestSnapshot.request_id || '')
        || !Number.isFinite(Number(mapping.bar_spacing_px))
        || finitePositions.length !== positions.length
        || !positions.length
      ) {
        await restoreSignalState();
        return { status: 'invalid_mapping', reason: 'Renderer probe không giữ được coordinate snapshot hợp lệ.' };
      }

      const layer = root.querySelector('.fp-signal-layer');
      const layerRect = layer.getBoundingClientRect();
      const lastPosition = positions[positions.length - 1];
      const spacingRatio = Number(mapping.bar_spacing_px) / Math.max(1, layerRect.width);
      const toleranceRatio = 2 / Math.max(1, layerRect.width);
      const maximumRightRatio = Number(lastPosition.x_ratio) + spacingRatio * 0.5 + toleranceRatio;
      const markers = markerElements.map((marker) => {
        const rect = marker.getBoundingClientRect();
        return {
          title: marker.getAttribute('title') || '',
          primary: marker.classList.contains('fp-signal-marker-primary'),
          height_px: rect.height,
          has_beacon: Boolean(marker.querySelector('.fp-signal-beacon')),
          has_rail: Boolean(marker.querySelector('.fp-signal-rail')),
          has_stem: Boolean(marker.querySelector('.fp-signal-stem')),
          rank: Number(marker.querySelector('.fp-signal-rank')?.textContent || 0),
          left_ratio: (rect.left - layerRect.left) / layerRect.width,
          center_ratio: ((rect.left + rect.width / 2) - layerRect.left) / layerRect.width,
          right_ratio: (rect.right - layerRect.left) / layerRect.width,
          covers_real_bar: finitePositions.some((position) => {
            const ratio = Number(position.x_ratio);
            return ratio >= ((rect.left - layerRect.left - 2) / layerRect.width)
              && ratio <= ((rect.right - layerRect.left + 2) / layerRect.width);
          })
        };
      });
      const violations = markers.filter((marker) => (
        !Number.isFinite(marker.center_ratio)
        || !Number.isFinite(marker.right_ratio)
        || !marker.covers_real_bar
        || !marker.has_beacon
        || !marker.has_rail
        || !marker.has_stem
        || !Number.isInteger(marker.rank)
        || marker.rank < 1
        || marker.height_px > 32
        || marker.center_ratio > Number(lastPosition.x_ratio) + toleranceRatio
      ));

      const primaryCount = markers.filter((marker) => marker.primary).length;
      if (markerElements.length > 3 || primaryCount !== 1) {
        violations.push({
          reason: 'invalid_beacon_hierarchy',
          marker_count: markerElements.length,
          primary_count: primaryCount
        });
      }
      if (offToolbarState.legendCount !== 0
        || !offToolbarState.toggleText.includes('OFF')
        || onToolbarState.legendCount !== 1
        || !onToolbarState.toggleText.includes('ON')) {
        violations.push({ reason: 'chart_toolbar_toggle_contract_failed', offToolbarState, onToolbarState });
      }

      let setupTrack = { tested: false };
      if (${TEST_SETUP_TRACK ? "true" : "false"}) {
        const stored = await chrome.storage.local.get(['finpilotAlertHistory']);
        const history = (stored.finpilotAlertHistory || []).filter((item) => !item?.setup_plan_id);
        await chrome.storage.local.set({
          finpilotSetupPlans: [],
          finpilotSetupReviews: [],
          finpilotSetupQualityRecords: [],
          finpilotAlertHistory: history
        });
        await sleep(120);
        const trackButtons = Array.from(root.querySelectorAll('.fp-signal-layer:not(.fp-hidden) .fp-signal-track'));
        const trackButton = trackButtons.find((button) => !button.disabled);
        if (!trackButton || trackButtons.length !== markerElements.length) {
          const historicalGuarded = trackButtons.length === markerElements.length
            && trackButtons.length > 0
            && trackButtons.every((button) => button.disabled);
          setupTrack = {
            tested: true,
            saved: false,
            historicalGuarded,
            trackButtonCount: trackButtons.length
          };
          if (!historicalGuarded) {
            violations.push({ reason: 'beacon_setup_track_controls_missing', track_button_count: trackButtons.length });
          }
        } else {
          const trackRect = trackButton.getBoundingClientRect();
          setupTrack = {
            tested: true,
            pendingTrustedClick: true,
            trackButtonCount: trackButtons.length,
            point: { x: trackRect.left + trackRect.width / 2, y: trackRect.top + trackRect.height / 2 }
          };
        }
      }

      root.querySelector('.fp-widget-close')?.click();
      const chatClose = root.querySelector('.fp-chat-close');
      chatClose?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      await sleep(80);

      return {
        status: violations.length ? 'future_whitespace_violation' : 'ok',
        restoreAfterCapture: !initiallyEnabled,
        requestId: latestSnapshot.request_id,
        snapshotId: mapping.snapshot_id,
        snapshotCount,
        positionCount: positions.length,
        markerCount: markers.length,
        primaryCount,
        rendererProbe,
        setupTrack,
        offToolbarState,
        onToolbarState,
        maxMarkerHeightPx: Math.max(...markers.map((marker) => marker.height_px)),
        rangeRefresh: { supported: false },
        lastDataXRatio: Number(lastPosition.x_ratio),
        barSpacingPx: Number(mapping.bar_spacing_px),
        maximumRightRatio,
        maxMarkerCenterRatio: Math.max(...markers.map((marker) => marker.center_ratio)),
        maxMarkerRightRatio: Math.max(...markers.map((marker) => marker.right_ratio)),
        violations
      };
    })()`, contextId);

    const bridgeLeakAudit = await evaluate(client, `(() => {
      const observed = Array.isArray(window.__finpilotBridgeLeakAudit) ? window.__finpilotBridgeLeakAudit : [];
      return {
        observedCount: observed.length,
        observedTypes: observed.slice(0, 8).map((item) => item.type),
        credentialExposureCount: observed.filter((item) => item.hasCredential).length
      };
    })()`);
    if (bridgeLeakAudit.observedCount > 0 || bridgeLeakAudit.credentialExposureCount > 0) {
      throw new Error(`Page world observed FinPilot bridge traffic: ${JSON.stringify(bridgeLeakAudit)}`);
    }
    result.bridgeLeakAudit = bridgeLeakAudit;

    if (result?.setupTrack?.pendingTrustedClick) {
      await dispatchTrustedClick(client, result.setupTrack.point);
      const setupTrack = await evaluate(client, `(async () => {
        const deadline = Date.now() + 10000;
        while (Date.now() < deadline) {
          const stored = await chrome.storage.local.get(['finpilotSetupPlans', 'finpilotAlertSettings']);
          const plan = (stored.finpilotSetupPlans || []).find((item) => item?.source === 'battle_beacon');
          if (plan) {
            return {
              tested: true,
              saved: true,
              planId: plan.id,
              symbol: plan.symbol,
              status: plan.status,
              evaluationMode: plan.evaluation_mode,
              strategyVersion: plan.strategy_version,
              inputDigest: plan.input_digest,
              radarEnabled: Boolean(stored.finpilotAlertSettings?.enabled),
              buttonDisabled: Boolean(document.elementFromPoint(${result.setupTrack.point.x}, ${result.setupTrack.point.y})?.closest('.fp-signal-track')?.disabled)
            };
          }
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        return { tested: true, saved: false };
      })()`, contextId);
      result.setupTrack = setupTrack;
      if (
        !setupTrack.saved
        || !setupTrack.radarEnabled
        || !setupTrack.buttonDisabled
        || setupTrack.evaluationMode !== 'bar_close'
        || !setupTrack.strategyVersion
        || !/^fnv1a32:[a-z0-9]+$/.test(setupTrack.inputDigest || '')
      ) {
        result.status = 'beacon_setup_track_failed';
        result.violations.push({ reason: 'beacon_setup_track_failed', setupTrack });
      }
    }

    if (result?.status === "ok") {
      const screenshot = await client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      fs.writeFileSync(SCREENSHOT_PATH, Buffer.from(screenshot.result.data, "base64"));
      const rangeStartedAt = Date.now();
      let targetRange = await activateRangeControlInFrame(client, "5d");
      let immediate = { status: "", markerCount: 0 };
      let refreshed = { refreshed: false, elapsedMs: 0 };
      let rangeAttempts = 0;
      // TradingView occasionally swallows the synthetic click; re-activate instead of
      // failing on the first silent attempt.
      for (let attempt = 1; attempt <= 3 && targetRange.found; attempt += 1) {
        rangeAttempts = attempt;
        if (attempt > 1) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          targetRange = await activateRangeControlInFrame(client, "5d");
          if (!targetRange.found) break;
        }
        immediate = await pollSignalImmediate(client, contextId, 2500);
        if ((immediate.status && immediate.status.includes("Đang đổi khung")) || immediate.markerCount === 0) {
          refreshed = await waitForSignalRefresh(client, contextId);
          break;
        }
      }
      if (targetRange.found) {
        result.rangeRefresh = {
          supported: true,
          target: targetRange,
          attempts: rangeAttempts,
          immediate_status: immediate.status,
          immediate_marker_count: immediate.markerCount,
          refreshed: refreshed.refreshed,
          elapsed_ms: refreshed.elapsedMs || (Date.now() - rangeStartedAt)
        };
        if (!immediate.status.includes("Đang đổi khung") || immediate.markerCount !== 0 || !refreshed.refreshed) {
          result.status = "range_refresh_contract_failed";
          result.violations.push({ reason: "range_refresh_contract_failed", ...result.rangeRefresh });
        }
        const restoreRange = await activateRangeControlInFrame(client, "1d");
        if (restoreRange.found) {
          await waitForSignalRefresh(client, contextId);
        }
      }
    }

    if (["no_snapshot", "no_markers"].includes(result?.status)) {
      skipOrFail(`${result.reason} ${JSON.stringify(result)}`);
      return;
    }
    if (result?.status !== "ok") {
      throw new Error(result?.reason || `Signal heatmap live failed: ${JSON.stringify(result)}`);
    }
    if (result.restoreAfterCapture) {
      await evaluate(client, `(async () => {
        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const root = document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"]');
        const toggle = root?.querySelector('.fp-signal-chart-toggle');
        if (toggle?.getAttribute('aria-pressed') === 'true') toggle.click();
      })()`, contextId);
    }
    console.log(JSON.stringify({ ok: true, chartState, startRange, ...result, screenshot: SCREENSHOT_PATH }, null, 2));
  } finally {
    if (contextId && storageBackup) {
      try {
        await evaluate(client, `(async () => {
          const keys = ${JSON.stringify(SETUP_STORAGE_KEYS)};
          const backup = ${JSON.stringify(storageBackup)};
          await chrome.storage.local.remove(keys);
          const values = Object.fromEntries(backup.presentKeys.map((key) => [key, backup.values[key]]));
          if (Object.keys(values).length) await chrome.storage.local.set(values);
          return true;
        })()`, contextId);
      } catch (_error) {
        // Callers should still prefer the temporary E2E profile wrapper.
      }
    }
    if (contextId && debugBackup) {
      try {
        await evaluate(client, `(async () => {
          const backup = ${JSON.stringify(debugBackup)};
          if (backup.present) {
            await chrome.storage.local.set({ finpilotE2eDebug: backup.value });
          } else {
            await chrome.storage.local.remove(['finpilotE2eDebug']);
          }
          return true;
        })()`, contextId);
      } catch (_error) {
        // The temporary runner deletes the whole profile after the test.
      }
    }
    client.close();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
