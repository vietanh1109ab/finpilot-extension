const fs = require("fs");
const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";
const LIVE_SYMBOL = String(process.env.FINPILOT_LIVE_SYMBOL || "FPT").trim().toUpperCase();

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
    send(method, params = {}) {
      const callId = ++id;
      ws.send(JSON.stringify({ id: callId, method, params }));
      return new Promise((resolve) => pending.set(callId, resolve));
    },
    close() {
      ws.close();
    },
    contexts
  };
}

async function evaluate(client, expression) {
  const response = await client.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (response.result?.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.text || "Runtime.evaluate failed");
  }
  return response.result?.result?.value;
}

async function findWidgetAcrossFrames(client) {
  const expression = `(() => {
    const root = document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"]');
    const widget = root?.querySelector('.fp-widget:not(.fp-hidden)');
    if (!widget) return null;
    const details = widget.querySelector('.fp-widget-details');
    const title = widget.querySelector('.fp-widget-title')?.textContent?.trim() || '';
    const time = widget.querySelector('.fp-widget-time')?.textContent?.trim() || '';
    const reason = widget.querySelector('.fp-widget-reason')?.textContent?.trim() || '';
    const shiftElement = widget.querySelector('.fp-battle-shift');
    const shiftActionable = widget.dataset.battleShiftActionable === 'true'
      || shiftElement?.dataset?.actionable === 'true';
    const shiftLabel = widget.dataset.battleShiftLabel
      || shiftElement?.dataset?.label
      || '';
    const shiftInterpretation = widget.dataset.battleShiftInterpretation
      || shiftElement?.dataset?.interpretation
      || '';
    const summaryText = (title + ' ' + reason).replace(/\s+/g, ' ').trim();
    const shiftReflected = [shiftLabel, shiftInterpretation]
      .filter(Boolean)
      .some((value) => summaryText.includes(String(value).replace(/\s+/g, ' ').trim()));
    return {
      title,
      time,
      reason,
      battleShiftActionable: shiftActionable,
      battleShiftLabel: shiftLabel,
      battleShiftInterpretation: shiftInterpretation,
      battleShiftReflected: shiftReflected,
      hasBattleMeta: Boolean(widget.querySelector('.fp-battle-meta')),
      hasBattleSection: Boolean(widget.querySelector('.fp-widget-battle-label')),
      hasEvidenceSection: Boolean(widget.querySelector('.fp-widget-evidence-label')),
      hasConfirmation: Boolean(widget.querySelector('.fp-battle-confirm')),
      hasInvalidation: Boolean(widget.querySelector('.fp-battle-invalidate')),
      hasDetailsButton: Boolean(widget.querySelector('.fp-widget-details-toggle')),
      detailsHidden: details ? getComputedStyle(details).display === 'none' : false,
      width: Math.round(widget.getBoundingClientRect().width),
      overflowsViewport: widget.getBoundingClientRect().right > innerWidth || widget.getBoundingClientRect().bottom > innerHeight
    };
  })()`;
  const contextIds = [...new Set(client.contexts.map((context) => context.id))];
  for (const contextId of contextIds) {
    const response = await client.send("Runtime.evaluate", {
      expression,
      contextId,
      returnByValue: true
    });
    const value = response.result?.result?.value;
    if (value) return value;
  }
  return evaluate(client, expression);
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const page = targets.find((target) => target.type === "page" && target.url.includes("iboard.ssi.com.vn"));
  if (!page) throw new Error("Không tìm thấy tab iBoard trên CDP 9223");

  const client = await connect(page.webSocketDebuggerUrl);
  await client.send("Runtime.enable");
  await client.send("Page.enable");

  const chartPreparation = await evaluate(client, `(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const deadline = Date.now() + 15000;
    let root = null;
    while (!root && Date.now() < deadline) {
      root = document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"]');
      if (!root) await sleep(200);
    }
    if (!root) return { ok: false, reason: 'FinPilot 0.13.2 chưa sẵn sàng' };
    root.querySelector('.fp-chat-panel:not(.fp-hidden) .fp-chat-close')?.click();
    root.querySelector('.fp-widget:not(.fp-hidden) .fp-widget-close')?.click();
    await sleep(120);
    const cell = Array.from(document.querySelectorAll('.ag-cell[col-id="stockSymbol"]')).find((node) => (
      String(node.textContent || '').trim() === ${JSON.stringify(LIVE_SYMBOL)}
    )) || Array.from(document.querySelectorAll('*')).find((node) => {
      const rect = node.getBoundingClientRect();
      return node.children.length === 0
        && String(node.textContent || '').trim() === ${JSON.stringify(LIVE_SYMBOL)}
        && rect.width > 15 && rect.height > 10 && rect.top > 250 && rect.left < 180;
    });
    if (!cell) return { ok: false, reason: 'Không tìm thấy ô ${LIVE_SYMBOL} trên bảng điện' };
    cell.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    return { ok: true };
  })()`);
  if (!chartPreparation?.ok) {
    throw new Error(chartPreparation?.reason || `Không chuẩn bị được chart ${LIVE_SYMBOL}`);
  }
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
  })()`);
  await sleep(4200);

  const opened = await evaluate(client, `(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const chartCandidates = Array.from(document.querySelectorAll('iframe, canvas, [class*="chart"]'))
        .map((node) => ({ node, rect: node.getBoundingClientRect() }))
        .filter(({ node, rect }) => !node.closest('#finpilot-extension-root') && rect.width > 450 && rect.height > 240)
        .sort((left, right) => (right.rect.width * right.rect.height) - (left.rect.width * left.rect.height));
      const chart = chartCandidates[0];
      if (chart) {
        return {
          ok: true,
          chart: {
            left: chart.rect.left,
            top: chart.rect.top,
            width: chart.rect.width,
            height: chart.rect.height
          }
        };
      }
      await sleep(200);
    }
    return { ok: false, reason: 'Không xác định được vùng chart lớn' };
  })()`);
  if (!opened?.ok) throw new Error(opened?.reason || `Không mở được chart ${LIVE_SYMBOL}`);
  console.log("Chart candidate", opened.chart);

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
  let result = null;
  for (const [xRatio, yRatio] of points) {
    const x = Math.round(opened.chart.left + opened.chart.width * xRatio);
    const y = Math.round(opened.chart.top + opened.chart.height * yRatio);
    await client.send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "Alt",
      code: "AltLeft",
      windowsVirtualKeyCode: 18,
      nativeVirtualKeyCode: 18,
      modifiers: 1
    });
    await sleep(180);
    await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1, modifiers: 1 });
    await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1, modifiers: 1 });
    await client.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Alt",
      code: "AltLeft",
      windowsVirtualKeyCode: 18,
      nativeVirtualKeyCode: 18
    });
    await sleep(2200);
    result = await findWidgetAcrossFrames(client);
    if (result?.hasConfirmation && result?.hasInvalidation) break;
  }

  if (!result) {
    const screenshot = await client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync("C:\\Temp\\finpilot-battle-widget-fail.png", Buffer.from(screenshot.result.data, "base64"));
  } else {
    const screenshot = await client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync("C:\\Temp\\finpilot-battle-widget-0.13.2.png", Buffer.from(screenshot.result.data, "base64"));
  }
  client.close();
  if (!result) throw new Error("Alt-click chưa bắt trúng nến sau các vị trí thử; đã lưu C:\\Temp\\finpilot-battle-widget-fail.png");
  if (!result.hasBattleMeta || !result.hasBattleSection || !result.hasEvidenceSection
    || !result.hasConfirmation || !result.hasInvalidation || !result.hasDetailsButton) {
    throw new Error(`Widget thiếu thành phần Candle Battle: ${JSON.stringify(result)}`);
  }
  if (!result.detailsHidden) throw new Error("Dữ liệu nâng cao chưa được thu gọn mặc định");
  if (result.overflowsViewport) throw new Error("Widget tràn viewport");
  if (result.battleShiftActionable && (!result.battleShiftLabel || !result.battleShiftReflected)) {
    throw new Error(`Battle Shift actionable chưa được thể hiện trong title/reason: ${JSON.stringify(result)}`);
  }
  console.log(JSON.stringify({ ok: true, ...result }, null, 2));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
