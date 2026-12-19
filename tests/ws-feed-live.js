"use strict";

const fs = require("fs");
const path = require("path");
const wsFeedEngine = require("../ws-feed-engine.js");

const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9225";
const ROOT_SELECTOR = '#finpilot-extension-root[data-build-version="0.13.2"]';
const OBSERVE_MS = Number(process.env.FINPILOT_WS_OBSERVE_MS || 45000);
const VERDICT_PATH = process.env.FINPILOT_WS_VERDICT_PATH || "";
const VERDICT_SCHEMA = "finpilot-ws-live-verdict-v1";

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const eventListeners = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message || "CDP command failed"));
      else resolve(message);
      return;
    }
    if (message.method && eventListeners.has(message.method)) {
      for (const listener of eventListeners.get(message.method)) {
        listener(message.params);
      }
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
    on(method, listener) {
      if (!eventListeners.has(method)) eventListeners.set(method, []);
      eventListeners.get(method).push(listener);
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function toCount(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

function redactSample(value) {
  return String(value || "")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[REDACTED_API_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._~+\-/=]+/gi, "Bearer [REDACTED]")
    .replace(/([?&](?:key|token|secret|signature|auth)=)[^&#\s]+/gi, "$1[REDACTED]")
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]")
    .slice(0, 600);
}

function analyzeProtocolSamples(samples) {
  let pongCount = 0;
  let recognizedSchemaCount = 0;
  let sampleTickCount = 0;
  for (const rawSample of samples) {
    const sample = String(rawSample || "").trim();
    if (!sample) continue;
    const segments = sample.split(String.fromCharCode(30)).map((segment) => segment.trim()).filter(Boolean);
    if (segments.some((segment) => /^(?:PING|PONG)$/i.test(segment))) {
      pongCount += 1;
    }
    const parsed = wsFeedEngine.parseFrame(sample);
    if (parsed.recognized) {
      recognizedSchemaCount += 1;
      sampleTickCount += parsed.ticks.length;
    }
  }
  return {
    pong_count: pongCount,
    recognized_schema_count: recognizedSchemaCount,
    protocol_evidence_count: pongCount + recognizedSchemaCount,
    sample_tick_count: sampleTickCount
  };
}

function classifyWsObservation(report) {
  const tap = report?.tap || {};
  const feed = report?.feed || {};
  const tapSamples = Array.isArray(feed.frameSamples)
    ? feed.frameSamples.map((item) => typeof item === "string" ? item : item?.sample)
    : [];
  const protocol = analyzeProtocolSamples(tapSamples);
  const evidence = {
    tap_installed: tap.tapInstalled === true,
    shared_worker_tap_installed: tap.sharedWorkerTapInstalled === true,
    root_found: feed.rootFound === true,
    cdp_ws_connections: Array.isArray(report?.cdp_ws_connections) ? report.cdp_ws_connections.length : 0,
    cdp_frames_received: toCount(report?.cdp_frames_received),
    tap_captured_frames: toCount(feed.capturedFrames),
    protocol_evidence_count: protocol.protocol_evidence_count,
    pong_count: protocol.pong_count,
    recognized_schema_count: protocol.recognized_schema_count,
    sample_tick_count: protocol.sample_tick_count,
    ws_feed_tick_count: toCount(feed.wsFeedTickCount)
  };

  if (!evidence.tap_installed) {
    return { status: "failed", reason: "websocket_tap_missing", evidence };
  }
  if (!evidence.shared_worker_tap_installed) {
    return { status: "failed", reason: "shared_worker_tap_missing", evidence };
  }
  if (!evidence.root_found) {
    return { status: "failed", reason: "extension_root_missing", evidence };
  }
  if (evidence.ws_feed_tick_count > 0) {
    if (evidence.tap_captured_frames < 1) {
      return { status: "failed", reason: "accepted_ticks_without_tap_frames", evidence };
    }
    if (evidence.protocol_evidence_count < 1) {
      return { status: "failed", reason: "accepted_ticks_without_protocol_evidence", evidence };
    }
    return { status: "passed", reason: "accepted_realtime_ticks", evidence };
  }
  if (evidence.tap_captured_frames < 1) {
    const sawCdpTraffic = evidence.cdp_frames_received > 0 || evidence.cdp_ws_connections > 0;
    return {
      status: "failed",
      reason: sawCdpTraffic ? "tap_missed_ws_traffic" : "no_ws_traffic",
      evidence
    };
  }
  if (evidence.sample_tick_count > 0) {
    return { status: "failed", reason: "tick_parser_consumer_mismatch", evidence };
  }
  if (evidence.protocol_evidence_count < 1) {
    return { status: "failed", reason: "unrecognized_tap_frames", evidence };
  }
  return { status: "partial_market_closed", reason: "protocol_alive_no_market_ticks", evidence };
}

function buildVerdict(classification) {
  return {
    schema_version: VERDICT_SCHEMA,
    status: classification.status,
    reason: classification.reason,
    observed_at_utc: new Date().toISOString(),
    evidence: classification.evidence
  };
}

function writeVerdict(verdict) {
  if (!VERDICT_PATH) return;
  const resolvedPath = path.resolve(VERDICT_PATH);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  const temporaryPath = `${resolvedPath}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(verdict, null, 2)}\n`, "utf8");
  fs.renameSync(temporaryPath, resolvedPath);
}

async function collectObservation() {
  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const page = targets.find((target) => target.type === "page" && target.url.includes("iboard.ssi.com.vn"));
  if (!page) throw new Error(`No iBoard tab found on CDP ${CDP_URL}`);

  const client = await connect(page.webSocketDebuggerUrl);
  const wsCreated = [];
  const frameSamples = [];
  let frameCount = 0;

  try {
    await client.send("Runtime.enable");
    await client.send("Network.enable");
    client.on("Network.webSocketCreated", (params) => {
      wsCreated.push(redactSample(params.url));
    });
    client.on("Network.webSocketFrameReceived", (params) => {
      frameCount += 1;
      const payload = params?.response?.payloadData;
      if (typeof payload === "string" && payload.length > 0 && frameSamples.length < 12) {
        frameSamples.push(redactSample(payload));
      }
    });

    await evaluate(client, `(() => { try { localStorage.setItem("finpilotWsDebug", "1"); } catch (error) {} return true; })()`);
    await client.send("Page.enable");
    await client.send("Page.reload", { ignoreCache: false });
    await sleep(8000);

    const installState = await evaluate(client, `({
      tapInstalled: window.WebSocket && window.WebSocket.__finpilotWsTapInstalled === true,
      sharedWorkerTapInstalled: window.SharedWorker && window.SharedWorker.__finpilotWsTapInstalled === true,
      debugEnabled: (() => { try { return localStorage.getItem("finpilotWsDebug") === "1"; } catch (error) { return false; } })()
    })`);
    console.log("install:", JSON.stringify(installState));
    console.log(`observing WS traffic for ${Math.round(OBSERVE_MS / 1000)}s...`);
    await sleep(OBSERVE_MS);

    const feedState = await evaluate(client, `(() => {
      const frames = Array.isArray(window.__finpilotWsDebugFrames) ? window.__finpilotWsDebugFrames : [];
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      return {
        rootFound: Boolean(root),
        capturedFrames: frames.length,
        frameSamples: frames.slice(-12).map((item) => ({
          at: item.at,
          origin: item.origin,
          sample: String(item.sample || "").slice(0, 2000)
        })),
        wsFeedTickCount: root?.dataset?.wsFeedTickCount || "0",
        wsFeedLastTickAt: root?.dataset?.wsFeedLastTickAt || "0"
      };
    })()`);

    return {
      cdp_ws_connections: wsCreated,
      cdp_frames_received: frameCount,
      cdp_frame_samples: frameSamples,
      tap: installState,
      feed: feedState
    };
  } finally {
    try {
      await evaluate(client, `(() => {
        try { localStorage.removeItem("finpilotWsDebug"); } catch (error) {}
        try { delete window.__finpilotWsDebug; } catch (error) {}
        try { delete window.__finpilotWsDebugFrames; } catch (error) {}
        return true;
      })()`);
    } catch (error) {
      console.error(`WS debug cleanup warning: ${error.message || error}`);
    }
    client.close();
  }
}

async function main() {
  const report = await collectObservation();
  const classification = classifyWsObservation(report);
  const verdict = buildVerdict(classification);
  console.log(JSON.stringify({ verdict, cdp_frame_samples: report.cdp_frame_samples }, null, 2));
  writeVerdict(verdict);
  console.log(`WS_VERDICT_JSON=${JSON.stringify(verdict)}`);
  if (verdict.status === "failed") {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((error) => {
    const verdict = buildVerdict({
      status: "failed",
      reason: "runtime_error",
      evidence: {
        tap_installed: false,
        shared_worker_tap_installed: false,
        root_found: false,
        cdp_ws_connections: 0,
        cdp_frames_received: 0,
        tap_captured_frames: 0,
        protocol_evidence_count: 0,
        pong_count: 0,
        recognized_schema_count: 0,
        sample_tick_count: 0,
        ws_feed_tick_count: 0
      }
    });
    try {
      writeVerdict(verdict);
    } catch (writeError) {
      console.error(`Could not write WS verdict: ${writeError.message || writeError}`);
    }
    console.error(error.message || error);
    process.exit(1);
  });
}

module.exports = {
  VERDICT_SCHEMA,
  analyzeProtocolSamples,
  classifyWsObservation,
  buildVerdict
};
