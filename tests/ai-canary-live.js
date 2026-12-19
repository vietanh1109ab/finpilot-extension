"use strict";

const fs = require("fs");
const path = require("path");

const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";
const API_KEY = String(process.env.FINPILOT_TEST_API_KEY || "").trim();
const SKIP_AI = process.env.FINPILOT_SKIP_AI === "1";
const TEMP_PROFILE_ONLY = process.env.FINPILOT_E2E_TEMP_PROFILE === "1";
const VERDICT_PATH = process.env.FINPILOT_AI_VERDICT_PATH || "";
const VERDICT_SCHEMA = "finpilot-ai-live-verdict-v1";
const ROOT_SELECTOR = '#finpilot-extension-root[data-build-version="0.13.2"]';

function redact(value) {
  return String(value || "")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[REDACTED_API_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._~+\-/=]+/gi, "Bearer [REDACTED]")
    .slice(0, 300);
}

function buildVerdict(status, reason, evidence) {
  return {
    schema_version: VERDICT_SCHEMA,
    status,
    reason,
    observed_at_utc: new Date().toISOString(),
    evidence
  };
}

function writeVerdict(verdict) {
  if (!VERDICT_PATH) return;
  const resolvedPath = path.resolve(VERDICT_PATH);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  const temporaryPath = `${resolvedPath}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(verdict, null, 2)}\n`, "utf8");
  fs.rmSync(resolvedPath, { force: true });
  fs.renameSync(temporaryPath, resolvedPath);
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const contexts = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message || "CDP command failed"));
      else resolve(message);
      return;
    }
    if (message.method === "Runtime.executionContextCreated") {
      contexts.set(message.params.context.id, message.params.context);
    } else if (message.method === "Runtime.executionContextDestroyed") {
      contexts.delete(message.params.executionContextId);
    } else if (message.method === "Runtime.executionContextsCleared") {
      contexts.clear();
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function findExtensionContext(client, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const contextId of client.contexts.keys()) {
      try {
        const ready = await evaluate(client, `Boolean(globalThis.chrome?.runtime?.id && document.querySelector(${JSON.stringify(ROOT_SELECTOR)}))`, contextId);
        if (ready) return contextId;
      } catch (error) {
        // Contexts can disappear during page initialization.
      }
    }
    await sleep(200);
  }
  throw new Error("FinPilot extension context was not ready for AI canary");
}

async function runCanary() {
  if (SKIP_AI) {
    return buildVerdict("skipped_no_secret", "not_requested", {
      requested: false,
      connected: false,
      chat_ok: false
    });
  }
  if (!TEMP_PROFILE_ONLY) {
    throw new Error("FINPILOT_E2E_TEMP_PROFILE=1 is required for AI canary");
  }
  if (API_KEY.length < 20) {
    throw new Error("FINPILOT_TEST_API_KEY is required when AI canary is requested");
  }

  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const page = targets.find((target) => target.type === "page" && target.url.includes("iboard.ssi.com.vn"));
  if (!page) throw new Error(`No iBoard tab found on CDP ${CDP_URL}`);

  const client = await connect(page.webSocketDebuggerUrl);
  let contextId = null;
  let keyBackup = null;
  try {
    await client.send("Runtime.enable");
    contextId = await findExtensionContext(client);
    keyBackup = await evaluate(client, `(async () => {
      const stored = await chrome.storage.local.get(["finpilot_ai_api_key", "finpilotPrivacyConsentV1"]);
      return {
        present: Object.prototype.hasOwnProperty.call(stored, "finpilot_ai_api_key"),
        value: stored.finpilot_ai_api_key || "",
        consentPresent: Object.prototype.hasOwnProperty.call(stored, "finpilotPrivacyConsentV1"),
        consent: stored.finpilotPrivacyConsentV1 || null
      };
    })()`, contextId);
    const result = await evaluate(client, `(async () => {
      const apiKey = ${JSON.stringify(API_KEY)};
      await chrome.storage.local.set({ finpilot_ai_api_key: apiKey });
      // A disposable profile starts without privacy consent; grant the AI scope here
      // only for this canary and restore the previous value in the caller's finally block.
      const current = await chrome.storage.local.get(["finpilotPrivacyConsentV1"]);
      const previous = current.finpilotPrivacyConsentV1 || {};
      await chrome.storage.local.set({
        finpilotPrivacyConsentV1: {
          schema_version: "finpilot-privacy-consent-v1",
          ai: true,
          news: previous.news === true,
          email: previous.email === true,
          updated_at: new Date().toISOString()
        }
      });
      const send = (message) => new Promise((resolve) => {
        chrome.runtime.sendMessage(message, (response) => resolve({
          response,
          runtimeError: chrome.runtime.lastError?.message || ""
        }));
      });
      const connection = await send({ type: "FINPILOT_AI_TEST" });
      const chat = await send({
        type: "FINPILOT_CHAT",
        mode: "general",
        payload: {
          question: "Tra loi mot cau ngan bang tieng Viet de xac nhan ket noi AI.",
          conversation_context: { answer_style: "f0" }
        },
        cacheKey: "release-ai-canary-" + Date.now()
      });
      return {
        connected: Boolean(connection.response?.ok && connection.response?.result?.connected),
        connectionError: connection.runtimeError || connection.response?.error || "",
        chatOk: Boolean(chat.response?.ok && chat.response?.result?.answer),
        chatError: chat.runtimeError || chat.response?.error || ""
      };
    })()`, contextId);
    if (!result?.connected || !result?.chatOk) {
      throw new Error(`AI canary failed: ${redact(result?.connectionError || result?.chatError || "unknown error")}`);
    }
    return buildVerdict("passed", "connection_and_chat_succeeded", {
      requested: true,
      connected: true,
      chat_ok: true
    });
  } finally {
    if (contextId && keyBackup) {
      try {
        await evaluate(client, `(async () => {
          const backup = ${JSON.stringify(keyBackup)};
          if (backup.present) {
            await chrome.storage.local.set({ finpilot_ai_api_key: backup.value });
          } else {
            await chrome.storage.local.remove(["finpilot_ai_api_key"]);
          }
          if (backup.consentPresent) {
            await chrome.storage.local.set({ finpilotPrivacyConsentV1: backup.consent });
          } else {
            await chrome.storage.local.remove(["finpilotPrivacyConsentV1"]);
          }
          return true;
        })()`, contextId);
      } catch (error) {
        throw new Error(`Could not restore the AI key after canary: ${redact(error.message || error)}`);
      }
    }
    client.close();
  }
}

async function main() {
  const verdict = await runCanary();
  writeVerdict(verdict);
  console.log(`AI_VERDICT_JSON=${JSON.stringify(verdict)}`);
}

if (require.main === module) {
  main().catch((error) => {
    const verdict = buildVerdict("failed", "runtime_error", {
      requested: !SKIP_AI,
      connected: false,
      chat_ok: false,
      error: redact(error.message || error)
    });
    try {
      writeVerdict(verdict);
    } catch (writeError) {
      console.error(`Could not write AI verdict: ${writeError.message || writeError}`);
    }
    console.error(redact(error.message || error));
    process.exit(1);
  });
}

module.exports = { VERDICT_SCHEMA, buildVerdict, redact };
