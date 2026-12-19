const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9223";

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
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
    }
  };
}

async function main() {
  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const page = targets.find((target) => target.type === "page" && target.url.includes("iboard.ssi.com.vn"));
  if (!page) throw new Error("Không tìm thấy tab iBoard trên CDP 9223");

  const client = await connect(page.webSocketDebuggerUrl);
  await client.send("Page.enable");
  await client.send("Page.reload", { ignoreCache: true });
  await new Promise((resolve) => setTimeout(resolve, 700));
  const response = await client.send("Runtime.evaluate", {
    expression: `(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      let initiallyVisible = false;
      let tip = null;
      for (let index = 0; index < 30; index += 1) {
        tip = document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"] .fp-launcher-ready-tip');
        if (tip && !tip.classList.contains('fp-hidden') && getComputedStyle(tip).display !== 'none') {
          initiallyVisible = true;
          break;
        }
        await sleep(100);
      }
      const root = document.querySelector('#finpilot-extension-root[data-build-version="0.13.2"]');
      tip = root?.querySelector('.fp-launcher-ready-tip');
      if (!tip) return { ok: false, reason: 'Không tìm thấy readiness tip' };
      await sleep(5200);
      const hiddenAfterFiveSeconds = tip.classList.contains('fp-hidden') && getComputedStyle(tip).display === 'none';
      return { ok: true, initiallyVisible, hiddenAfterFiveSeconds };
    })()`,
    awaitPromise: true,
    returnByValue: true
  });
  client.close();
  const result = response.result?.result?.value;
  if (!result?.ok || !result.initiallyVisible || !result.hiddenAfterFiveSeconds) {
    throw new Error(JSON.stringify(result || response));
  }
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
