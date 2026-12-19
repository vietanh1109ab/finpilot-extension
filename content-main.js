(function () {
  "use strict";

  const INSTALL_FLAG = "__finpilotTradingViewMainInstalled";
  const SOURCE_MAIN = "finpilot-tv-main";
  const SOURCE_ISOLATED = "finpilot-tv-isolated";
  const RESPONSE_TYPE = "FINPILOT_TV_BARS";
  const ERROR_TYPE = "FINPILOT_TV_ERROR";
  const REQUEST_TYPE = "FINPILOT_TV_EXTRACT_REQUEST";
  const HISTORICAL_REQUEST_TYPE = "FINPILOT_TV_HISTORICAL_REQUEST";
  const SIGNAL_REQUEST_TYPE = "FINPILOT_TV_SIGNAL_REQUEST";
  const SIGNAL_RESPONSE_TYPE = "FINPILOT_TV_SIGNAL_BARS";
  const MAX_SCAN_DEPTH = 6;
  const MAX_SCAN_NODES = 14000;
  const MAX_SCAN_MS = 110;
  const MAX_OBJECT_KEYS = 160;
  const MAX_HISTORICAL_BARS = 900;
  const MIN_BAR_COUNT = 8;
  const MIN_DIRECT_BAR_COUNT = 1;
  const MIN_STABLE_HISTORY_BAR_COUNT = 30;
  const MAX_CLUSTER_ENDPOINT_INDEX_DISTANCE = 12;
  const EXTRACTION_RETRY_DELAYS_MS = [0, 120, 280];
  const WS_SOURCE = "finpilot-ws-main";
  const WS_FRAMES_TYPE = "FINPILOT_WS_FRAMES";
  const WS_FLUSH_INTERVAL_MS = 250;
  const WS_MAX_FRAME_CHARS = 500000;
  const WS_MAX_FRAMES_PER_BATCH = 40;
  const WS_DEBUG_FLAG = "finpilotWsDebug";
  const WS_DEBUG_MAX_FRAMES = 40;
  const WS_DEBUG_FRAME_SAMPLE_CHARS = 2000;
  const WS_BATCH_SCHEMA_VERSION = "finpilot-ws-frame-batch-v1";
  const BRIDGE_REQUEST_TTL_MS = 15000;
  const MAX_TRACKED_BRIDGE_REQUESTS = 240;
  const processedBridgeRequests = new Map();
  const WS_CHANNEL_ID = createSecureChannelId();
  let wsBatchSequence = 0;

  if (window[INSTALL_FLAG]) {
    return;
  }

  Object.defineProperty(window, INSTALL_FLAG, {
    value: true,
    configurable: false,
    enumerable: false
  });

  installMessageListener();
  installWebSocketTap();
  installSharedWorkerTap();

  function installMessageListener() {
    window.addEventListener("message", (event) => {
      const message = event.data;
      if (message?.source === SOURCE_ISOLATED) {
        stopBridgeEventPropagation(event);
      }
      if (
        !isAllowedRequestSource(event.source)
        || !message
        || message.source !== SOURCE_ISOLATED
        || !message.requestId
        || !message.requestToken
      ) {
        return;
      }

      const requestId = String(message.requestId);
      const requestToken = String(message.requestToken || "");
      const requestSequence = Number(message.requestSequence);
      if (!acceptBridgeRequest(requestId, requestToken, requestSequence, message.type)) {
        return;
      }
      if (message.type === HISTORICAL_REQUEST_TYPE) {
        void extractHistoricalAndPost({
          requestId,
          requestToken,
          requestSequence,
          symbol: normalizeSymbolValue(message.symbol),
          timeframe: normalizeTimeframe(message.timeframe),
          dateKey: String(message.dateKey || ""),
          frameUrl: location.href
        });
        return;
      }

      if (message.type === SIGNAL_REQUEST_TYPE) {
        void extractSignalSnapshotAndPost(requestId, requestToken, requestSequence);
        return;
      }

      if (message.type !== REQUEST_TYPE) {
        return;
      }

      void extractAndPost({
        requestId,
        requestToken,
        requestSequence,
        trigger: "isolated-request",
        clientX: safeNumber(message.clientX),
        clientY: safeNumber(message.clientY),
        topClientX: safeNumber(message.topClientX),
        topClientY: safeNumber(message.topClientY),
        rangeStartX: safeNumber(message.rangeStartX),
        rangeStartY: safeNumber(message.rangeStartY),
        rangeEndX: safeNumber(message.rangeEndX),
        rangeEndY: safeNumber(message.rangeEndY),
        topRangeStartX: safeNumber(message.topRangeStartX),
        topRangeStartY: safeNumber(message.topRangeStartY),
        topRangeEndX: safeNumber(message.topRangeEndX),
        topRangeEndY: safeNumber(message.topRangeEndY),
        isRange: Boolean(message.isRange),
        frameUrl: location.href
      });
    }, false);
  }

  function stopBridgeEventPropagation(event) {
    if (typeof event?.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
    if (typeof event?.stopPropagation === "function") {
      event.stopPropagation();
    }
  }

  function acceptBridgeRequest(requestId, requestToken, requestSequence, requestType) {
    const now = Date.now();
    const allowedTypes = new Set([REQUEST_TYPE, HISTORICAL_REQUEST_TYPE, SIGNAL_REQUEST_TYPE]);
    if (
      !allowedTypes.has(requestType)
      || !/^[A-Za-z0-9_-]{1,120}$/.test(requestId)
      || !/^[a-f0-9]{64}$/i.test(requestToken)
      || !Number.isSafeInteger(requestSequence)
      || requestSequence <= 0
    ) {
      return false;
    }
    for (const [key, acceptedAt] of processedBridgeRequests) {
      if (acceptedAt <= now - BRIDGE_REQUEST_TTL_MS) processedBridgeRequests.delete(key);
    }
    const replayKey = `${requestId}\u0000${requestToken}`;
    if (processedBridgeRequests.has(replayKey)) return false;
    processedBridgeRequests.set(replayKey, now);
    while (processedBridgeRequests.size > MAX_TRACKED_BRIDGE_REQUESTS) {
      processedBridgeRequests.delete(processedBridgeRequests.keys().next().value);
    }
    return true;
  }

  function isAllowedRequestSource(sourceWindow) {
    let current = window;
    for (let depth = 0; current && depth <= 6; depth += 1) {
      if (sourceWindow === current) {
        return true;
      }
      if (current === current.parent) {
        break;
      }
      try {
        current = current.parent;
      } catch (error) {
        break;
      }
    }
    return false;
  }

  async function extractAndPost(clickContext) {
    try {
      const extraction = await scanForClickContext(clickContext);
      const scan = extraction.scan;
      const clickedBar = extraction.clickedBar;
      const clusterRange = extraction.clusterRange;
      if (!isTradingViewFrame() && !clickedBar && scan.bars.length === 0) {
        return;
      }
      const historyAnchor = clusterRange?.endBar || clickedBar;
      const payload = {
        requestId: clickContext.requestId,
        requestToken: clickContext.requestToken,
        requestSequence: clickContext.requestSequence,
        source: SOURCE_MAIN,
        type: RESPONSE_TYPE,
        frameUrl: location.href,
        frameKind: isTradingViewFrame() ? "tradingview-frame" : "top-page",
        extractedAt: new Date().toISOString(),
        click: {
          x: clickContext.clientX,
          y: clickContext.clientY,
          trigger: clickContext.trigger
        },
        topClick: clickContext.topClientX != null && clickContext.topClientY != null
          ? { x: clickContext.topClientX, y: clickContext.topClientY }
          : null,
        topRange: clusterRange && clickContext.topRangeStartX != null && clickContext.topRangeEndX != null
          ? {
              start: { x: clickContext.topRangeStartX, y: clickContext.topRangeStartY },
              end: { x: clickContext.topRangeEndX, y: clickContext.topRangeEndY }
            }
          : null,
        symbol: scan.symbol || parseSymbolFromLocation() || null,
        timeframe: normalizeTimeframe(scan.timeframe || parseTimeframeFromLocation()) || null,
        visibleRange: scan.visibleRange || null,
        clickedBar: historyAnchor,
        clusterStartBar: clusterRange?.startBar || null,
        clusterEndBar: clusterRange?.endBar || null,
        clusterBars: clusterRange?.bars || [],
        bars: limitHistoricalBars(scan.bars, historyAnchor, MAX_HISTORICAL_BARS),
        diagnostics: scan.diagnostics
      };

      postToIsolated(payload);
    } catch (error) {
      postToIsolated({
        requestId: clickContext.requestId,
        requestToken: clickContext.requestToken,
        requestSequence: clickContext.requestSequence,
        source: SOURCE_MAIN,
        type: ERROR_TYPE,
        frameUrl: location.href,
        extractedAt: new Date().toISOString(),
        error: normalizeError(error)
      });
    }
  }

  async function extractSignalSnapshotAndPost(requestId, requestToken, requestSequence) {
    try {
      const chartRect = getChartRect();
      let scan = createEmptyScanResult();
      for (const waitMs of [0, 120]) {
        if (waitMs > 0) {
          await delay(waitMs);
        }
        // A signal snapshot needs the complete loaded series. Passing no click
        // anchor avoids truncating the private store at the chart midpoint.
        scan = await scanTradingViewInstance(null);
        if (scan.bars.length >= MIN_BAR_COUNT) {
          break;
        }
      }
      if (scan.bars.length < MIN_BAR_COUNT) {
        return;
      }
      const signalBars = scan.bars.slice(-MAX_HISTORICAL_BARS);
      const visualMapping = buildSignalVisualMapping(requestId, scan, signalBars);
      postToIsolated({
        requestId,
        requestToken,
        requestSequence,
        source: SOURCE_MAIN,
        type: SIGNAL_RESPONSE_TYPE,
        frameUrl: location.href,
        frameKind: isTradingViewFrame() ? "tradingview-frame" : "top-page",
        extractedAt: new Date().toISOString(),
        symbol: scan.symbol || parseSymbolFromLocation() || null,
        timeframe: normalizeTimeframe(scan.timeframe || parseTimeframeFromLocation()) || null,
        visibleRange: scan.visibleRange || null,
        chartRect: chartRect ? {
          left: chartRect.left,
          top: chartRect.top,
          width: chartRect.width,
          height: chartRect.height
        } : null,
        visualMapping,
        bars: signalBars,
        diagnostics: scan.diagnostics
      });
    } catch (error) {
      postToIsolated({
        requestId,
        requestToken,
        requestSequence,
        source: SOURCE_MAIN,
        type: ERROR_TYPE,
        frameUrl: location.href,
        extractedAt: new Date().toISOString(),
        error: normalizeError(error)
      });
    }
  }

  function buildSignalVisualMapping(requestId, scan, bars) {
    const firstIndex = strictFiniteNumber(scan?.visibleRange?.firstIndex);
    const lastIndex = strictFiniteNumber(scan?.visibleRange?.lastIndex);
    if (
      !requestId
      || typeof scan?.indexToCoordinate !== "function"
      || firstIndex === null
      || lastIndex === null
    ) {
      return null;
    }

    const firstCoordinate = strictFiniteNumber(scan.indexToCoordinate(firstIndex));
    const lastCoordinate = strictFiniteNumber(scan.indexToCoordinate(lastIndex));
    if (firstCoordinate === null || lastCoordinate === null) {
      return null;
    }

    const plotLeftPx = Math.min(firstCoordinate, lastCoordinate);
    const plotRightPx = Math.max(firstCoordinate, lastCoordinate);
    const plotWidthPx = plotRightPx - plotLeftPx;
    if (!Number.isFinite(plotWidthPx) || plotWidthPx <= 1) {
      return null;
    }

    const seenIndexes = new Set();
    const positions = [];
    for (const bar of Array.isArray(bars) ? bars : []) {
      const index = strictFiniteNumber(bar?.index);
      const timestamp = String(bar?.timestamp || "").trim();
      if (index === null || !timestamp || !Number.isFinite(Date.parse(timestamp)) || seenIndexes.has(index)) {
        continue;
      }
      const xPx = strictFiniteNumber(scan.indexToCoordinate(index));
      if (xPx === null || xPx < plotLeftPx || xPx > plotRightPx) {
        continue;
      }
      seenIndexes.add(index);
      positions.push({
        index,
        timestamp,
        xPx,
        xRatio: Math.max(0, Math.min(1, (xPx - plotLeftPx) / plotWidthPx))
      });
    }
    positions.sort((left, right) => left.index - right.index);
    if (positions.length < 2) {
      return null;
    }

    const adjacentSpacings = [];
    for (let index = 1; index < positions.length; index += 1) {
      const previous = positions[index - 1];
      const current = positions[index];
      const indexDelta = current.index - previous.index;
      const coordinateDelta = current.xPx - previous.xPx;
      if (Math.abs(indexDelta - 1) <= 1e-6 && Number.isFinite(coordinateDelta) && coordinateDelta > 0) {
        adjacentSpacings.push(coordinateDelta);
      }
    }
    const barSpacingPx = medianFinite(adjacentSpacings);
    if (barSpacingPx === null || barSpacingPx <= 0) {
      return null;
    }

    return {
      schemaVersion: "finpilot-signal-coordinate-v1",
      snapshotId: String(requestId),
      plotLeftPx,
      plotWidthPx,
      barSpacingPx,
      positions
    };
  }

  function strictFiniteNumber(value) {
    if (value === null || value === undefined || String(value).trim() === "") {
      return null;
    }
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function medianFinite(values) {
    const sorted = (Array.isArray(values) ? values : [])
      .filter((value) => Number.isFinite(value))
      .slice()
      .sort((left, right) => left - right);
    if (sorted.length === 0) {
      return null;
    }
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  async function scanForClickContext(clickContext) {
    let latest = {
      scan: createEmptyScanResult(),
      clickedBar: null,
      clusterRange: null
    };

    for (const waitMs of EXTRACTION_RETRY_DELAYS_MS) {
      if (waitMs > 0) {
        await delay(waitMs);
      }

      const scan = await scanTradingViewInstance(clickContext);
      const clickedBar = pickClickedBar(scan.bars, clickContext, scan);
      const clusterRange = clickContext.isRange
        ? buildClusterRange(scan.bars, clickContext, scan)
        : null;
      latest = { scan, clickedBar, clusterRange };

      const anchor = clusterRange?.endBar || clickedBar;
      if (anchor && scan.bars.length >= MIN_BAR_COUNT) {
        return latest;
      }
    }

    return latest;
  }

  function createEmptyScanResult() {
    return {
      bars: [],
      coordinateBars: [],
      symbol: parseSymbolFromLocation(),
      timeframe: parseTimeframeFromLocation(),
      visibleRange: null,
      coordinateToIndex: null,
      indexToCoordinate: null,
      priceToCoordinate: null,
      diagnostics: {
        method: "none",
        inspectedRoots: [],
        barPath: null,
        barCount: 0,
        warnings: ["empty-scan"]
      }
    };
  }

  async function extractHistoricalAndPost(request) {
    let restoreChartState = null;
    try {
      if (!isTradingViewFrame()) {
        return;
      }

      const requestedTimeframe = normalizeTimeframe(request.timeframe);
      let scan = await scanTradingViewInstance(null);
      let actualTimeframe = normalizeTimeframe(scan.timeframe || parseTimeframeFromLocation());
      let timeframeMatches = Boolean(requestedTimeframe && actualTimeframe === requestedTimeframe);
      let clickedBar = timeframeMatches ? findHistoricalBarByDateKey(scan.bars, request.dateKey) : null;
      let nearestUsed = false;
      let matchedDateKey = clickedBar ? localDateKey(clickedBar.timestamp) : null;

      if (!clickedBar) {
        const prepared = await prepareChartForHistoricalDate(request);
        restoreChartState = prepared.restore;
        for (let attempt = 0; attempt < 6; attempt += 1) {
          await delay(attempt === 0 ? 450 : 700);
          scan = await scanTradingViewInstance(null);
          actualTimeframe = normalizeTimeframe(scan.timeframe || parseTimeframeFromLocation());
          timeframeMatches = Boolean(requestedTimeframe && actualTimeframe === requestedTimeframe);
          clickedBar = timeframeMatches ? findHistoricalBarByDateKey(scan.bars, request.dateKey) : null;
          if (clickedBar) {
            matchedDateKey = localDateKey(clickedBar.timestamp);
            break;
          }
        }
      }

      if (!clickedBar && timeframeMatches) {
        clickedBar = findNearestHistoricalBarByDateKey(scan.bars, request.dateKey, 5);
        nearestUsed = Boolean(clickedBar);
        matchedDateKey = clickedBar ? localDateKey(clickedBar.timestamp) : null;
      }

      if (!clickedBar) {
        postToIsolated({
          requestId: request.requestId,
          requestToken: request.requestToken,
          requestSequence: request.requestSequence,
          source: SOURCE_MAIN,
          type: ERROR_TYPE,
          frameUrl: location.href,
          extractedAt: new Date().toISOString(),
          error: {
            message: "Không tìm thấy nến theo ngày trong chart memory.",
            dateKey: request.dateKey,
            barCount: scan.bars.length
          }
        });
        return;
      }

      const payload = {
        requestId: request.requestId,
        requestToken: request.requestToken,
        requestSequence: request.requestSequence,
        source: SOURCE_MAIN,
        type: RESPONSE_TYPE,
        frameUrl: location.href,
        frameKind: "tradingview-frame",
        extractedAt: new Date().toISOString(),
        click: {
          x: null,
          y: null,
          trigger: "historical-date-request"
        },
        topClick: null,
        symbol: scan.symbol || parseSymbolFromLocation() || null,
        timeframe: actualTimeframe || null,
        visibleRange: scan.visibleRange || null,
        clickedBar,
        bars: limitHistoricalBars(scan.bars, clickedBar, MAX_HISTORICAL_BARS),
        diagnostics: {
          ...scan.diagnostics,
          historicalRequest: {
            symbol: request.symbol,
            timeframe: actualTimeframe,
            requestedTimeframe,
            dateKey: request.dateKey,
            matchedDateKey,
            nearestUsed
          }
        }
      };

      postToIsolated(payload);
    } catch (error) {
      postToIsolated({
        requestId: request.requestId,
        requestToken: request.requestToken,
        requestSequence: request.requestSequence,
        source: SOURCE_MAIN,
        type: ERROR_TYPE,
        frameUrl: location.href,
        extractedAt: new Date().toISOString(),
        error: normalizeError(error)
      });
    } finally {
      if (typeof restoreChartState === "function") {
        await restoreChartState();
      }
    }
  }

  async function prepareChartForHistoricalDate(request) {
    const targetSeconds = dateKeyToUnixSeconds(request.dateKey);
    if (!Number.isFinite(targetSeconds)) {
      return { touched: false, restore: null };
    }

    let touched = false;
    const snapshots = [];
    for (const widget of getWidgetCandidates()) {
      const chart = getActiveChart(widget);
      if (!chart) {
        continue;
      }

      snapshots.push(captureChartState(chart));
      // Do not change the visible symbol during chat lookups. If the user asks
      // about another ticker, the demo should fail gracefully instead of
      // tearing the SSI chart into a blank symbol/range state.
      if (request.timeframe) {
        touched = trySetChartResolution(chart, request.timeframe) || touched;
      }
      touched = trySetChartVisibleRange(chart, targetSeconds, request.timeframe) || touched;
    }

    if (touched) {
      await delay(900);
    }
    return {
      touched,
      restore: touched ? () => restoreChartStates(snapshots) : null
    };
  }

  function captureChartState(chart) {
    return {
      chart,
      symbol: readChartSymbol(chart),
      timeframe: readChartTimeframe(chart),
      visibleRange: readVisibleRange(chart)
    };
  }

  async function restoreChartStates(snapshots) {
    for (const snapshot of snapshots || []) {
      const chart = snapshot.chart;
      if (!chart) {
        continue;
      }

      if (snapshot.timeframe) {
        trySetChartResolution(chart, snapshot.timeframe);
      }
      if (snapshot.visibleRange && typeof chart.setVisibleRange === "function") {
        try {
          const result = chart.setVisibleRange(snapshot.visibleRange);
          if (result && typeof result.then === "function") {
            await result.catch(() => null);
          }
        } catch (error) {
          // Restoring is best-effort; never break the original page.
        }
      }
    }
  }

  function getWidgetCandidates() {
    return [
      window.tvWidget,
      window.widget,
      window.tradingViewWidget,
      window.__tvWidget,
      window.chartWidget,
      window.ChartApiInstance,
      window.tradingViewApi,
      window.TradingView && window.TradingView.widget
    ].filter((widget) => widget && typeof widget === "object");
  }

  function trySetChartSymbol(chart, symbol, timeframe) {
    const normalized = normalizeSymbolValue(symbol);
    if (!normalized) {
      return false;
    }

    const candidates = [
      `HOSE:${normalized}`,
      normalized
    ];
    for (const candidate of candidates) {
      if (typeof chart.setSymbol === "function") {
        try {
          chart.setSymbol(candidate, timeframe || undefined);
          return true;
        } catch (error) {
          // Try the next signature.
        }
        try {
          chart.setSymbol(candidate);
          return true;
        } catch (error) {
          // Try the next candidate.
        }
      }
    }
    return false;
  }

  function trySetChartResolution(chart, timeframe) {
    const resolution = normalizeTimeframe(timeframe);
    if (!resolution) {
      return false;
    }

    const rawResolution = resolution === "1D" ? "D" : resolution;
    for (const method of ["setResolution", "setInterval"]) {
      if (typeof chart[method] !== "function") {
        continue;
      }
      try {
        chart[method](rawResolution);
        return true;
      } catch (error) {
        // Keep probing the next method.
      }
    }
    return false;
  }

  function trySetChartVisibleRange(chart, targetSeconds, timeframe) {
    if (typeof chart.setVisibleRange !== "function") {
      return false;
    }

    const daySeconds = 24 * 60 * 60;
    const spanDays = String(timeframe || "").toUpperCase() === "1W" ? 520 : 150;
    const range = {
      from: Math.round(targetSeconds - spanDays * daySeconds),
      to: Math.round(targetSeconds + Math.max(20, spanDays * 0.18) * daySeconds)
    };

    try {
      const result = chart.setVisibleRange(range);
      if (result && typeof result.then === "function") {
        result.catch(() => null);
      }
      return true;
    } catch (error) {
      return false;
    }
  }

  function findHistoricalBarByDateKey(bars, dateKey) {
    if (!dateKey) {
      return null;
    }
    const matches = (bars || []).filter((bar) => localDateKey(bar.timestamp) === dateKey);
    return matches[matches.length - 1] || null;
  }

  function findNearestHistoricalBarByDateKey(bars, dateKey, maxDistanceDays) {
    const targetMs = Date.parse(`${dateKey}T12:00:00+07:00`);
    if (!Number.isFinite(targetMs)) {
      return null;
    }

    const dayMs = 24 * 60 * 60 * 1000;
    return (bars || [])
      .filter((bar) => bar && Number.isFinite(Date.parse(bar.timestamp)))
      .map((bar) => {
        const time = Date.parse(bar.timestamp);
        return {
          bar,
          time,
          distanceDays: Math.abs(time - targetMs) / dayMs,
          futurePenalty: time <= targetMs ? 0 : 0.35
        };
      })
      .filter((item) => item.distanceDays <= maxDistanceDays)
      .sort((a, b) => (a.distanceDays + a.futurePenalty) - (b.distanceDays + b.futurePenalty))
      .map((item) => item.bar)[0] || null;
  }

  function localDateKey(timestamp) {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) {
      return "";
    }
    const parts = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "Asia/Ho_Chi_Minh"
    }).formatToParts(date);
    const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${lookup.year}-${lookup.month}-${lookup.day}`;
  }

  function dateKeyToUnixSeconds(dateKey) {
    const match = String(dateKey || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) {
      return null;
    }
    const milliseconds = Date.parse(`${match[1]}-${match[2]}-${match[3]}T00:00:00+07:00`);
    return Number.isFinite(milliseconds) ? Math.floor(milliseconds / 1000) : null;
  }

  function delay(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  async function scanTradingViewInstance(clickContext = null) {
    const startedAt = performance.now();
    const diagnostics = {
      method: "none",
      inspectedRoots: [],
      barPath: null,
      barCount: 0,
      warnings: []
    };

    const apiScan = await scanWidgetApis(diagnostics, clickContext);
    if (apiScan.bars.length >= MIN_STABLE_HISTORY_BAR_COUNT) {
      return apiScan;
    }

    const roots = getTradingViewRoots();
    const best = {
      bars: apiScan.bars,
      coordinateBars: apiScan.coordinateBars,
      symbol: apiScan.symbol,
      timeframe: apiScan.timeframe,
      visibleRange: apiScan.visibleRange,
      coordinateToIndex: apiScan.coordinateToIndex,
      indexToCoordinate: apiScan.indexToCoordinate,
      priceToCoordinate: apiScan.priceToCoordinate,
      diagnostics
    };

    for (const root of roots) {
      diagnostics.inspectedRoots.push(root.name);
      const found = scanObjectForBars(root.value, root.name, startedAt, diagnostics);
      if (found && found.bars.length > best.bars.length) {
        best.bars = found.bars;
        best.diagnostics.method = "object-scan";
        best.diagnostics.barPath = found.path;
        best.diagnostics.barCount = found.bars.length;
      }

      if (performance.now() - startedAt > MAX_SCAN_MS) {
        diagnostics.warnings.push("scan-time-budget-hit");
        break;
      }
    }

    best.symbol = best.symbol || inferSymbolFromBars(best.bars) || parseSymbolFromLocation();
    best.timeframe = best.timeframe || parseTimeframeFromLocation();
    const alignedBars = alignBarsToTimeframe(best.bars, best.timeframe);
    if (alignedBars.length > 0 && alignedBars.length < best.bars.length) {
      best.bars = alignedBars;
      best.diagnostics.aggregatedBarCount = alignedBars.length;
      best.diagnostics.aggregatedTimeframe = best.timeframe;
    }
    return best;
  }

  async function scanWidgetApis(diagnostics, clickContext = null) {
    const result = {
      bars: [],
      coordinateBars: [],
      symbol: parseSymbolFromLocation(),
      timeframe: parseTimeframeFromLocation(),
      visibleRange: null,
      coordinateToIndex: null,
      indexToCoordinate: null,
      priceToCoordinate: null,
      diagnostics
    };

    const widgetCandidates = [
      ["window.tvWidget", window.tvWidget],
      ["window.widget", window.widget],
      ["window.tradingViewWidget", window.tradingViewWidget],
      ["window.__tvWidget", window.__tvWidget],
      ["window.chartWidget", window.chartWidget],
      ["window.ChartApiInstance", window.ChartApiInstance],
      ["window.tradingViewApi", window.tradingViewApi],
      ["window.TradingView.widget", window.TradingView && window.TradingView.widget]
    ].filter((item) => item[1]);

    for (const [name, widget] of widgetCandidates) {
      diagnostics.inspectedRoots.push(name);
      const privateStore = extractPrivateSeriesBars(widget, diagnostics, clickContext);
      if (privateStore.bars.length > result.bars.length) {
        result.bars = privateStore.bars;
        result.coordinateBars = privateStore.bars;
        result.symbol = privateStore.symbol || result.symbol;
        result.timeframe = privateStore.timeframe || result.timeframe;
        result.visibleRange = privateStore.visibleRange || result.visibleRange;
        result.coordinateToIndex = privateStore.coordinateToIndex || result.coordinateToIndex;
        result.indexToCoordinate = privateStore.indexToCoordinate || result.indexToCoordinate;
        result.priceToCoordinate = privateStore.priceToCoordinate || result.priceToCoordinate;
        result.diagnostics.method = "chartWidget._model.mainSeries().bars";
        result.diagnostics.barPath = privateStore.path;
        result.diagnostics.barCount = privateStore.bars.length;
        result.diagnostics.hasCoordinateToIndex = Boolean(privateStore.coordinateToIndex);
      }

      // The private main-series store is the fastest and most precise source.
      // Keep probing if it only yielded a tiny slice; one bar is not enough for
      // MA/RSI/support context and caused intermittent demo misses.
      if (result.bars.length >= MIN_STABLE_HISTORY_BAR_COUNT) {
        return result;
      }

      const chart = getActiveChart(widget);
      if (!chart) {
        continue;
      }

      result.symbol = readChartSymbol(chart) || result.symbol;
      result.timeframe = readChartTimeframe(chart) || result.timeframe;
      result.visibleRange = readVisibleRange(chart) || result.visibleRange;

      const exportedBars = await exportBarsFromChart(chart, diagnostics);
      if (exportedBars.length > result.bars.length) {
        result.bars = exportedBars;
        result.diagnostics.method = "activeChart.exportData";
        result.diagnostics.barPath = `${name}.activeChart().exportData`;
        result.diagnostics.barCount = exportedBars.length;
      }
    }

    return result;
  }

  function extractPrivateSeriesBars(widget, diagnostics, clickContext = null) {
    const empty = {
      bars: [],
      symbol: null,
      timeframe: null,
      visibleRange: null,
      coordinateToIndex: null,
      indexToCoordinate: null,
      priceToCoordinate: null,
      path: null
    };

    try {
      const model = widget && (widget._model || safeCall(widget, "model"));
      const mainSeries = model && (safeCall(model, "mainSeries") || model._mainSeries);
      const timeScale = model && (safeCall(model, "timeScale") || model._timeScale || safeCall(widget, "getTimeScale"));
      const data = mainSeries && (safeCall(mainSeries, "data") || mainSeries._data);
      const priceScale = mainSeries && safeCall(mainSeries, "priceScale");
      const firstValue = mainSeries && safeCall(mainSeries, "firstValue");
      const barsStore = mainSeries && (
        safeCall(mainSeries, "bars") ||
        (data && safeCall(data, "bars")) ||
        (data && data.m_bars) ||
        mainSeries._bars
      );

      const coordinateToIndex = buildCoordinateToIndex(timeScale);
      const indexToCoordinate = buildIndexToCoordinate(timeScale);
      const focusedIndex = estimateFocusedIndex(clickContext, coordinateToIndex, indexToCoordinate);
      const bars = extractBarsFromBarsStore(barsStore, {
        endIndex: focusedIndex,
        maxCount: MAX_HISTORICAL_BARS + 4
      });
      if (bars.length < MIN_DIRECT_BAR_COUNT) {
        return empty;
      }

      const symbol = normalizeSymbolValue(
        safeCall(mainSeries, "symbol") ||
        mainSeries?._symbolInfo?.ticker ||
        mainSeries?._symbolInfo?.name ||
        mainSeries?._symbolInfo?.full_name ||
        null
      );

      const timeframe = normalizeTimeframe(
        safeCall(model, "interval") ||
        readWatchedValue(widget._resolutionWV) ||
        readWatchedValue(mainSeries._intervalChanged) ||
        parseTimeframeFromLocation()
      );

      return {
        bars,
        symbol,
        timeframe,
        visibleRange: readTimeScaleVisibleRange(timeScale),
        coordinateToIndex,
        indexToCoordinate,
        priceToCoordinate: buildPriceToCoordinate(priceScale, firstValue),
        path: "chartWidget._model.mainSeries().bars()"
      };
    } catch (error) {
      diagnostics.warnings.push("private-series-read-failed");
      return empty;
    }
  }

  function extractBarsFromBarsStore(barsStore, options = {}) {
    if (!barsStore) {
      return [];
    }

    const bars = [];
    const firstIndex = safeCall(barsStore, "firstIndex");
    const lastIndex = safeCall(barsStore, "lastIndex");

    if (Number.isFinite(firstIndex) && Number.isFinite(lastIndex) && typeof barsStore.valueAt === "function") {
      const focusedEnd = Number.isFinite(options.endIndex) ? Math.round(options.endIndex) + 2 : null;
      const maxCount = Number.isFinite(options.maxCount) ? Math.max(1, Math.round(options.maxCount)) : null;
      const readEnd = focusedEnd === null ? lastIndex : Math.min(lastIndex, focusedEnd);
      const readStart = focusedEnd === null || !maxCount
        ? firstIndex
        : Math.max(firstIndex, readEnd - maxCount + 1);

      for (let index = readStart; index <= readEnd; index += 1) {
        const value = safeCall(barsStore, "valueAt", index);
        const bar = normalizeBar(value);
        if (bar) {
          bar.index = index;
          bars.push(bar);
        }
      }

      if (bars.length < MIN_BAR_COUNT && focusedEnd !== null && maxCount) {
        const fallbackBars = [];
        const fallbackEnd = lastIndex;
        const fallbackStart = Math.max(firstIndex, fallbackEnd - maxCount + 1);
        for (let index = fallbackStart; index <= fallbackEnd; index += 1) {
          const value = safeCall(barsStore, "valueAt", index);
          const bar = normalizeBar(value);
          if (bar) {
            bar.index = index;
            fallbackBars.push(bar);
          }
        }
        if (fallbackBars.length > bars.length) {
          bars.splice(0, bars.length, ...fallbackBars);
        }
      }
    }

    if (bars.length >= MIN_BAR_COUNT) {
      return dedupeAndSortBars(bars);
    }

    const rawItems = barsStore._items;
    if (Array.isArray(rawItems)) {
      for (const row of rawItems) {
        const bar = normalizeBar(row && row.value ? row.value : row);
        if (bar) {
          if (row && Number.isInteger(row.index)) {
            bar.index = row.index;
          }
          bars.push(bar);
        }
      }
    }

    return dedupeAndSortBars(bars);
  }

  function readTimeScaleVisibleRange(timeScale) {
    if (!timeScale) {
      return null;
    }

    const strictRange = safeCall(timeScale, "visibleBarsStrictRange") ||
      safeCall(timeScale, "visibleExtendedDataRange") ||
      timeScale._visibleBars;

    if (!strictRange || typeof strictRange !== "object") {
      return null;
    }

    const first = safeNumber(strictRange.firstBar) ??
      safeNumber(strictRange._firstBar) ??
      safeNumber(strictRange.left) ??
      safeNumber(strictRange.from);
    const last = safeNumber(strictRange.lastBar) ??
      safeNumber(strictRange._lastBar) ??
      safeNumber(strictRange.right) ??
      safeNumber(strictRange.to);

    if (first == null || last == null) {
      return null;
    }

    return { firstIndex: first, lastIndex: last };
  }

  function buildCoordinateToIndex(timeScale) {
    if (!timeScale || typeof timeScale.coordinateToIndex !== "function") {
      return null;
    }

    return (coordinate) => {
      try {
        const index = timeScale.coordinateToIndex(coordinate);
        return Number.isFinite(index) ? Math.round(index) : null;
      } catch (error) {
        return null;
      }
    };
  }

  function estimateFocusedIndex(clickContext, coordinateToIndex, indexToCoordinate) {
    if (!clickContext || typeof coordinateToIndex !== "function" || !Number.isFinite(clickContext.clientX)) {
      return null;
    }

    const chartRect = getChartRect();
    const localX = chartRect && Number.isFinite(chartRect.left)
      ? clickContext.clientX - chartRect.left
      : clickContext.clientX;
    const localIndex = coordinateToIndex(localX);
    if (Number.isFinite(localIndex)) {
      return localIndex;
    }

    const fallbackIndex = coordinateToIndex(clickContext.clientX);
    return Number.isFinite(fallbackIndex) ? fallbackIndex : null;
  }

  function buildIndexToCoordinate(timeScale) {
    if (!timeScale || typeof timeScale.indexToCoordinate !== "function") {
      return null;
    }

    return (index) => {
      try {
        const coordinate = timeScale.indexToCoordinate(index);
        return Number.isFinite(coordinate) ? coordinate : null;
      } catch (error) {
        return null;
      }
    };
  }

  function buildPriceToCoordinate(priceScale, firstValue) {
    if (!priceScale || typeof priceScale.priceToCoordinate !== "function" || !Number.isFinite(firstValue)) {
      return null;
    }

    return (price) => {
      try {
        const coordinate = priceScale.priceToCoordinate(price, firstValue);
        return Number.isFinite(coordinate) ? coordinate : null;
      } catch (error) {
        return null;
      }
    };
  }

  function getActiveChart(widget) {
    const candidates = [
      () => safeCall(widget, "activeChart"),
      () => safeCall(widget, "chart"),
      () => widget.activeChart,
      () => widget.chart
    ];

    for (const getCandidate of candidates) {
      const chart = getCandidate();
      if (chart && typeof chart === "object") {
        return chart;
      }
    }

    return null;
  }

  async function exportBarsFromChart(chart, diagnostics) {
    const exporters = [
      ["exportData", () => safeCall(chart, "exportData", { includeTime: true, includeSeries: true })],
      ["exportData", () => safeCall(chart, "exportData")],
      ["getSeriesData", () => safeCall(chart, "getSeriesData")],
      ["getData", () => safeCall(chart, "getData")]
    ];

    for (const [name, getExport] of exporters) {
      try {
        const raw = await withTimeout(Promise.resolve(getExport()), 700);
        const bars = normalizeUnknownBarContainer(raw);
        if (bars.length >= MIN_BAR_COUNT) {
          diagnostics.exporter = name;
          return bars;
        }
      } catch (error) {
        diagnostics.warnings.push(`exporter-failed:${name}`);
      }
    }

    return [];
  }

  function scanObjectForBars(root, rootName, startedAt, diagnostics) {
    const seen = new WeakSet();
    const queue = [{ value: root, path: rootName, depth: 0 }];
    let inspected = 0;
    let best = null;

    while (queue.length > 0) {
      if (inspected > MAX_SCAN_NODES || performance.now() - startedAt > MAX_SCAN_MS) {
        break;
      }

      const current = queue.shift();
      inspected += 1;

      if (!current || !current.value) {
        continue;
      }

      const value = current.value;
      const valueType = typeof value;
      if (valueType !== "object" && valueType !== "function") {
        continue;
      }

      if (seen.has(value)) {
        continue;
      }
      seen.add(value);

      if (Array.isArray(value)) {
        const bars = normalizeBarArray(value);
        if (bars.length >= MIN_BAR_COUNT && (!best || bars.length > best.bars.length)) {
          best = { path: current.path, bars };
        }
        continue;
      }

      if (current.depth >= MAX_SCAN_DEPTH || isUnsafeObject(value)) {
        continue;
      }

      let keys = [];
      try {
        keys = Reflect.ownKeys(value).slice(0, MAX_OBJECT_KEYS);
      } catch (error) {
        diagnostics.warnings.push(`keys-failed:${current.path}`);
        continue;
      }

      for (const key of keys) {
        if (typeof key === "symbol") {
          continue;
        }

        if (shouldSkipKey(key)) {
          continue;
        }

        try {
          queue.push({
            value: value[key],
            path: `${current.path}.${key}`,
            depth: current.depth + 1
          });
        } catch (error) {
          diagnostics.warnings.push(`read-failed:${current.path}.${key}`);
        }
      }
    }

    return best;
  }

  function getTradingViewRoots() {
    const roots = [
      ["window.tvWidget", window.tvWidget],
      ["window.widget", window.widget],
      ["window.tradingViewWidget", window.tradingViewWidget],
      ["window.chartWidget", window.chartWidget],
      ["window.ChartApiInstance", window.ChartApiInstance],
      ["window.tradingViewApi", window.tradingViewApi],
      ["window.TradingView", window.TradingView],
      ["window.Datafeeds", window.Datafeeds]
    ];

    for (const key of Object.keys(window).slice(0, 500)) {
      if (shouldSkipKey(key)) {
        continue;
      }

      if (/trading|chart|tv|series|symbol|datafeed/i.test(key)) {
        try {
          roots.push([`window.${key}`, window[key]]);
        } catch (error) {
          // Ignore unreadable browser-owned properties.
        }
      }
    }

    return roots
      .filter((item) => item[1] && (typeof item[1] === "object" || typeof item[1] === "function"))
      .filter((item, index, list) => list.findIndex((other) => other[1] === item[1]) === index)
      .map(([name, value]) => ({ name, value }));
  }

  function normalizeUnknownBarContainer(raw) {
    if (!raw) {
      return [];
    }

    if (Array.isArray(raw)) {
      const direct = normalizeBarArray(raw);
      if (direct.length >= MIN_BAR_COUNT) {
        return direct;
      }
    }

    if (typeof raw !== "object") {
      return [];
    }

    const candidates = [];
    const queue = [{ value: raw, depth: 0 }];
    const seen = new WeakSet();

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current || !current.value || current.depth > 4) {
        continue;
      }

      const value = current.value;
      if (typeof value !== "object") {
        continue;
      }

      if (seen.has(value)) {
        continue;
      }
      seen.add(value);

      if (Array.isArray(value)) {
        const bars = normalizeBarArray(value);
        if (bars.length >= MIN_BAR_COUNT) {
          candidates.push(bars);
        }
        continue;
      }

      for (const key of Object.keys(value).slice(0, MAX_OBJECT_KEYS)) {
        if (shouldSkipKey(key)) {
          continue;
        }
        try {
          queue.push({ value: value[key], depth: current.depth + 1 });
        } catch (error) {
          // Ignore unreadable nested values.
        }
      }
    }

    candidates.sort((a, b) => b.length - a.length);
    return candidates[0] || [];
  }

  function normalizeBarArray(items) {
    const bars = [];

    for (const item of items) {
      const bar = normalizeBar(item);
      if (bar) {
        bars.push(bar);
      }
    }

    return dedupeAndSortBars(bars);
  }

  function normalizeBar(item) {
    if (!item) {
      return null;
    }

    if (Array.isArray(item)) {
      return normalizeArrayBar(item);
    }

    if (typeof item !== "object") {
      return null;
    }

    const rawTime = readFirst(item, ["time", "timestamp", "date", "datetime", "t", "T", "Time"]);
    const open = readMarketNumber(readFirst(item, ["open", "Open", "o", "O"]));
    const high = readMarketNumber(readFirst(item, ["high", "High", "h", "H"]));
    const low = readMarketNumber(readFirst(item, ["low", "Low", "l", "L"]));
    const close = readMarketNumber(readFirst(item, ["close", "Close", "c", "C", "value"]));
    const volume = readMarketNumber(readFirst(item, ["volume", "Volume", "vol", "Vol", "v", "V"]));
    const timestamp = normalizeTimestamp(rawTime);

    if (!timestamp || open === null || high === null || low === null || close === null) {
      return null;
    }

    return {
      timestamp,
      time: Math.floor(new Date(timestamp).getTime() / 1000),
      open,
      high,
      low,
      close,
      volume,
      raw: pickRawFields(item)
    };
  }

  function normalizeArrayBar(item) {
    if (item.length < 5) {
      return null;
    }

    const first = normalizeTimestamp(item[0]);
    const second = normalizeTimestamp(item[1]);
    const offset = first ? 0 : second ? 1 : -1;
    if (offset < 0) {
      return null;
    }

    const timestamp = offset === 0 ? first : second;
    const open = readMarketNumber(item[offset + 1]);
    const high = readMarketNumber(item[offset + 2]);
    const low = readMarketNumber(item[offset + 3]);
    const close = readMarketNumber(item[offset + 4]);
    const volume = readMarketNumber(item[offset + 5]);

    if (!timestamp || open === null || high === null || low === null || close === null) {
      return null;
    }

    return {
      timestamp,
      time: Math.floor(new Date(timestamp).getTime() / 1000),
      open,
      high,
      low,
      close,
      volume,
      raw: item.slice(0, 8)
    };
  }

  function pickClickedBar(bars, clickContext, scan, options = {}) {
    if (!bars || bars.length === 0) {
      return null;
    }

    const chartRect = getChartRect();
    const directIndex = getDirectIndexFromCoordinate(clickContext, chartRect, scan);
    if (directIndex != null) {
      const coordinateBars = Array.isArray(scan.coordinateBars) && scan.coordinateBars.length > 0
        ? scan.coordinateBars
        : bars;
      const coordinateBar = findBarByIndex(coordinateBars, directIndex, options.maxIndexDistance || 2);
      const directBar = coordinateBar
        ? bars.find((bar) => bar.timestamp === coordinateBar.timestamp) || coordinateBar
        : null;
      const positionedBar = directBar && coordinateBar
        ? { ...directBar, index: coordinateBar.index }
        : directBar;
      const clickNearBar = positionedBar
        ? options.allowNearestX || isClickNearBar(coordinateBar || positionedBar, clickContext, scan)
        : false;
      if (positionedBar && clickNearBar) {
        return {
          ...positionedBar,
          index: coordinateBar?.index ?? directBar.index ?? bars.findIndex((candidate) => candidate.timestamp === directBar.timestamp),
          visibleIndex: directIndex,
          mappingMethod: "timeScale.coordinateToIndex",
          clickRatio: getClickXRatio(clickContext, chartRect)
        };
      }
      if (directBar) {
        return null;
      }
      // TradingView mapped the click to a real logical index, but the main
      // series has no candle there. This is empty chart space, not a reason
      // to guess the nearest candle by horizontal ratio.
      return null;
    }

    const visibleBars = filterVisibleBars(bars, scan.visibleRange);
    const pool = visibleBars.length >= MIN_BAR_COUNT ? visibleBars : bars;
    const ratio = getClickXRatio(clickContext, chartRect);
    const targetTime = estimateTargetTime(pool, ratio, scan.visibleRange);

    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < pool.length; index += 1) {
      const distance = Math.abs(pool[index].time - targetTime);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    }

    const bar = pool[bestIndex];
    const globalIndex = bars.findIndex((candidate) => candidate.timestamp === bar.timestamp);

    return {
      ...bar,
      index: globalIndex >= 0 ? globalIndex : bestIndex,
      visibleIndex: bestIndex,
      mappingMethod: scan.visibleRange ? "visible-range-time-ratio" : "chart-width-index-ratio",
      clickRatio: ratio
    };
  }

  function buildClusterRange(bars, clickContext, scan) {
    if (!Array.isArray(bars) || bars.length < 2) {
      return null;
    }

    const startContext = {
      ...clickContext,
      clientX: clickContext.rangeStartX,
      clientY: clickContext.rangeStartY
    };
    const endContext = {
      ...clickContext,
      clientX: clickContext.rangeEndX,
      clientY: clickContext.rangeEndY
    };

    const clusterEndpointOptions = {
      allowNearestX: true,
      maxIndexDistance: MAX_CLUSTER_ENDPOINT_INDEX_DISTANCE
    };
    const startBar = pickClickedBar(bars, startContext, scan, clusterEndpointOptions);
    const endBar = pickClickedBar(bars, endContext, scan, clusterEndpointOptions);
    const clusterBars = sliceBarsBetween(bars, startBar, endBar);

    if (!startBar || !endBar || clusterBars.length < 2) {
      return null;
    }

    return {
      startBar: clusterBars[0],
      endBar: clusterBars[clusterBars.length - 1],
      bars: clusterBars
    };
  }

  function sliceBarsBetween(bars, startBar, endBar) {
    if (!startBar || !endBar) {
      return [];
    }

    const startIndex = bars.findIndex((bar) => bar.timestamp === startBar.timestamp);
    const endIndex = bars.findIndex((bar) => bar.timestamp === endBar.timestamp);
    if (startIndex < 0 || endIndex < 0) {
      return [];
    }

    const from = Math.min(startIndex, endIndex);
    const to = Math.max(startIndex, endIndex);
    return bars.slice(from, to + 1);
  }

  function getDirectIndexFromCoordinate(clickContext, chartRect, scan) {
    if (typeof scan.coordinateToIndex !== "function" || !Number.isFinite(clickContext.clientX)) {
      return null;
    }

    const localX = chartRect && Number.isFinite(chartRect.left)
      ? clickContext.clientX - chartRect.left
      : clickContext.clientX;
    const localIndex = scan.coordinateToIndex(localX);
    if (Number.isFinite(localIndex)) {
      return localIndex;
    }

    const fallbackIndex = scan.coordinateToIndex(clickContext.clientX);
    return Number.isFinite(fallbackIndex) ? fallbackIndex : null;
  }

  function findBarByIndex(bars, index, maxDistance = 2) {
    let nearest = null;
    let nearestDistance = Number.POSITIVE_INFINITY;

    for (const bar of bars) {
      if (!Number.isFinite(bar.index)) {
        continue;
      }

      const distance = Math.abs(bar.index - index);
      if (distance < nearestDistance) {
        nearest = bar;
        nearestDistance = distance;
      }
    }

    return nearestDistance <= maxDistance ? nearest : null;
  }

  function isClickNearBar(bar, clickContext, scan) {
    if (
      typeof scan.indexToCoordinate !== "function" ||
      typeof scan.priceToCoordinate !== "function" ||
      !Number.isFinite(clickContext.clientX) ||
      !Number.isFinite(clickContext.clientY)
    ) {
      return true;
    }

    const candleX = scan.indexToCoordinate(bar.index);
    const highY = scan.priceToCoordinate(bar.high);
    const lowY = scan.priceToCoordinate(bar.low);
    if (!Number.isFinite(candleX) || !Number.isFinite(highY) || !Number.isFinite(lowY)) {
      return true;
    }

    const chartRect = getChartRect();
    const clickCoordinates = [clickContext.clientX];
    const clickYCoordinates = [clickContext.clientY];
    if (chartRect && Number.isFinite(chartRect.left)) {
      clickCoordinates.push(clickContext.clientX - chartRect.left);
    }
    if (chartRect && Number.isFinite(chartRect.top)) {
      clickYCoordinates.push(clickContext.clientY - chartRect.top);
    }

    const nextCandleX = scan.indexToCoordinate(bar.index + 1);
    const barSpacing = Number.isFinite(nextCandleX) ? Math.abs(nextCandleX - candleX) : 0;
    const horizontalTolerance = Math.max(12, Math.min(180, barSpacing * 0.42));
    const verticalTolerance = 22;
    const top = Math.min(highY, lowY) - verticalTolerance;
    const bottom = Math.max(highY, lowY) + verticalTolerance;
    const nearX = clickCoordinates.some((x) => Math.abs(x - candleX) <= horizontalTolerance);
    const nearY = clickYCoordinates.some((y) => y >= top && y <= bottom);

    return nearX && nearY;
  }

  function filterVisibleBars(bars, visibleRange) {
    if (!visibleRange || visibleRange.from == null || visibleRange.to == null) {
      return [];
    }

    const from = Number(visibleRange.from);
    const to = Number(visibleRange.to);
    if (!Number.isFinite(from) || !Number.isFinite(to)) {
      return [];
    }

    return bars.filter((bar) => bar.time >= from && bar.time <= to);
  }

  function estimateTargetTime(pool, ratio, visibleRange) {
    if (visibleRange && visibleRange.from != null && visibleRange.to != null) {
      return Number(visibleRange.from) + ratio * (Number(visibleRange.to) - Number(visibleRange.from));
    }

    const index = Math.max(0, Math.min(pool.length - 1, Math.round(ratio * (pool.length - 1))));
    return pool[index].time;
  }

  function getClickXRatio(clickContext, chartRect) {
    if (!chartRect || !Number.isFinite(clickContext.clientX)) {
      return 0.5;
    }

    const raw = (clickContext.clientX - chartRect.left) / Math.max(1, chartRect.width);
    return Math.max(0, Math.min(1, raw));
  }

  function getChartRect() {
    const canvases = Array.from(document.querySelectorAll("canvas"))
      .map((canvas) => ({ element: canvas, rect: canvas.getBoundingClientRect() }))
      .filter((item) => item.rect.width > 80 && item.rect.height > 80)
      .sort((a, b) => (b.rect.width * b.rect.height) - (a.rect.width * a.rect.height));

    if (canvases[0]) {
      return canvases[0].rect;
    }

    const candidate = document.querySelector("[class*='chart'], [id*='chart'], [class*='pane']");
    return candidate ? candidate.getBoundingClientRect() : null;
  }

  function limitHistoricalBars(bars, clickedBar, maxCount) {
    if (!Array.isArray(bars) || bars.length === 0) {
      return [];
    }

    const clickedPosition = clickedBar
      ? bars.findIndex((bar) => bar.timestamp === clickedBar.timestamp)
      : -1;
    const end = clickedPosition >= 0 ? clickedPosition + 1 : bars.length;
    const start = Math.max(0, end - maxCount);
    return bars.slice(start, end);
  }

  function readChartSymbol(chart) {
    const symbol = safeCall(chart, "symbol") || safeCall(chart, "symbolExt") || chart.symbol;
    return normalizeSymbolValue(symbol);
  }

  function normalizeSymbolValue(symbol) {
    if (typeof symbol === "string") {
      return symbol.replace(/^(?:HOSE|HNX|UPCOM):/i, "").trim().toUpperCase() || null;
    }
    if (symbol && typeof symbol === "object") {
      const value = symbol.ticker || symbol.name || symbol.full_name || symbol.short_name;
      return value
        ? String(value).replace(/^(?:HOSE|HNX|UPCOM):/i, "").trim().toUpperCase() || null
        : null;
    }
    return null;
  }

  function readChartTimeframe(chart) {
    const value = safeCall(chart, "resolution") || safeCall(chart, "interval") || chart.resolution || chart.interval;
    return normalizeTimeframe(value);
  }

  function readVisibleRange(chart) {
    const range = safeCall(chart, "getVisibleRange") || safeCall(chart, "visibleRange");
    if (!range || typeof range !== "object") {
      return null;
    }

    const from = safeNumber(range.from);
    const to = safeNumber(range.to);
    return from != null && to != null ? { from, to } : null;
  }

  function parseSymbolFromLocation() {
    const value = new URLSearchParams(location.search).get("symbol");
    return value ? value.replace(/^HOSE:/i, "").trim().toUpperCase() : null;
  }

  function parseTimeframeFromLocation() {
    const value = new URLSearchParams(location.search).get("interval");
    if (!value) {
      return null;
    }
    return value === "D" ? "1D" : value;
  }

  function normalizeTimeframe(value) {
    if (value == null || value === "") {
      return null;
    }

    if (typeof value === "object") {
      const raw = value.value || value.interval || value.resolution || value._value;
      return normalizeTimeframe(raw);
    }

    const text = String(value).trim();
    return text === "D" ? "1D" : text;
  }

  function readWatchedValue(value) {
    if (!value) {
      return null;
    }

    return safeCall(value, "value") ||
      safeCall(value, "getValue") ||
      safeCall(value, "get") ||
      value.value ||
      value._value ||
      null;
  }

  function inferSymbolFromBars() {
    return parseSymbolFromLocation();
  }

  function isTradingViewFrame() {
    return /\/tradingview\/?/i.test(location.pathname) ||
      /tradingview/i.test(location.href) ||
      Boolean(window.TradingView || window.ChartApiInstance || window.chartWidget || window.tradingViewApi) ||
      Boolean(document.querySelector("script[src*='/tradingview/'], script[src*='charting_library']"));
  }

  function postToIsolated(payload) {
    const message = {
      source: SOURCE_MAIN,
      type: payload.type || RESPONSE_TYPE,
      requestId: payload.requestId,
      requestToken: payload.requestToken,
      requestSequence: payload.requestSequence,
      payload
    };

    window.postMessage(message, "*");

    let nextWindow = window.parent;
    while (nextWindow && nextWindow !== window) {
      try {
        nextWindow.postMessage({
          ...message,
          forwardedFromFrame: location.href
        }, "*");
      } catch (error) {
        break;
      }

      if (nextWindow === window.top) {
        break;
      }

      try {
        nextWindow = nextWindow.parent;
      } catch (error) {
        break;
      }
    }
  }

  function dedupeAndSortBars(bars) {
    const byTime = new Map();
    for (const bar of bars) {
      byTime.set(bar.timestamp, bar);
    }
    return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  }

  function alignBarsToTimeframe(bars, timeframe) {
    if (!Array.isArray(bars) || bars.length < 2) {
      return bars || [];
    }

    const normalized = normalizeTimeframe(timeframe);
    const minuteTarget = /^\d+$/.test(normalized || "") ? Number(normalized) : null;
    const isDailyOrHigher = ["1D", "1W", "1M"].includes(normalized);
    if ((!minuteTarget || minuteTarget <= 1) && !isDailyOrHigher) {
      return bars;
    }

    const sampleIntervals = [];
    for (let index = 1; index < Math.min(bars.length, 120); index += 1) {
      const delta = Number(bars[index].time) - Number(bars[index - 1].time);
      if (delta > 0 && delta < 86400 * 10) {
        sampleIntervals.push(delta);
      }
    }
    sampleIntervals.sort((a, b) => a - b);
    const medianInterval = sampleIntervals[Math.floor(sampleIntervals.length / 2)] || 0;
    const targetSeconds = minuteTarget ? minuteTarget * 60 : normalized === "1D" ? 86400 : 86400 * 5;
    if (!medianInterval || medianInterval >= targetSeconds * 0.8) {
      return bars;
    }

    const groups = new Map();
    for (const bar of bars) {
      const key = timeframeBucketKey(bar, normalized, minuteTarget);
      if (!key) {
        continue;
      }
      const existing = groups.get(key);
      if (!existing) {
        groups.set(key, { ...bar, raw: null });
        continue;
      }
      existing.high = Math.max(existing.high, bar.high);
      existing.low = Math.min(existing.low, bar.low);
      existing.close = bar.close;
      existing.volume = Number.isFinite(existing.volume) || Number.isFinite(bar.volume)
        ? Number(existing.volume || 0) + Number(bar.volume || 0)
        : null;
    }
    return Array.from(groups.values()).sort((a, b) => a.time - b.time);
  }

  function timeframeBucketKey(bar, timeframe, minuteTarget) {
    if (!bar || !Number.isFinite(bar.time)) {
      return null;
    }
    if (minuteTarget) {
      return String(Math.floor(bar.time / (minuteTarget * 60)));
    }

    const local = new Date((bar.time + 7 * 3600) * 1000);
    const year = local.getUTCFullYear();
    const month = local.getUTCMonth() + 1;
    const day = local.getUTCDate();
    if (timeframe === "1M") {
      return `${year}-${String(month).padStart(2, "0")}`;
    }
    if (timeframe === "1W") {
      const weekday = (local.getUTCDay() + 6) % 7;
      const monday = new Date(Date.UTC(year, month - 1, day - weekday));
      return monday.toISOString().slice(0, 10);
    }
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  function readFirst(object, keys) {
    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(object, key)) {
        return object[key];
      }
    }
    return null;
  }

  function readMarketNumber(value) {
    if (value == null || value === "") {
      return null;
    }

    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }

    const text = String(value).trim().toUpperCase();
    if (!text) {
      return null;
    }

    const multiplier = text.includes("M") ? 1000000 : text.includes("K") ? 1000 : 1;
    const cleaned = text.replace(/,/g, "").replace(/[^0-9.+-]/g, "");
    if (!cleaned || cleaned === "-" || cleaned === "+") {
      return null;
    }

    const number = Number(cleaned);
    return Number.isFinite(number) ? number * multiplier : null;
  }

  function normalizeTimestamp(value) {
    if (value == null || value === "") {
      return null;
    }

    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return value.toISOString();
    }

    if (typeof value === "number") {
      const milliseconds = value > 1000000000000 ? value : value * 1000;
      const date = new Date(milliseconds);
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    }

    const text = String(value).trim();
    const numeric = Number(text);
    if (Number.isFinite(numeric)) {
      return normalizeTimestamp(numeric);
    }

    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  function safeCall(target, method, ...args) {
    try {
      if (!target || typeof target[method] !== "function") {
        return null;
      }
      return target[method](...args);
    } catch (error) {
      return null;
    }
  }

  function safeNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function shouldSkipKey(key) {
    return /^(window|document|parent|top|self|frames|localStorage|sessionStorage|indexedDB|chrome|location|navigator|performance)$/i.test(key)
      || /^(__)?finpilot/i.test(key);
  }

  function isUnsafeObject(value) {
    return value === window || value === document || value === document.documentElement || value === document.body;
  }

  function pickRawFields(item) {
    const raw = {};
    for (const key of ["time", "timestamp", "date", "open", "high", "low", "close", "volume", "o", "h", "l", "c", "v"]) {
      if (Object.prototype.hasOwnProperty.call(item, key)) {
        raw[key] = item[key];
      }
    }
    return raw;
  }

  function createSecureChannelId() {
    if (globalThis.crypto?.getRandomValues) {
      const bytes = new Uint8Array(32);
      globalThis.crypto.getRandomValues(bytes);
      return `ws-${Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("")}`;
    }
    if (globalThis.crypto?.randomUUID) {
      const value = `${globalThis.crypto.randomUUID()}${globalThis.crypto.randomUUID()}`.replace(/-/g, "");
      return `ws-${value.slice(0, 64)}`;
    }
    return null;
  }

  function withTimeout(promise, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        }
      );
    });
  }

  function normalizeError(error) {
    return {
      name: error && error.name ? error.name : "Error",
      message: error && error.message ? error.message : String(error)
    };
  }

  // Chrome refuses to inject the same file into both MAIN and ISOLATED worlds,
  // so the parser (ws-feed-engine.js) lives only in the ISOLATED top frame.
  // The MAIN-world tap forwards raw frame text and lets content.js parse.
  const feedTap = createFeedTapPipeline();

  function createFeedTapPipeline() {
    const pendingFrames = [];
    let flushTimer = null;
    let debugFlagCache = { value: false, checkedAt: 0 };

    function handleFrameText(text, origin) {
      if (typeof text !== "string" || !text || text.length > WS_MAX_FRAME_CHARS) {
        return;
      }
      // Cheap pre-filter: only JSON-bearing frames are worth shipping across
      // the world boundary; binary/opaque payloads are dropped here.
      if (!text.includes("{") && !text.includes("[")) {
        return;
      }
      if (isDebugEnabled()) {
        recordDebugFrame(text, origin);
      }
      pendingFrames.push(text);
      if (pendingFrames.length > WS_MAX_FRAMES_PER_BATCH) {
        pendingFrames.shift();
      }
      scheduleFlush();
    }

    function handleFrameValue(value, origin) {
      if (typeof value === "string") {
        handleFrameText(value, origin);
        return;
      }
      if (!value || typeof value !== "object") {
        return;
      }
      let serialized = "";
      try {
        serialized = JSON.stringify(value);
      } catch (error) {
        return;
      }
      handleFrameText(serialized, origin);
    }

    function scheduleFlush() {
      if (flushTimer !== null) {
        return;
      }
      flushTimer = window.setTimeout(() => {
        flushTimer = null;
        flushPendingFrames();
      }, WS_FLUSH_INTERVAL_MS);
    }

    function flushPendingFrames() {
      if (!pendingFrames.length) {
        return;
      }
      const frames = pendingFrames.splice(0, pendingFrames.length);
      wsBatchSequence = wsBatchSequence >= Number.MAX_SAFE_INTEGER ? 1 : wsBatchSequence + 1;
      try {
        window.top.postMessage({
          source: WS_SOURCE,
          type: WS_FRAMES_TYPE,
          schemaVersion: WS_BATCH_SCHEMA_VERSION,
          channelId: WS_CHANNEL_ID,
          sequence: wsBatchSequence,
          frameCount: frames.length,
          frames,
          capturedAtMs: Date.now(),
          frameUrl: location.href
        }, "*");
      } catch (error) {
        // Cross-origin top access failures are non-fatal; drop the batch.
      }
    }

    function isDebugEnabled() {
      const now = Date.now();
      if (now - debugFlagCache.checkedAt > 5000) {
        let enabled = window.__finpilotWsDebug === true;
        if (!enabled) {
          try {
            enabled = window.localStorage?.getItem(WS_DEBUG_FLAG) === "1";
          } catch (error) {
            enabled = false;
          }
        }
        debugFlagCache = { value: enabled, checkedAt: now };
      }
      return debugFlagCache.value;
    }

    function recordDebugFrame(sample, origin) {
      const frames = Array.isArray(window.__finpilotWsDebugFrames) ? window.__finpilotWsDebugFrames : [];
      frames.push({
        at: new Date().toISOString(),
        frame_url: redactWsDebugSample(location.href),
        origin: origin || "websocket",
        sample: redactWsDebugSample(sample)
      });
      window.__finpilotWsDebugFrames = frames.slice(-WS_DEBUG_MAX_FRAMES);
    }

    function redactWsDebugSample(sample) {
      return String(sample || "")
        .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[REDACTED_API_KEY]")
        .replace(/Bearer\s+[A-Za-z0-9._~+\-/=]+/gi, "Bearer [REDACTED]")
        .replace(/(["'](?:token|secret|authorization|cookie)["']\s*:\s*["'])[^"']+/gi, "$1[REDACTED]")
        .replace(/([?&](?:key|token|secret|signature|auth)=)[^&#\s]+/gi, "$1[REDACTED]")
        .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]")
        .slice(0, WS_DEBUG_FRAME_SAMPLE_CHARS);
    }

    return { handleFrameText, handleFrameValue };
  }

  function installWebSocketTap() {
    const NativeWebSocket = window.WebSocket;
    if (typeof NativeWebSocket !== "function" || NativeWebSocket.__finpilotWsTapInstalled) {
      return;
    }

    const TappedWebSocket = new Proxy(NativeWebSocket, {
      construct(target, args, newTarget) {
        const socket = Reflect.construct(target, args, newTarget);
        try {
          socket.addEventListener("message", (event) => {
            try {
              handleSocketFrame(event);
            } catch (error) {
              // The tap must never disturb the page's own socket handling.
            }
          });
        } catch (error) {
          // Listener installation failed; leave the socket untouched.
        }
        return socket;
      }
    });

    try {
      Object.defineProperty(TappedWebSocket, "__finpilotWsTapInstalled", {
        value: true,
        configurable: false,
        enumerable: false
      });
    } catch (error) {
      // Marker is best-effort only.
    }
    window.WebSocket = TappedWebSocket;

    function handleSocketFrame(event) {
      const data = event?.data;
      if (typeof data === "string") {
        feedTap.handleFrameText(data, "websocket");
        return;
      }
      if (data instanceof ArrayBuffer) {
        if (data.byteLength > 0 && data.byteLength <= 500000) {
          feedTap.handleFrameText(new TextDecoder("utf-8", { fatal: false }).decode(data), "websocket");
        }
        return;
      }
      if (typeof Blob !== "undefined" && data instanceof Blob) {
        if (data.size > 0 && data.size <= 500000) {
          data.text().then((text) => feedTap.handleFrameText(text, "websocket")).catch(() => {});
        }
      }
    }
  }

  // iBoard v2 receives quotes through a SharedWorker (mqtt.worker-*.js) and
  // fans them out over MessagePort, so the page never opens its own WebSocket.
  // Listening on the port also covers pages where the broker uses WebTransport
  // or runs the socket inside the worker where page-world taps cannot reach.
  function installSharedWorkerTap() {
    const NativeSharedWorker = window.SharedWorker;
    if (typeof NativeSharedWorker !== "function" || NativeSharedWorker.__finpilotWsTapInstalled) {
      return;
    }

    const TappedSharedWorker = new Proxy(NativeSharedWorker, {
      construct(target, args, newTarget) {
        const worker = Reflect.construct(target, args, newTarget);
        try {
          worker.port.addEventListener("message", (event) => {
            try {
              feedTap.handleFrameValue(event?.data, "shared-worker");
            } catch (error) {
              // The tap must never disturb the page's own worker messaging.
            }
          });
          // The page may use onmessage (which auto-starts the port) or may
          // call start() itself; calling start() here is safe either way and
          // guarantees our listener actually receives events.
          worker.port.start();
        } catch (error) {
          // Listener installation failed; leave the worker untouched.
        }
        return worker;
      }
    });

    try {
      Object.defineProperty(TappedSharedWorker, "__finpilotWsTapInstalled", {
        value: true,
        configurable: false,
        enumerable: false
      });
    } catch (error) {
      // Marker is best-effort only.
    }
    window.SharedWorker = TappedSharedWorker;
  }
})();
