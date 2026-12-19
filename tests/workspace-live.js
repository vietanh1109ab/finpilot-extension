"use strict";
const assert = require("assert");
const fs = require("fs");
const base = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";

async function connect(url) {
  const socket = new WebSocket(url), pending = new Map(); let seq = 0;
  socket.onmessage = (event) => { const data = JSON.parse(event.data); const task = pending.get(data.id); if (!task) return; pending.delete(data.id); data.error ? task.reject(new Error(data.error.message)) : task.resolve(data.result); };
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  return { send(method, params = {}) { return new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); }); }, close() { socket.close(); } };
}
async function evaluate(client, expression) {
  const response = await client.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  return response.result?.value;
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(client, expression, timeout = 30000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { if (await evaluate(client, expression)) return; await pause(150); }
  throw new Error(`Timeout: ${expression}; status: ${await evaluate(client, 'document.getElementById("status")?.textContent')}`);
}
async function click(client, selector) {
  const point = await evaluate(client, `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el || el.disabled) throw new Error('Control unavailable: '+${JSON.stringify(selector)}); el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect(); const x=r.left+r.width/2,y=r.top+r.height/2; if(!el.contains(document.elementFromPoint(x,y))) throw new Error('Blocked control'); return {x,y}; })()`);
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
  await pause(150);
}
async function main() {
  if (process.env.FINPILOT_E2E_TEMP_PROFILE !== "1") throw new Error("Workspace test writes only into a runner-owned temporary profile.");
  const targets = await (await fetch(`${base}/json`)).json();
  const extension = targets.find((entry) => entry.url.startsWith("chrome-extension://"));
  if (!extension) throw new Error("FinPilot extension target not found");
  const origin = extension.url.match(/^chrome-extension:\/\/[a-p]{32}/)?.[0];
  if (!origin) throw new Error("Invalid extension origin");
  const page = await (await fetch(`${base}/json/new?${encodeURIComponent(`${origin}/workspace.html?symbol=FPT`)}`, { method: "PUT" })).json();
  const client = await connect(page.webSocketDebuggerUrl);
  try {
    await client.send("Runtime.enable"); await client.send("Page.enable");
    await client.send("Page.bringToFront");
    await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(client, 'document.querySelector("#chart-title")?.textContent.includes("FPT ·")', 35000);
    const initial = await evaluate(client, `({title:document.title,canvas:document.querySelectorAll('#chart canvas').length,caption:document.getElementById('chart-caption').textContent,barCount:Number(document.getElementById('range-end').value)})`);
    assert(initial.canvas > 0 && initial.barCount >= 30, JSON.stringify(initial));
    await evaluate(client, `document.getElementById('range-start').value=${initial.barCount - 44}; document.getElementById('range-end').value=${initial.barCount - 25};`);
    await click(client, "#analyze"); await click(client, "#save-snapshot");
    await waitFor(client, 'document.querySelectorAll("[data-snapshot]").length===1');
    await click(client, '[data-snapshot="0"]');
    await click(client, "#save-plan");
    await waitFor(client, 'document.getElementById("status").textContent.includes("kế hoạch") && document.getElementById("status").dataset.error!=="true"');
    const plans = await evaluate(client, '(async()=>{ const d=await chrome.storage.local.get(["finpilotSetupPlans"]);return d.finpilotSetupPlans?.length||0;})()');
    assert(plans >= 1, "workspace did not create a real stored plan");
    await click(client, '[data-tab="analogs"]'); await click(client, "#find-analogs");
    await waitFor(client, 'document.querySelector("#analog-results").children.length>0');
    const analogs = await evaluate(client, 'document.querySelectorAll("[data-practice]").length');
    assert(analogs > 0, "real history did not produce any eligible analogs");
    await click(client, '[data-tab="chart"]');
    await click(client, '#analyze');
    assert.strictEqual(await evaluate(client, 'document.querySelectorAll("[data-practice]").length'), 0, "changing the analyzed region must invalidate previous analog results");
    await click(client, '[data-tab="analogs"]');
    await click(client, '#find-analogs');
    await click(client, '[data-practice="0"]');
    await click(client, "#replay-skip");
    const replay = await evaluate(client, 'document.getElementById("replay-status").textContent');
    assert(replay.includes("đứng ngoài"), replay);
    await click(client, '[data-tab="coach"]');
    await waitFor(client, 'document.getElementById("coach-plan").options.length > 1');
    await evaluate(client, 'document.getElementById("coach-plan").selectedIndex=1');
    await click(client, '#compare-exits');
    await waitFor(client, 'document.querySelectorAll("#exit-results tbody tr").length===4', 35000);
    await click(client, '[data-tab="screener"]');
    await evaluate(client, 'document.getElementById("universe-config").open=true; document.getElementById("universe").value="FPT,ACB";');
    await click(client, "#load-universe");
    await waitFor(client, '!document.getElementById("load-universe").disabled', 55000);
    await evaluate(client, 'document.getElementById("screen-query").value="toàn bộ"');
    await click(client, '#screen-form button');
    const rows = await evaluate(client, 'document.querySelectorAll("#screen-results tbody tr").length');
    assert.strictEqual(rows, 2, await evaluate(client, 'document.getElementById("status").textContent'));
    const metadataPath = `C:\\Temp\\finpilot-sector-fixture-${process.pid}.csv`;
    fs.writeFileSync(metadataPath, "symbol,sector\nFPT,Nhom kiem thu A\nACB,Nhom kiem thu B\n");
    try {
      const doc = await client.send("DOM.getDocument");
      const node = await client.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#sector-file" });
      await client.send("DOM.setFileInputFiles", { nodeId: node.nodeId, files: [metadataPath] });
      await waitFor(client, 'document.getElementById("sector-status").textContent.includes("Đã đọc 2 mã")');
    } finally { fs.unlinkSync(metadataPath); }
    await click(client, '[data-tab="market"]');
    const coverage = await evaluate(client, 'document.getElementById("market-coverage").textContent');
    assert(coverage.includes("2/2"), coverage);
    assert(coverage.includes("đã phân ngành 2"), coverage);
    await click(client, '[data-tab="chart"]');
    const image = await client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync("C:\\Temp\\finpilot-workspace-live.png", Buffer.from(image.data, "base64"));
    await client.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    const overflow = await evaluate(client, 'document.documentElement.scrollWidth > innerWidth + 1');
    assert.strictEqual(overflow, false, "workspace overflows at narrow width");
    console.log(JSON.stringify({ ok: true, source: "SSI live history", initial, plans, analogs, replay, screenerRows: rows, coverage, narrowOverflow: overflow, screenshot: "C:\\Temp\\finpilot-workspace-live.png" }, null, 2));
  } finally { client.close(); }
}
main().catch((error) => { console.error(error.message); process.exit(1); });
