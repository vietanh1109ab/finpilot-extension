"use strict";

const assert = require("assert");
const { classifyWsObservation, analyzeProtocolSamples } = require("./ws-feed-live.js");

function observation(overrides = {}) {
  return {
    cdp_ws_connections: ["wss://example.invalid/feed"],
    cdp_frames_received: 2,
    tap: {
      tapInstalled: true,
      sharedWorkerTapInstalled: true
    },
    feed: {
      rootFound: true,
      capturedFrames: 2,
      frameSamples: [{ sample: "PONG" }],
      wsFeedTickCount: "0"
    },
    ...overrides
  };
}

assert.deepStrictEqual(analyzeProtocolSamples(["PONG"]), {
  pong_count: 1,
  recognized_schema_count: 0,
  protocol_evidence_count: 1,
  sample_tick_count: 0
});
assert.strictEqual(analyzeProtocolSamples(['{"type":6}\u001e']).recognized_schema_count, 1);

const passed = classifyWsObservation(observation({
  feed: {
    rootFound: true,
    capturedFrames: 1,
    frameSamples: [{ sample: '{"symbol":"FPT","lastPrice":123.4}' }],
    wsFeedTickCount: "1"
  }
}));
assert.strictEqual(passed.status, "passed");
assert.strictEqual(passed.reason, "accepted_realtime_ticks");

const staleTickCount = classifyWsObservation(observation({
  cdp_ws_connections: [],
  cdp_frames_received: 0,
  feed: {
    rootFound: true,
    capturedFrames: 0,
    frameSamples: [],
    wsFeedTickCount: "3"
  }
}));
assert.strictEqual(staleTickCount.status, "failed");
assert.strictEqual(staleTickCount.reason, "accepted_ticks_without_tap_frames");

const partialPong = classifyWsObservation(observation());
assert.strictEqual(partialPong.status, "partial_market_closed");
assert.strictEqual(partialPong.evidence.protocol_evidence_count, 1);

const partialSchema = classifyWsObservation(observation({
  feed: {
    rootFound: true,
    capturedFrames: 1,
    frameSamples: [{ sample: '{"type":6}\u001e' }],
    wsFeedTickCount: "0"
  }
}));
assert.strictEqual(partialSchema.status, "partial_market_closed");
assert.strictEqual(partialSchema.evidence.recognized_schema_count, 1);

const noTraffic = classifyWsObservation(observation({
  cdp_ws_connections: [],
  cdp_frames_received: 0,
  feed: { rootFound: true, capturedFrames: 0, frameSamples: [], wsFeedTickCount: "0" }
}));
assert.strictEqual(noTraffic.status, "failed");
assert.strictEqual(noTraffic.reason, "no_ws_traffic");

const missedTraffic = classifyWsObservation(observation({
  feed: { rootFound: true, capturedFrames: 0, frameSamples: [], wsFeedTickCount: "0" }
}));
assert.strictEqual(missedTraffic.status, "failed");
assert.strictEqual(missedTraffic.reason, "tap_missed_ws_traffic");

const unrecognized = classifyWsObservation(observation({
  feed: { rootFound: true, capturedFrames: 1, frameSamples: [{ sample: "not-a-protocol-frame" }], wsFeedTickCount: "0" }
}));
assert.strictEqual(unrecognized.status, "failed");
assert.strictEqual(unrecognized.reason, "unrecognized_tap_frames");

const consumerMismatch = classifyWsObservation(observation({
  feed: {
    rootFound: true,
    capturedFrames: 1,
    frameSamples: [{ sample: '{"symbol":"FPT","lastPrice":123.4}' }],
    wsFeedTickCount: "0"
  }
}));
assert.strictEqual(consumerMismatch.status, "failed");
assert.strictEqual(consumerMismatch.reason, "tick_parser_consumer_mismatch");

const missingTap = classifyWsObservation(observation({
  tap: { tapInstalled: false, sharedWorkerTapInstalled: true }
}));
assert.strictEqual(missingTap.status, "failed");
assert.strictEqual(missingTap.reason, "websocket_tap_missing");

console.log("ws feed live verdict regression passed");
