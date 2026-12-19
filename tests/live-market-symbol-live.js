const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9223";
const ROOT_SELECTOR = '#finpilot-extension-root[data-build-version="0.13.2"]';

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message || "CDP command failed"));
      else resolve(message);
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
      return new Promise((resolve, reject) => pending.set(callId, { resolve, reject }));
    },
    close() {
      ws.close();
    }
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

async function dispatchTrustedClick(client, point) {
  await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 });
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1 });
}

async function main() {
  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const page = targets.find((target) => target.type === "page" && target.url.includes("iboard.ssi.com.vn"));
  if (!page) throw new Error("Không tìm thấy tab iBoard trên CDP 9223");

  const client = await connect(page.webSocketDebuggerUrl);
  try {
    await client.send("Runtime.enable");
    const prepared = await evaluate(client, `(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      let root = null;
      for (let index = 0; index < 30; index += 1) {
        root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
        if (root) break;
        await sleep(200);
      }
      if (!root) return { ready: false, reason: 'FinPilot 0.13.2 chưa sẵn sàng' };

      root.querySelector('.fp-chat-panel:not(.fp-hidden) .fp-chat-close')?.click();
      let fptCell = null;
      for (let index = 0; index < 50; index += 1) {
        fptCell = Array.from(document.querySelectorAll('*')).find((node) => {
          const rect = node.getBoundingClientRect();
          return node.children.length === 0
            && String(node.textContent || '').trim() === 'FPT'
            && rect.width > 15
            && rect.height > 10
            && rect.top > 250
            && rect.left < 180;
        }) || null;
        if (fptCell) break;
        await sleep(200);
      }
      if (!fptCell) return { ready: false, reason: 'Không tìm thấy ô FPT trên bảng điện' };
      fptCell.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      await sleep(1400);

      root.querySelector('.fp-launcher')?.click();
      await sleep(120);
      const input = root.querySelector('.fp-chat-input');
      const sendButton = root.querySelector('.fp-chat-send');
      if (!input || !sendButton) return { ready: false, reason: 'Không mở được ô chat FinPilot' };
      input.value = 'điều tra cho tôi mã ACB ngày hôm nay';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const rect = sendButton.getBoundingClientRect();
      return { ready: true, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    if (!prepared?.ready) {
      throw new Error(JSON.stringify(prepared));
    }

    await dispatchTrustedClick(client, prepared);
    const result = await evaluate(client, `(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      let answer = '';
      for (let index = 0; index < 40; index += 1) {
        const messages = Array.from(root.querySelectorAll('.fp-chat-message.fp-chat-assistant'));
        answer = messages.at(-1)?.textContent?.replace(/\\s+/g, ' ').trim() || '';
        if (answer && !answer.includes('Đang chờ') && !answer.includes('đang đọc')) break;
        await sleep(100);
      }
      const usesRequestedSymbol = /\\bACB\\b/.test(answer);
      const leaksModalSymbol = /\\bFPT\\b/.test(answer);
      return {
        ok: Boolean(answer) && usesRequestedSymbol && !leaksModalSymbol,
        answer,
        sourceKind: answer.includes('chưa đọc được dữ liệu live đúng mã ACB') ? 'unavailable' : 'watchlist',
        usesRequestedSymbol,
        leaksModalSymbol
      };
    })()`);
    if (!result?.ok) {
      throw new Error(JSON.stringify(result));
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
