(function () {
  "use strict";

  if (window.top === window.self) {
    return;
  }

  const DEFAULT_TIMEFRAME = "1D";
  const CHART_CLICK_DELAY_MS = 0;
  const SIGNAL_CHART_CONTROL_LABELS = new Set([
    "1", "3", "5", "15", "30", "45", "60", "120", "240",
    "D", "W", "M", "1D", "5D", "1M", "3M", "6M", "1Y", "5Y", "ALL"
  ]);
  let lastFrameAnalysisAt = 0;

  document.documentElement.dataset.finpilotFrameBridge = "true";

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (!message || message.source !== "finpilot-frame") {
      return;
    }

    const childFrame = findFrameByWindow(event.source);
    if (!childFrame) {
      return;
    }
    const childRect = childFrame.getBoundingClientRect();
    window.parent.postMessage({
      ...message,
      clientX: childRect.left + Number(message.clientX || 0),
      clientY: childRect.top + Number(message.clientY || 0)
    }, "*");
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Alt") {
      postAltState(true);
    }
  }, true);

  document.addEventListener("keyup", (event) => {
    if (event.key === "Alt") {
      postAltState(false);
    }
  }, true);

  document.addEventListener("mousemove", (event) => {
    if (event.altKey) {
      postAltState(true);
    }
  }, true);

  window.addEventListener("blur", () => postAltState(false));

  document.addEventListener("pointerdown", (event) => {
    if (!isCompactSignalChartControlTarget(event.target)) {
      return;
    }
    window.parent.postMessage({
      source: "finpilot-frame",
      type: "chart-control"
    }, "*");
  }, true);

  let geometryChangeTimer = null;
  const postGeometryChange = (reason) => {
    window.clearTimeout(geometryChangeTimer);
    geometryChangeTimer = window.setTimeout(() => {
      window.parent.postMessage({
        source: "finpilot-frame",
        type: "chart-geometry-change",
        reason
      }, "*");
    }, 40);
  };
  document.addEventListener("wheel", () => postGeometryChange("wheel"), { capture: true, passive: true });
  document.addEventListener("pointerup", () => postGeometryChange("pointerup"), true);

  const handleFrameAnalysisEvent = (event) => {
    if (event.button !== 0 || !event.altKey) {
      return;
    }

    const chartRect = getFrameInteractiveChartRect(findChartRect())
      || { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    if (!pointInRect(event.clientX, event.clientY, chartRect)) {
      postChartClick(event.clientX, event.clientY, false, null, { timeframe: DEFAULT_TIMEFRAME });
      return;
    }

    consumeHandledChartEvent(event);
    const now = Date.now();
    if (now - lastFrameAnalysisAt < 180) {
      return;
    }
    lastFrameAnalysisAt = now;

    const clickPoint = { clientX: event.clientX, clientY: event.clientY };
    window.setTimeout(() => {
      const text = normalizeText(document.body?.textContent || "");
      const symbol = inferSymbolFromText(text);
      postChartClick(
        clickPoint.clientX,
        clickPoint.clientY,
        true,
        symbol,
        collectChartContext(text, symbol)
      );
    }, CHART_CLICK_DELAY_MS);
  };

  ["pointerdown", "mousedown", "click"].forEach((eventName) => {
    document.addEventListener(eventName, handleFrameAnalysisEvent, true);
  });

  function postChartClick(clientX, clientY, hasCandle, symbol, chartContext) {
    window.parent.postMessage({
      source: "finpilot-frame",
      type: "chart-click",
      clientX,
      clientY,
      hasCandle,
      symbol,
      chartContext
    }, "*");
  }

  function postAltState(active) {
    window.parent.postMessage({
      source: "finpilot-frame",
      type: "alt-state",
      active
    }, "*");
  }

  function findFrameByWindow(sourceWindow) {
    return Array.from(document.querySelectorAll("iframe"))
      .find((iframe) => iframe.contentWindow === sourceWindow) || null;
  }

  function isCompactSignalChartControlTarget(target) {
    let candidate = target instanceof Element ? target : null;
    for (let depth = 0; candidate && depth < 5; depth += 1) {
      const text = String(candidate.textContent || "").trim().replace(/\s+/g, "").toUpperCase();
      if (SIGNAL_CHART_CONTROL_LABELS.has(text)) {
        const rect = candidate.getBoundingClientRect();
        return rect.width > 8 && rect.width <= 110 && rect.height > 8 && rect.height <= 64;
      }
      candidate = candidate.parentElement;
    }
    return false;
  }

  function findChartRect() {
    const selector = [
      "iframe",
      "canvas",
      "svg",
      "[class*='chart' i]",
      "[id*='chart' i]",
      "[class*='trading' i]",
      "[id*='trading' i]",
      "[class*='tv-' i]",
      "[id*='tv-' i]"
    ].join(",");
    const candidates = Array.from(document.querySelectorAll(selector))
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => (
        rect.width >= 420
        && rect.height >= 240
        && rect.bottom > 100
        && rect.right > 240
        && rect.top < window.innerHeight - 80
      ))
      .map(({ element, rect }) => {
        const name = `${element.id || ""} ${String(element.className || "")}`;
        const chartBias = /chart|trading|tv-|technical/i.test(name) ? 1.45 : 1;
        const leftBias = rect.left < window.innerWidth * 0.72 ? 1.18 : 0.82;
        return { rect, score: rect.width * rect.height * chartBias * leftBias };
      })
      .sort((left, right) => right.score - left.score);
    return candidates.length ? clampRectToViewport(candidates[0].rect) : null;
  }

  function getFrameInteractiveChartRect(rect) {
    if (!rect) {
      return null;
    }
    if (rect.left > 20 || rect.top > 20) {
      return clampRectToViewport(rect);
    }
    const leftInset = Math.min(58, Math.max(34, rect.width * 0.055));
    const rightInset = Math.min(78, Math.max(48, rect.width * 0.075));
    const topInset = Math.min(54, Math.max(36, rect.height * 0.075));
    const bottomInset = Math.min(54, Math.max(34, rect.height * 0.075));
    return {
      left: rect.left + leftInset,
      top: rect.top + topInset,
      width: Math.max(0, rect.width - leftInset - rightInset),
      height: Math.max(0, rect.height - topInset - bottomInset)
    };
  }

  function clampRectToViewport(rect) {
    const left = Math.max(0, rect.left);
    const top = Math.max(0, rect.top);
    const right = Math.min(window.innerWidth, rect.right);
    const bottom = Math.min(window.innerHeight, rect.bottom);
    return {
      left,
      top,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top)
    };
  }

  function pointInRect(x, y, rect) {
    return Boolean(rect)
      && x >= rect.left
      && x <= rect.left + rect.width
      && y >= rect.top
      && y <= rect.top + rect.height;
  }

  function consumeHandledChartEvent(event) {
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
  }

  function collectChartContext(text, symbol) {
    if (!symbol) {
      return { timeframe: DEFAULT_TIMEFRAME, hasOhlc: false };
    }
    const chartStart = findFirstIndex(text, [`${symbol} -`, `${symbol} ·`, `${symbol} `, `${symbol}1`, `${symbol}D`]);
    const exchangeStart = text.indexOf("HOSE");
    const fallbackStart = exchangeStart >= 0 ? Math.max(0, exchangeStart - 180) : 0;
    const chartText = chartStart >= 0
      ? text.slice(chartStart, chartStart + 760)
      : text.slice(fallbackStart, fallbackStart + 760);
    const normalizedChartText = chartText.replace(/\u2212/g, "-");
    const foldedChartText = foldText(chartText);
    const timeframeMatch = chartText.match(new RegExp(`${escapeRegExp(symbol)}\\s*(?:-|·)\\s*([A-Za-z0-9]+)`, "i"));
    const priceToken = "([+\\-]?\\d+(?:[.,]\\d{1,2})?)";
    const ohlcMatch = normalizedChartText.match(new RegExp(`O\\s*${priceToken}\\s*H\\s*${priceToken}\\s*L\\s*${priceToken}\\s*C\\s*${priceToken}`, "i"));
    const openMatch = ohlcMatch || normalizedChartText.match(new RegExp(`O\\s*${priceToken}`, "i"));
    const highMatch = ohlcMatch || normalizedChartText.match(new RegExp(`H\\s*${priceToken}`, "i"));
    const lowMatch = ohlcMatch || normalizedChartText.match(new RegExp(`L\\s*${priceToken}`, "i"));
    const closeMatch = ohlcMatch || normalizedChartText.match(new RegExp(`C\\s*${priceToken}`, "i"));
    const changeMatch = normalizedChartText.match(new RegExp(`C\\s*${priceToken}.*?([+\\-]\\d+(?:[.,]\\d+)?)\\s*\\(([+\\-]\\d+(?:[.,]\\d+)?)\\s*%\\)`, "i"));
    const volumeMatch = foldedChartText.match(/khoi luong\s*([+-]?\d[\d.,]*(?:\s*[km])?)/i);

    return {
      timeframe: normalizeTimeframe(timeframeMatch?.[1] || inferTimeframeNearSymbol(text, symbol)),
      open: ohlcMatch ? parseMarketNumber(ohlcMatch[1]) : (openMatch ? parseMarketNumber(openMatch[1]) : null),
      high: ohlcMatch ? parseMarketNumber(ohlcMatch[2]) : (highMatch ? parseMarketNumber(highMatch[1]) : null),
      low: ohlcMatch ? parseMarketNumber(ohlcMatch[3]) : (lowMatch ? parseMarketNumber(lowMatch[1]) : null),
      close: ohlcMatch ? parseMarketNumber(ohlcMatch[4]) : (closeMatch ? parseMarketNumber(closeMatch[1]) : null),
      candleChange: changeMatch ? parseMarketNumber(changeMatch[2]) : null,
      candleChangePercent: changeMatch ? parseMarketNumber(changeMatch[3]) : null,
      volume: volumeMatch ? parseMarketNumber(volumeMatch[1]) : null,
      hasOhlc: Boolean(ohlcMatch || (openMatch && highMatch && lowMatch && closeMatch))
    };
  }

  function inferTimeframeNearSymbol(text, symbol) {
    const source = normalizeText(text);
    const symbolIndex = source.indexOf(symbol);
    const localText = symbolIndex >= 0 ? source.slice(symbolIndex, symbolIndex + 220) : source.slice(0, 220);
    const match = localText.match(new RegExp(`${escapeRegExp(symbol)}\\s*[-·•]?\\s*(1D|D|5D|\\d{1,3}m?|\\d{1,2}h)\\s*[-·•]?\\s*(?:HOSE|HNX|UPCOM)?`, "i"));
    return match?.[1] || null;
  }

  function inferSymbolFromText(text) {
    const upperText = String(text || "").toUpperCase();
    const patterns = [
      /\b([A-Z][A-Z0-9]{1,5})\s*\(\s*(?:HOSE|HNX|UPCOM)\s*\)/,
      /\b([A-Z][A-Z0-9]{1,5})\s*[·-]\s*(?:\d+\s*[MHDW]?|[DWM])\s*[·-]\s*(?:HOSE|HNX|UPCOM)\b/,
      /\b(?:HOSE|HNX|UPCOM):([A-Z][A-Z0-9]{1,5})\b/
    ];
    for (const pattern of patterns) {
      const match = upperText.match(pattern);
      if (/^[A-Z]{3}$/.test(match?.[1] || "")) {
        return match[1];
      }
    }
    return null;
  }

  function parseMarketNumber(value) {
    const raw = String(value ?? "").replace(/\u2212/g, "-").trim();
    const match = raw.match(/[+-]?\d[\d.,]*(?:\s*[KM])?/i);
    if (!match) {
      return null;
    }
    const token = match[0].trim();
    const unit = token.match(/([KM])\s*$/i)?.[1]?.toUpperCase();
    const multiplier = unit === "M" ? 1000000 : unit === "K" ? 1000 : 1;
    const numericToken = token.replace(/[^\d.,+-]/g, "");
    const hasDot = numericToken.includes(".");
    const hasComma = numericToken.includes(",");
    let normalized = numericToken;
    if (hasDot && hasComma) {
      normalized = numericToken.replace(/,/g, "");
    } else if (hasComma) {
      const parts = numericToken.split(",");
      normalized = parts.length > 1 && parts.at(-1).length === 3
        ? parts.join("")
        : numericToken.replace(",", ".");
    }
    const number = Number(normalized);
    return Number.isFinite(number) ? number * multiplier : null;
  }

  function normalizeText(value) {
    return String(value || "")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function foldText(value) {
    return normalizeText(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase();
  }

  function findFirstIndex(text, needles) {
    return needles.reduce((best, needle) => {
      const index = text.indexOf(needle);
      if (index < 0) {
        return best;
      }
      return best < 0 ? index : Math.min(best, index);
    }, -1);
  }

  function normalizeTimeframe(value) {
    const raw = String(value || "").trim();
    if (!raw) {
      return DEFAULT_TIMEFRAME;
    }
    if (/^\d+$/.test(raw)) {
      return `${raw}m`;
    }
    if (/^(1D|D|5D|1M|3M|6M|1Y|5Y|ALL)$/i.test(raw)) {
      return raw.toUpperCase() === "D" ? DEFAULT_TIMEFRAME : raw.toUpperCase();
    }
    if (/^\d+m$/i.test(raw)) {
      return raw.toLowerCase();
    }
    return DEFAULT_TIMEFRAME;
  }

  function escapeRegExp(value) {
    return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
})();
