"use strict";

/**
 * Milestone 1 — end-to-end analysis loop on a disposable Brave profile.
 *
 * F0 side: load a chart, mark an evidence region, save a tracked plan.
 * Pro side: find analogs, drill one with the future hidden, commit a plan, resolve it,
 * write the drill into the practice journal, reopen the result, reload and confirm the
 * journal survived. Also checks the journal record keeps the decision context and that
 * the drill never exposes bars beyond the decision point.
 */

const assert = require("assert");
const fs = require("fs");

const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";
const EVIDENCE_PATH = process.env.FINPILOT_ANALYSIS_LOOP_EVIDENCE || "C:\\Temp\\finpilot-analysis-loop-live.json";

async function connect(wsUrl) {
  const socket = new WebSocket(wsUrl);
  let seq = 0;
  const pending = new Map();
  const consoleErrors = [];
  const exceptions = [];
  socket.onmessage = (event) => {
    const data = JSON.parse(event.data);
    if (data.id && pending.has(data.id)) {
      const task = pending.get(data.id);
      pending.delete(data.id);
      data.error ? task.reject(new Error(data.error.message)) : task.resolve(data.result);
      return;
    }
    if (data.method === "Runtime.consoleAPICalled" && data.params.type === "error") {
      consoleErrors.push((data.params.args || []).map((arg) => arg.value || arg.description || "").join(" ").slice(0, 300));
    }
    if (data.method === "Runtime.exceptionThrown") {
      exceptions.push(String(data.params.exceptionDetails?.exception?.description || data.params.exceptionDetails?.text || "").slice(0, 300));
    }
  };
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  return {
    consoleErrors,
    exceptions,
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    close() { socket.close(); }
  };
}

async function evaluate(client, expression) {
  const response = await client.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  return response.result?.value;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(client, expression, timeout = 40000, label = "condition") {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await evaluate(client, expression)) return true;
    await pause(200);
  }
  throw new Error(`Timeout waiting for ${label}`);
}

async function click(client, selector) {
  let lastCoveredBy = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const point = await evaluate(client, `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el || el.disabled) throw new Error("Control unavailable: " + ${JSON.stringify(selector)});
      el.scrollIntoView({ block: "center" });
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, covered: Boolean(hit && (el === hit || el.contains(hit))), coveredBy: hit ? (hit.className || hit.tagName) : null };
    })()`);
    if (point.covered) {
      await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 });
      await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1 });
      await pause(180);
      return;
    }
    lastCoveredBy = point.coveredBy;
    // Something (header/overlay) is on top: nudge the scroll and retry once or twice.
    await evaluate(client, `(() => { window.scrollBy(0, window.scrollY > 0 ? -140 : 140); return true; })()`);
    await pause(200);
  }
  throw new Error(`Control covered: ${selector} (covered by ${lastCoveredBy})`);
}

async function main() {
  if (process.env.FINPILOT_E2E_TEMP_PROFILE !== "1") {
    throw new Error("Analysis loop live test only runs on a disposable profile");
  }
  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const extension = targets.find((entry) => entry.url.startsWith("chrome-extension://"));
  if (!extension) throw new Error("FinPilot extension target not found");
  const origin = extension.url.match(/^chrome-extension:\/\/[a-p]{32}/)?.[0];
  if (!origin) throw new Error("Invalid extension origin");

  const page = await (await fetch(`${CDP_URL}/json/new?${encodeURIComponent(`${origin}/workspace.html?symbol=FPT`)}`, { method: "PUT" })).json();
  const client = await connect(page.webSocketDebuggerUrl);
  const result = { ok: false, steps: {} };
  try {
    await client.send("Runtime.enable");
    await client.send("Page.enable");
    await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await waitFor(client, 'document.querySelector("#chart-title")?.textContent.includes("FPT ·")', 45000, "FPT chart");

    // --- F0: analyse a region and save a tracked plan ---
    const bars = await evaluate(client, 'Number(document.getElementById("range-end").value)');
    assert(bars >= 60, "not enough bars to analyse");
    await evaluate(client, `document.getElementById("range-start").value=${bars - 44}; document.getElementById("range-end").value=${bars - 25};`);
    await click(client, "#analyze");
    const observation = await evaluate(client, 'document.getElementById("observation").textContent');
    assert(/nến trong vùng/.test(observation), observation);
    const levels = await evaluate(client, `({ confirmation: document.getElementById("confirmation").value, invalidation: document.getElementById("invalidation").value, target: document.getElementById("target").value })`);
    assert(levels.confirmation && levels.invalidation && levels.target, "plan levels were not prefilled");
    await click(client, "#save-plan");
    await waitFor(client, 'document.getElementById("status").textContent.includes("kế hoạch") && document.getElementById("status").dataset.error !== "true"', 20000, "plan saved");
    const plans = await evaluate(client, `(async () => { const d = await chrome.storage.local.get(["finpilotSetupPlans"]); return d.finpilotSetupPlans || []; })()`);
    assert(plans.length >= 1, "tracked plan was not stored");
    const plan = plans.find((entry) => Number(entry.conditions?.confirmation?.price) === Number(levels.confirmation)) || plans[0];
    assert.strictEqual(plan.journal?.intended_action, "long");
    assert.strictEqual(Number(plan.conditions?.confirmation?.price), Number(levels.confirmation), "plan confirmation level drifted from the UI");
    assert.strictEqual(Number(plan.journal?.stop_price), Number(levels.invalidation), "plan stop must equal the invalidation level in the UI");
    assert.strictEqual(Number(plan.journal?.target_price), Number(levels.target), "plan target must equal the target level in the UI");
    result.steps.f0 = {
      symbol: plan.symbol,
      timeframe: plan.timeframe,
      status: plan.status,
      confirmation: plan.conditions.confirmation.price,
      invalidation: plan.journal.stop_price,
      target: plan.journal.target_price,
      observation: observation.slice(0, 160)
    };

    // --- Pro: analog -> drill -> commit -> resolve -> journal ---
    const initialPracticeCount = await evaluate(client, `(async () => {
      const d = await chrome.storage.local.get(["finpilotWorkbenchV1"]);
      return Array.isArray(d.finpilotWorkbenchV1?.practiceRecords) ? d.finpilotWorkbenchV1.practiceRecords.length : 0;
    })()`);
    result.steps.initialPracticeCount = initialPracticeCount;
    await click(client, '[data-tab="analogs"]');
    await click(client, "#find-analogs");
    await waitFor(client, 'document.querySelectorAll("[data-practice]").length > 0', 40000, "analog results");
    await click(client, '[data-practice="0"]');
    await waitFor(client, '!document.getElementById("replay-commit").disabled', 20000, "replay decision form");
    await click(client, "#replay-commit");
    for (let step = 0; step < 12; step += 1) {
      const resolved = await evaluate(client, 'document.getElementById("replay-status").textContent.includes("Đã kết thúc")');
      if (resolved) break;
      const disabled = await evaluate(client, 'document.getElementById("replay-next").disabled');
      if (disabled) throw new Error("replay stalled before resolving");
      await click(client, "#replay-next");
      await pause(150);
    }
    await waitFor(client, 'document.getElementById("replay-status").textContent.includes("Đã kết thúc")', 20000, "replay resolved");

    const storedRecord = await evaluate(client, `(async () => {
      const d = await chrome.storage.local.get(["finpilotWorkbenchV1"]);
      const records = d.finpilotWorkbenchV1?.practiceRecords || [];
      return records[0] || null;
    })()`);
    assert(storedRecord, "practice result was not persisted");
    assert.strictEqual(storedRecord.schema_version, 2, "practice record schema missing");
    assert.strictEqual(storedRecord.symbol, "FPT");
    assert.ok(Array.isArray(storedRecord.bars) && storedRecord.bars.length > 10, "practice record has no bar context");
    assert.ok(storedRecord.visible_count > 0 && storedRecord.visible_count < storedRecord.bars.length, "decision point or hidden future is missing");
    assert.ok(storedRecord.decision && storedRecord.score, "practice record lacks decision/score");
    assert.ok(storedRecord.provenance?.source || storedRecord.source, "practice record lacks provenance");
    result.steps.pro = {
      recordId: storedRecord.id,
      kind: storedRecord.kind,
      bars: storedRecord.bars.length,
      visibleCount: storedRecord.visible_count,
      outcome: storedRecord.score.outcome,
      total: storedRecord.score.total,
      provenance: storedRecord.provenance?.source || storedRecord.source
    };

    // Journal UI shows the drill, marked as simulation, and reopens the result.
    await click(client, '[data-tab="coach"]');
    await waitFor(client, '!document.getElementById("coach-panel").hidden', 10000, "coach tab visible");
    await waitFor(client, `document.querySelectorAll("#practice-log .practice-record").length === ${initialPracticeCount + 1}`, 15000, "practice journal entry");
    const badge = await evaluate(client, 'document.querySelector("#practice-log .practice-badge")?.textContent || ""');
    assert.strictEqual(badge, "Mô phỏng", "journal entry is not marked as simulation");
    await click(client, '[data-practice-open="0"]');
    await waitFor(client, 'document.getElementById("practice-detail").textContent.includes("MFE")', 15000, "practice detail");
    const detailText = await evaluate(client, 'document.getElementById("practice-detail").textContent');
    assert(/nến tương lai bị giấu/.test(detailText), detailText);
    result.steps.journal = { badge, detail: detailText.slice(0, 220) };

    // Repeating a drill must hide the future again: no outcome before a new decision.
    await click(client, '#practice-detail [data-practice-repeat="0"]');
    await waitFor(client, 'document.getElementById("replay-status").textContent.includes("Tương lai đang được giấu")', 15000, "replay future hidden");
    const replayStatus = await evaluate(client, 'document.getElementById("replay-status").textContent');
    assert.ok(!replayStatus.includes("Đã kết thúc"), `replay leaked the outcome before a decision: ${replayStatus}`);
    const commitEnabled = await evaluate(client, '!document.getElementById("replay-commit").disabled');
    assert.strictEqual(commitEnabled, true, "repeated drill must wait for a fresh decision");
    await click(client, "#replay-close");
    result.steps.noFuture = { status: replayStatus.slice(0, 120), outcomeHidden: true };

    // --- Reload: the journal must survive and stay reopenable ---
    await client.send("Page.reload", { ignoreCache: false });
    // Wait for the app boot (chart loads from the URL param) before clicking tabs.
    await waitFor(client, 'document.querySelector("#chart-title")?.textContent.includes("FPT ·")', 60000, "workspace boot after reload");
    await click(client, '[data-tab="coach"]');
    await waitFor(client, '!document.getElementById("coach-panel").hidden', 10000, "coach tab after reload");
    await waitFor(client, `document.querySelectorAll("#practice-log .practice-record").length === ${initialPracticeCount + 1}`, 20000, "practice journal after reload");
    await click(client, '[data-practice-open="0"]');
    await waitFor(client, 'document.getElementById("practice-detail").textContent.includes("MFE")', 15000, "practice detail after reload");
    result.steps.reload = { persisted: true, reopened: true };

    // --- Journal limits (40), legacy schema, export, delete, responsive ---
    const seededCount = await evaluate(client, `(async () => {
      const KEY = "finpilotWorkbenchV1";
      const current = (await chrome.storage.local.get([KEY]))[KEY] || {};
      const seeded = [];
      for (let index = 0; index < 45; index += 1) {
        seeded.push({
          schema_version: 2, id: "seed-" + index, kind: "analog_practice", title: "Seed " + index,
          symbol: "FPT", timeframe: "1D", completedAt: new Date(Date.now() - index * 60000).toISOString(),
          bars: [], visible_count: 0, decision: {}, score: { outcome: "skipped", total: 35 }
        });
      }
      // Legacy record written before schema 2 (no bar context).
      seeded.unshift({ symbol: "VNM", score: { outcome: "skipped", total: 35 }, decision: { direction: "skip" }, completedAt: new Date().toISOString() });
      await chrome.storage.local.set({ [KEY]: { ...current, version: 1, practiceRecords: seeded } });
      return seeded.length;
    })()`);
    assert.strictEqual(seededCount, 46);
    await client.send("Page.reload", { ignoreCache: false });
    await waitFor(client, 'document.querySelector("#chart-title")?.textContent.includes("FPT ·")', 60000, "workspace boot for limit check");
    await click(client, '[data-tab="coach"]');
    await waitFor(client, '!document.getElementById("coach-panel").hidden', 10000, "coach tab for limit check");
    await waitFor(client, 'document.querySelectorAll("#practice-log .practice-record").length === 40', 20000, "journal capped at 40 entries");
    const legacy = await evaluate(client, `(() => {
      const rows = Array.from(document.querySelectorAll("#practice-log .practice-record"));
      const row = rows.find((item) => item.textContent.includes("VNM"));
      if (!row) return { found: false };
      const button = row.querySelector("[data-practice-open]");
      return {
        found: true,
        legacyNote: row.textContent.includes("không lưu bối cảnh nến"),
        reopenDisabled: Boolean(button?.disabled)
      };
    })()`);
    assert.strictEqual(legacy.found, true, "legacy practice record must stay visible");
    assert.strictEqual(legacy.legacyNote, true, "legacy record must explain the missing context");
    assert.strictEqual(legacy.reopenDisabled, true, "legacy record must not offer a reopen action");

    await click(client, "#export-practice-log");
    await waitFor(client, 'document.getElementById("status").textContent.includes("Đã xuất 40")', 10000, "practice export");
    await click(client, '[data-practice-delete="0"]');
    await waitFor(client, 'document.querySelectorAll("#practice-log .practice-record").length === 39', 10000, "practice delete");
    await client.send("Page.reload", { ignoreCache: false });
    await waitFor(client, 'document.querySelector("#chart-title")?.textContent.includes("FPT ·")', 60000, "workspace boot after delete");
    await click(client, '[data-tab="coach"]');
    await waitFor(client, 'document.querySelectorAll("#practice-log .practice-record").length === 39', 20000, "deleted practice stays deleted after reload");

    await client.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await pause(300);
    const overflow = await evaluate(client, 'document.documentElement.scrollWidth > innerWidth + 1');
    assert.strictEqual(overflow, false, "coach journal overflows at narrow width");
    result.steps.limits = {
      seeded: seededCount,
      rendered: 40,
      legacyVisible: legacy.found,
      exportNotice: true,
      deletedPersisted: true,
      narrowOverflow: overflow
    };
    await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

    // --- Console health ---
    const severe = client.exceptions.filter((text) => /finpilot|workspace/i.test(text));
    result.console = { exceptions: client.exceptions.slice(0, 5), errors: client.consoleErrors.slice(0, 5) };
    assert.deepStrictEqual(severe, [], `Uncaught exception in the analysis loop: ${severe.join(" | ")}`);

    result.ok = true;
    try { fs.writeFileSync(EVIDENCE_PATH, JSON.stringify(result, null, 2), "utf8"); } catch (_error) { /* best effort */ }
    console.log(JSON.stringify(result, null, 2));
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
