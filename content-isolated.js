(function () {
  "use strict";

  const INSTALL_FLAG = "__finpilotTradingViewIsolatedInstalled";
  const SOURCE_MAIN = "finpilot-tv-main";
  const SOURCE_ISOLATED = "finpilot-tv-isolated";
  const RESPONSE_TYPE = "FINPILOT_TV_BARS";
  const ERROR_TYPE = "FINPILOT_TV_ERROR";
  const REQUEST_TYPE = "FINPILOT_TV_EXTRACT_REQUEST";
  const HISTORICAL_REQUEST_TYPE = "FINPILOT_TV_HISTORICAL_REQUEST";
  const SIGNAL_REQUEST_TYPE = "FINPILOT_TV_SIGNAL_REQUEST";
  const SIGNAL_RESPONSE_TYPE = "FINPILOT_TV_SIGNAL_BARS";
  const HISTORICAL_TIMEOUT_MS = 7000;
  const REQUEST_TOKEN_TTL_MS = 12000;
  const MAX_TRACKED_RESPONSES = 200;
  const seenResponses = new Set();
  const pendingMissTimers = new Map();
  const pendingHistoricalRequests = new Map();
  const pendingRequestTokens = new Map();
  const pendingRequestSequences = new Map();
  const pendingRequestContexts = new Map();
  const bridgeSubscribers = new Set();
  const MAX_BRIDGE_BARS = 900;
  const MAX_BRIDGE_CLUSTER_BARS = 120;
  let nextRequestSequence = 1;

  if (window[INSTALL_FLAG]) {
    return;
  }

  Object.defineProperty(window, INSTALL_FLAG, {
    value: true,
    configurable: false,
    enumerable: false
  });

  window.addEventListener("message", handleMainWorldMessage, false);

  window.FinPilotTradingViewBridge = {
    requestExtractionAtPoint(clientX, clientY) {
      const { requestId, requestToken, requestSequence } = createRequestCredentials("manual", {
        responseType: RESPONSE_TYPE
      });
      broadcastExtractionRequest(window, requestId, requestToken, requestSequence, clientX, clientY, clientX, clientY, 0);
      return requestId;
    },
    requestExtractionForRange(startClientX, startClientY, endClientX, endClientY) {
      const { requestId, requestToken, requestSequence } = createRequestCredentials("cluster", {
        responseType: RESPONSE_TYPE
      });
      broadcastRangeExtractionRequest(
        window,
        requestId,
        requestToken,
        requestSequence,
        startClientX,
        startClientY,
        endClientX,
        endClientY,
        startClientX,
        startClientY,
        endClientX,
        endClientY,
        0
      );
      return requestId;
    },
    requestExtractionForDate(options = {}) {
      const request = {
        symbol: normalizeSymbol(options.symbol),
        timeframe: options.timeframe || "1D",
        dateKey: String(options.dateKey || "")
      };
      const { requestId, requestToken, requestSequence } = createRequestCredentials("historical", {
        responseType: RESPONSE_TYPE,
        symbol: request.symbol,
        timeframe: request.timeframe,
        dateKey: request.dateKey
      });

      return new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => {
          const pending = pendingHistoricalRequests.get(requestId);
          const lastError = pending?.lastError;
          pendingHistoricalRequests.delete(requestId);
          pendingRequestTokens.delete(requestId);
          pendingRequestSequences.delete(requestId);
          pendingRequestContexts.delete(requestId);
          reject(new Error("Không đọc được nến lịch sử từ TradingView trong thời gian cho phép."));
        }, HISTORICAL_TIMEOUT_MS);

        pendingHistoricalRequests.set(requestId, { resolve, reject, timer, lastError: null, requestToken, requestSequence });
        broadcastHistoricalRequest(window, requestId, requestToken, requestSequence, request, 0);
      });
    },
    requestSignalSnapshot() {
      const { requestId, requestToken, requestSequence } = createRequestCredentials("signals", {
        responseType: SIGNAL_RESPONSE_TYPE
      });
      broadcastSignalRequest(window, requestId, requestToken, requestSequence, 0);
      return requestId;
    },
    releaseRequest(requestId) {
      pendingRequestTokens.delete(String(requestId || ""));
      pendingRequestSequences.delete(String(requestId || ""));
      pendingRequestContexts.delete(String(requestId || ""));
    },
    subscribe(listener) {
      if (typeof listener !== "function") {
        return () => {};
      }
      bridgeSubscribers.add(listener);
      return () => bridgeSubscribers.delete(listener);
    }
  };

  function createRequestCredentials(prefix, context = {}) {
    const requestId = `${prefix}-${Date.now()}-${createSecureToken(8)}`;
    const requestToken = createSecureToken(32);
    const requestSequence = nextRequestSequence;
    nextRequestSequence = nextRequestSequence >= Number.MAX_SAFE_INTEGER ? 1 : nextRequestSequence + 1;
    pendingRequestTokens.set(requestId, requestToken);
    pendingRequestSequences.set(requestId, requestSequence);
    pendingRequestContexts.set(requestId, { ...context });
    while (pendingRequestTokens.size > 100) {
      const oldestRequestId = pendingRequestTokens.keys().next().value;
      pendingRequestTokens.delete(oldestRequestId);
      pendingRequestSequences.delete(oldestRequestId);
      pendingRequestContexts.delete(oldestRequestId);
    }
    window.setTimeout(() => {
      pendingRequestTokens.delete(requestId);
      pendingRequestSequences.delete(requestId);
      pendingRequestContexts.delete(requestId);
    }, REQUEST_TOKEN_TTL_MS);
    return { requestId, requestToken, requestSequence };
  }

  function createSecureToken(byteLength) {
    const bytes = new Uint8Array(byteLength);
    if (!globalThis.crypto?.getRandomValues) {
      throw new Error("Web Crypto unavailable for TradingView bridge request.");
    }
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  }

  function secureTokenEquals(left, right) {
    const first = String(left || "");
    const second = String(right || "");
    if (!first || first.length !== second.length) {
      return false;
    }
    let difference = 0;
    for (let index = 0; index < first.length; index += 1) {
      difference |= first.charCodeAt(index) ^ second.charCodeAt(index);
    }
    return difference === 0;
  }

  function consumeRequestCredential(requestId, requestToken, requestSequence) {
    if (
      !requestId
      || !requestToken
      || !Number.isSafeInteger(requestSequence)
      || pendingRequestSequences.get(requestId) !== requestSequence
      || pendingRequestTokens.get(requestId) !== requestToken
      || !secureTokenEquals(pendingRequestTokens.get(requestId), requestToken)
    ) {
      return false;
    }
    pendingRequestTokens.delete(requestId);
    pendingRequestSequences.delete(requestId);
    pendingRequestContexts.delete(requestId);
    return true;
  }

  function responseMatchesRequest(requestId, requestToken, requestSequence, message) {
    const context = pendingRequestContexts.get(requestId);
    const payload = message?.payload;
    if (!context || context.responseType !== message?.type) {
      return false;
    }
    if (
      !payload
      || String(payload.requestId || "") !== requestId
      || String(payload.requestToken || "") !== requestToken
      || Number(payload.requestSequence) !== requestSequence
    ) {
      return false;
    }
    if (context.symbol) {
      const diagnostic = payload.diagnostics?.historicalRequest;
      if (
        !diagnostic
        || normalizeSymbol(diagnostic.symbol) !== context.symbol
        || String(diagnostic.requestedTimeframe || "") !== String(context.timeframe || "")
        || String(diagnostic.timeframe || "") !== String(context.timeframe || "")
        || String(payload.timeframe || "") !== String(context.timeframe || "")
        || String(diagnostic.dateKey || "") !== context.dateKey
      ) {
        return false;
      }
    }
    return true;
  }

  function stopBridgeEventPropagation(event) {
    if (typeof event?.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
    if (typeof event?.stopPropagation === "function") {
      event.stopPropagation();
    }
  }

  function broadcastExtractionRequest(targetWindow, requestId, requestToken, requestSequence, clientX, clientY, topClientX, topClientY, depth) {
    if (!targetWindow || depth > 4) {
      return;
    }

    try {
      targetWindow.postMessage({
        source: SOURCE_ISOLATED,
        type: REQUEST_TYPE,
        requestId,
        requestToken,
        requestSequence,
        clientX,
        clientY,
        topClientX,
        topClientY
      }, "*");
    } catch (error) {
      return;
    }

    let frameDocument = null;
    try {
      frameDocument = targetWindow.document;
    } catch (error) {
      return;
    }

    const frames = Array.from(frameDocument.querySelectorAll("iframe"));
    for (const frame of frames) {
      const rect = frame.getBoundingClientRect();
      if (
        clientX < rect.left ||
        clientX > rect.left + rect.width ||
        clientY < rect.top ||
        clientY > rect.top + rect.height
      ) {
        continue;
      }

      try {
        broadcastExtractionRequest(
          frame.contentWindow,
          requestId,
          requestToken,
          requestSequence,
          clientX - rect.left,
          clientY - rect.top,
          topClientX,
          topClientY,
          depth + 1
        );
      } catch (error) {
        // Ignore cross-origin or transient iframe access failures.
      }
    }
  }

  function broadcastRangeExtractionRequest(
    targetWindow,
    requestId,
    requestToken,
    requestSequence,
    startClientX,
    startClientY,
    endClientX,
    endClientY,
    topStartClientX,
    topStartClientY,
    topEndClientX,
    topEndClientY,
    depth
  ) {
    if (!targetWindow || depth > 4) {
      return;
    }

    try {
      targetWindow.postMessage({
        source: SOURCE_ISOLATED,
        type: REQUEST_TYPE,
        requestId,
        requestToken,
        requestSequence,
        isRange: true,
        clientX: endClientX,
        clientY: endClientY,
        topClientX: topEndClientX,
        topClientY: topEndClientY,
        rangeStartX: startClientX,
        rangeStartY: startClientY,
        rangeEndX: endClientX,
        rangeEndY: endClientY,
        topRangeStartX: topStartClientX,
        topRangeStartY: topStartClientY,
        topRangeEndX: topEndClientX,
        topRangeEndY: topEndClientY
      }, "*");
    } catch (error) {
      return;
    }

    let frameDocument = null;
    try {
      frameDocument = targetWindow.document;
    } catch (error) {
      return;
    }

    const frames = Array.from(frameDocument.querySelectorAll("iframe"));
    for (const frame of frames) {
      const rect = frame.getBoundingClientRect();
      const startInside = pointInRect(startClientX, startClientY, rect);
      const endInside = pointInRect(endClientX, endClientY, rect);
      const centerInside = pointInRect(
        (startClientX + endClientX) / 2,
        (startClientY + endClientY) / 2,
        rect
      );
      if (!startInside && !endInside && !centerInside) {
        continue;
      }

      try {
        const childStartX = clampNumber(startClientX - rect.left, 0, rect.width);
        const childStartY = clampNumber(startClientY - rect.top, 0, rect.height);
        const childEndX = clampNumber(endClientX - rect.left, 0, rect.width);
        const childEndY = clampNumber(endClientY - rect.top, 0, rect.height);
        broadcastRangeExtractionRequest(
          frame.contentWindow,
          requestId,
          requestToken,
          requestSequence,
          childStartX,
          childStartY,
          childEndX,
          childEndY,
          topStartClientX,
          topStartClientY,
          topEndClientX,
          topEndClientY,
          depth + 1
        );
      } catch (error) {
        // Ignore cross-origin or transient iframe access failures.
      }
    }
  }

  function pointInRect(x, y, rect) {
    return Number.isFinite(x)
      && Number.isFinite(y)
      && rect
      && x >= rect.left
      && x <= rect.left + rect.width
      && y >= rect.top
      && y <= rect.top + rect.height;
  }

  function clampNumber(value, min, max) {
    if (!Number.isFinite(value)) {
      return min;
    }
    return Math.max(min, Math.min(max, value));
  }

  function emitBridgePayload(type, payload) {
    for (const listener of bridgeSubscribers) {
      try {
        listener({ type, payload });
      } catch (error) {
        console.warn("[FinPilot][TradingView] bridge subscriber failed", redactBridgeLog(error));
      }
    }
  }

  function redactBridgeLog(value, depth = 0) {
    if (depth > 2 || value === null || value === undefined) return value;
    if (typeof value === "string") {
      return value
        .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[REDACTED_API_KEY]")
        .replace(/Bearer\s+[A-Za-z0-9._~+\-/=]+/gi, "Bearer [REDACTED]")
        .replace(/([?&](?:key|token|secret|signature|auth)=)[^&#\s]+/gi, "$1[REDACTED]")
        .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]")
        .slice(0, 300);
    }
    if (typeof value !== "object") return value;
    if (Array.isArray(value)) return value.slice(0, 8).map((item) => redactBridgeLog(item, depth + 1));
    const result = {};
    for (const [key, item] of Object.entries(value).slice(0, 16)) {
      if (/token|secret|api.?key|authorization|cookie/i.test(key)) {
        result[key] = "[REDACTED]";
      } else {
        result[key] = redactBridgeLog(item, depth + 1);
      }
    }
    return result;
  }

  function describeFrameSource(sourceWindow) {
    if (!sourceWindow) {
      return null;
    }
    if (sourceWindow === window) {
      return {
        is_top: true,
        depth: 0,
        visible: document.visibilityState === "visible",
        rect: { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
      };
    }
    return findFrameContext(window, sourceWindow, 0, 0, 1, true);
  }

  function findFrameContext(rootWindow, sourceWindow, offsetLeft, offsetTop, depth, ancestorVisible) {
    if (!rootWindow || depth > 5) {
      return null;
    }
    let frameDocument;
    try {
      frameDocument = rootWindow.document;
    } catch (error) {
      return null;
    }
    const frames = Array.from(frameDocument.querySelectorAll("iframe"));
    for (let index = 0; index < frames.length; index += 1) {
      const frame = frames[index];
      const rect = frame.getBoundingClientRect();
      const absoluteRect = {
        left: offsetLeft + rect.left,
        top: offsetTop + rect.top,
        width: rect.width,
        height: rect.height
      };
      let styleVisible = true;
      try {
        const style = rootWindow.getComputedStyle(frame);
        const opacity = Number.parseFloat(style.opacity);
        styleVisible = style.display !== "none"
          && style.visibility !== "hidden"
          && (!Number.isFinite(opacity) || opacity > 0);
      } catch (error) {
        // Geometry checks below still reject collapsed or offscreen frames.
      }
      const visible = ancestorVisible !== false
        && styleVisible
        && rect.width > 1
        && rect.height > 1
        && absoluteRect.left < window.innerWidth
        && absoluteRect.top < window.innerHeight
        && absoluteRect.left + rect.width > 0
        && absoluteRect.top + rect.height > 0;
      if (frame.contentWindow === sourceWindow) {
        return { is_top: false, depth, visible, rect: absoluteRect, index };
      }
      const nested = findFrameContext(
        frame.contentWindow,
        sourceWindow,
        absoluteRect.left,
        absoluteRect.top,
        depth + 1,
        visible
      );
      if (nested) {
        return nested;
      }
    }
    return null;
  }

  function handleMainWorldMessage(event) {
    const message = event.data;
    if (!message || message.source !== SOURCE_MAIN) {
      return;
    }

    stopBridgeEventPropagation(event);

    if (window.top !== window) {
      return;
    }

    const frameContext = describeFrameSource(event.source);
    const requestId = String(message.requestId || message.payload?.requestId || "");
    const requestToken = String(message.requestToken || message.payload?.requestToken || "");
    const requestSequence = Number(message.requestSequence ?? message.payload?.requestSequence);
    if (
      !frameContext
      || !requestId
      || !requestToken
      || !Number.isSafeInteger(requestSequence)
      || pendingRequestSequences.get(requestId) !== requestSequence
      || pendingRequestTokens.get(requestId) !== requestToken
      || !secureTokenEquals(pendingRequestTokens.get(requestId), requestToken)
    ) {
      return;
    }

    if (message.type !== ERROR_TYPE && !responseMatchesRequest(requestId, requestToken, requestSequence, message)) {
      return;
    }

    if (message.type === SIGNAL_RESPONSE_TYPE && message.payload) {
      const formatted = formatSignalPayload(message.payload, frameContext);
      if (formatted.bars.length >= 8) {
        if (!consumeRequestCredential(requestId, requestToken, requestSequence)) {
          return;
        }
        emitBridgePayload("signals", formatted);
      }
      return;
    }

    if (message.type === ERROR_TYPE) {
      if (requestId && pendingHistoricalRequests.has(requestId)) {
        const pending = pendingHistoricalRequests.get(requestId);
        pending.lastError = {
          message: message.payload?.error?.message || message.error?.message || "TradingView historical extraction failed."
        };
        return;
      }
      console.warn("[FinPilot][TradingView] extract failed", redactBridgeLog(message.payload));
      return;
    }

    if (message.type !== RESPONSE_TYPE || !message.payload) {
      return;
    }

    const formatted = formatTradingViewPayload(message.payload, frameContext);
    if (!formatted.clicked_candle || formatted.sliding_window.length === 0) {
      // Multiple SSI/TradingView frames can answer the same request. Outer
      // frames often return empty before the blob chart frame returns OHLCV,
      // so empty/error responses must not close the widget early.
      return;
    }

    if (requestId && pendingHistoricalRequests.has(requestId)) {
      const pending = pendingHistoricalRequests.get(requestId);
      window.clearTimeout(pending.timer);
      pendingHistoricalRequests.delete(requestId);
      consumeRequestCredential(requestId, requestToken, requestSequence);
      pending.resolve(formatted);
      return;
    }

    if (requestId && pendingMissTimers.has(requestId)) {
      window.clearTimeout(pendingMissTimers.get(requestId));
      pendingMissTimers.delete(requestId);
    }
    const responseSignature = [
      requestId,
      formatted.frame_url || "",
      formatted.symbol || "",
      formatted.clicked_candle?.timestamp || ""
    ].join("|");
    if (seenResponses.has(responseSignature)) {
      return;
    }
    if (!consumeRequestCredential(requestId, requestToken, requestSequence)) {
      return;
    }
    seenResponses.add(responseSignature);
    while (seenResponses.size > MAX_TRACKED_RESPONSES) {
      seenResponses.delete(seenResponses.values().next().value);
    }

    window.__finpilotLastTradingViewBars = formatted;
    emitBridgePayload("bars", formatted);
    if (window.__finpilotDebug === true) {
      console.log("[FinPilot][TradingView] candle payload", redactBridgeLog(formatted));
    }
  }

  function broadcastHistoricalRequest(targetWindow, requestId, requestToken, requestSequence, request, depth) {
    if (!targetWindow || depth > 5) {
      return;
    }

    try {
      targetWindow.postMessage({
        source: SOURCE_ISOLATED,
        type: HISTORICAL_REQUEST_TYPE,
        requestId,
        requestToken,
        requestSequence,
        symbol: request.symbol,
        timeframe: request.timeframe,
        dateKey: request.dateKey
      }, "*");
    } catch (error) {
      return;
    }

    let frameDocument = null;
    try {
      frameDocument = targetWindow.document;
    } catch (error) {
      return;
    }

    for (const frame of Array.from(frameDocument.querySelectorAll("iframe"))) {
      try {
        broadcastHistoricalRequest(frame.contentWindow, requestId, requestToken, requestSequence, request, depth + 1);
      } catch (error) {
        // Ignore transient iframe access failures.
      }
    }
  }

  function broadcastSignalRequest(targetWindow, requestId, requestToken, requestSequence, depth) {
    if (!targetWindow || depth > 5) {
      return;
    }
    try {
      targetWindow.postMessage({
        source: SOURCE_ISOLATED,
        type: SIGNAL_REQUEST_TYPE,
        requestId,
        requestToken,
        requestSequence
      }, "*");
    } catch (error) {
      return;
    }

    let frameDocument = null;
    try {
      frameDocument = targetWindow.document;
    } catch (error) {
      return;
    }
    for (const frame of Array.from(frameDocument.querySelectorAll("iframe"))) {
      try {
        broadcastSignalRequest(frame.contentWindow, requestId, requestToken, requestSequence, depth + 1);
      } catch (error) {
        // Ignore transient iframe access failures.
      }
    }
  }

  function formatSignalPayload(payload, frameContext = null) {
    const symbol = normalizeSymbol(payload.symbol);
    const timeframe = payload.timeframe || "unknown";
    return {
      request_id: payload.requestId || null,
      symbol,
      timeframe,
      frame_url: payload.frameUrl || null,
      frame_kind: payload.frameKind || null,
      frame_context: frameContext,
      extracted_at: payload.extractedAt || new Date().toISOString(),
      visible_range: payload.visibleRange || null,
      chart_rect: payload.chartRect || null,
      visual_mapping: formatSignalVisualMapping(payload.visualMapping, payload.requestId),
      bars: Array.isArray(payload.bars)
        ? payload.bars.slice(-MAX_BRIDGE_BARS).map((bar) => formatBar(bar, symbol, timeframe)).filter(Boolean)
        : [],
      diagnostics: payload.diagnostics || {}
    };
  }

  function formatSignalVisualMapping(mapping, requestId) {
    const expectedSnapshotId = String(requestId || "").trim();
    const snapshotId = String(mapping?.snapshotId || "").trim();
    const plotLeftPx = strictFiniteNumber(mapping?.plotLeftPx);
    const plotWidthPx = strictFiniteNumber(mapping?.plotWidthPx);
    const barSpacingPx = strictFiniteNumber(mapping?.barSpacingPx);
    if (
      mapping?.schemaVersion !== "finpilot-signal-coordinate-v1"
      || !expectedSnapshotId
      || snapshotId !== expectedSnapshotId
      || plotLeftPx === null
      || plotWidthPx === null
      || plotWidthPx <= 1
      || barSpacingPx === null
      || barSpacingPx <= 0
      || !Array.isArray(mapping.positions)
      || mapping.positions.length < 2
      || mapping.positions.length > MAX_BRIDGE_BARS
    ) {
      return null;
    }

    const plotRightPx = plotLeftPx + plotWidthPx;
    const seenIndexes = new Set();
    const positions = [];
    for (const position of mapping.positions) {
      const index = strictFiniteNumber(position?.index);
      const timestamp = String(position?.timestamp || "").trim();
      const xPx = strictFiniteNumber(position?.xPx);
      const xRatio = strictFiniteNumber(position?.xRatio);
      const expectedRatio = xPx === null ? null : (xPx - plotLeftPx) / plotWidthPx;
      if (
        index === null
        || seenIndexes.has(index)
        || !timestamp
        || !Number.isFinite(Date.parse(timestamp))
        || xPx === null
        || xPx < plotLeftPx
        || xPx > plotRightPx
        || xRatio === null
        || xRatio < 0
        || xRatio > 1
        || expectedRatio === null
        || Math.abs(xRatio - expectedRatio) > 0.002
      ) {
        return null;
      }
      seenIndexes.add(index);
      positions.push({
        index,
        timestamp,
        x_px: xPx,
        x_ratio: xRatio
      });
    }
    return {
      schema_version: "finpilot-signal-coordinate-v1",
      snapshot_id: snapshotId,
      plot_left_px: plotLeftPx,
      plot_width_px: plotWidthPx,
      bar_spacing_px: barSpacingPx,
      positions
    };
  }

  function formatTradingViewPayload(payload, frameContext = null) {
    const symbol = normalizeSymbol(payload.symbol);
    const timeframe = payload.timeframe || "unknown";
    const clicked = formatBar(payload.clickedBar, symbol, timeframe);
    const bars = Array.isArray(payload.bars)
      ? payload.bars.slice(-MAX_BRIDGE_BARS).map((bar) => formatBar(bar, symbol, timeframe)).filter(Boolean)
      : [];
    const clusterStart = formatBar(payload.clusterStartBar, symbol, timeframe);
    const clusterEnd = formatBar(payload.clusterEndBar, symbol, timeframe);
    const clusterBars = Array.isArray(payload.clusterBars)
      ? payload.clusterBars.slice(-MAX_BRIDGE_CLUSTER_BARS).map((bar) => formatBar(bar, symbol, timeframe)).filter(Boolean)
      : [];
    const historicalBars = clicked
      ? bars.filter((bar) => Date.parse(bar.timestamp) <= Date.parse(clicked.timestamp))
      : bars;
    const windowBars = historicalBars.slice(-15);

    return {
      symbol,
      timeframe,
      request_id: payload.requestId || null,
      frame_url: payload.frameUrl || null,
      frame_kind: payload.frameKind || null,
      frame_context: frameContext,
      extracted_at: payload.extractedAt || new Date().toISOString(),
      click: payload.click || null,
      top_click: payload.topClick || null,
      top_range: payload.topRange || null,
      clicked_candle: clicked,
      cluster_start_candle: clusterStart,
      cluster_end_candle: clusterEnd,
      cluster_bars: clusterBars,
      sliding_window: windowBars,
      analysis_history: historicalBars,
      all_returned_bars_count: historicalBars.length,
      diagnostics: payload.diagnostics || {}
    };
  }

  function formatBar(bar, fallbackSymbol = null, fallbackTimeframe = undefined) {
    if (!bar) {
      return null;
    }

    const symbol = normalizeSymbol(bar.symbol || fallbackSymbol);
    const timestamp = bar.timestamp || null;
    const open = finiteOrNull(bar.open);
    const high = finiteOrNull(bar.high);
    const low = finiteOrNull(bar.low);
    const close = finiteOrNull(bar.close);
    const volume = finiteOrNull(bar.volume);
    if (
      !symbol
      || !timestamp
      || !Number.isFinite(Date.parse(timestamp))
      || ![open, high, low, close].every((value) => Number.isFinite(value) && value > 0)
      || high < Math.max(open, close)
      || low > Math.min(open, close)
      || high < low
      || (volume !== null && volume < 0)
    ) {
      return null;
    }

    return {
      symbol,
      timeframe: bar.timeframe || fallbackTimeframe || undefined,
      timestamp,
      open,
      high,
      low,
      close,
      volume,
      index: Number.isInteger(bar.index) ? bar.index : undefined,
      mapping_method: bar.mappingMethod || undefined
    };
  }

  function normalizeSymbol(symbol) {
    if (!symbol) {
      return null;
    }
    return String(symbol).replace(/^HOSE:/i, "").trim().toUpperCase();
  }

  function finiteOrNull(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function strictFiniteNumber(value) {
    if (value === null || value === undefined || String(value).trim() === "") {
      return null;
    }
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
})();
