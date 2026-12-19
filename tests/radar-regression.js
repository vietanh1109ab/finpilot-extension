const assert = require("assert");
const {
  normalizeSettings,
  normalizeSnapshot,
  appendSnapshot,
  evaluateSymbolBuffer,
  createRadarController,
  buildRadarFingerprint,
  buildRadarEventId,
  BUFFER_GAP_RESET_MS
} = require("../radar-engine.js");

const settings = normalizeSettings({
  enabled: true,
  priceMovePct: 0.8,
  imbalanceRatio: 2,
  imbalanceConfirmSnapshots: 3,
  confirmationMovePct: 0.2,
  cooldownMinutes: 15,
  signalConfirmSnapshots: 2
});

assert.strictEqual(normalizeSnapshot({ symbol: "FPT", matched_price: "NaN" }), null);
assert.strictEqual(normalizeSnapshot({ symbol: "VNINDEX", matched_price: 100 }), null);

const now = Date.now();
const strongBuffer = [
  { symbol: "FPT", capturedAt: now - 60000, price: 100, volume: 1000000, bidVolume: 100, askVolume: 100 },
  { symbol: "FPT", capturedAt: now - 4000, price: 100.5, volume: 1010000, bidVolume: 300, askVolume: 100 },
  { symbol: "FPT", capturedAt: now - 2000, price: 100.7, volume: 1020000, bidVolume: 320, askVolume: 100 },
  { symbol: "FPT", capturedAt: now, price: 101, volume: 1030000, bidVolume: 350, askVolume: 100 }
];
const rules = evaluateSymbolBuffer(strongBuffer, settings);
assert(rules.some((rule) => rule.type === "price_move"), "price rule should trigger");
assert(rules.some((rule) => rule.type === "order_imbalance"), "imbalance rule should trigger");
assert(rules.find((rule) => rule.type === "order_imbalance").supporting, "order book must be supporting context only");

const stableImbalance = strongBuffer.map((item) => ({ ...item, price: 100 }));
assert.strictEqual(evaluateSymbolBuffer(stableImbalance, settings).length, 0, "order imbalance alone must not create an alert");

const volumeBuffer = [
  { symbol: "FPT", capturedAt: now - 300000, price: 100, volume: 1000 },
  { symbol: "FPT", capturedAt: now - 240000, price: 100, volume: 1100 },
  { symbol: "FPT", capturedAt: now - 180000, price: 100, volume: 1200 },
  { symbol: "FPT", capturedAt: now - 120000, price: 100, volume: 1300 },
  { symbol: "FPT", capturedAt: now - 60000, price: 100, volume: 1400 },
  { symbol: "FPT", capturedAt: now, price: 100, volume: 2000 }
];
const volumeRules = evaluateSymbolBuffer(volumeBuffer, settings);
assert(volumeRules.some((rule) => rule.type === "volume_spike"), "executed-volume spike should be the primary Radar signal");

const noLevel = evaluateSymbolBuffer(strongBuffer, settings, { symbol: "ACB", support: 101 });
assert(!noLevel.some((rule) => rule.type === "near_support"), "cross-symbol support must be ignored");
const withLevel = evaluateSymbolBuffer(strongBuffer, settings, { symbol: "FPT", support: 101.2 });
assert(withLevel.some((rule) => rule.type === "near_support"), "near support rule should trigger");

const staleWindowRules = evaluateSymbolBuffer([
  { symbol: "FPT", capturedAt: now - 299000, price: 100, volume: 1000 },
  { symbol: "FPT", capturedAt: now, price: 101, volume: 1100 }
], settings);
assert(
  !staleWindowRules.some((rule) => rule.type === "price_move"),
  "a stale sample must not be labeled as a 60-second price move"
);

const resetBuffer = appendSnapshot(
  [{ symbol: "FPT", capturedAt: now - BUFFER_GAP_RESET_MS - 1, price: 100 }],
  { symbol: "FPT", capturedAt: now, price: 101 },
  now
);
assert.strictEqual(resetBuffer.length, 1, "a long sampling gap must reset the Radar buffer");
assert.strictEqual(resetBuffer[0].capturedAt, now, "the first post-gap snapshot must seed the new buffer");

const fingerprint = buildRadarFingerprint("fpt", "fast_price_rise", [
  { type: "volume_spike" },
  { type: "order_imbalance", supporting: true },
  { type: "price_move" }
]);
assert.strictEqual(
  fingerprint,
  "FPT:fast_price_rise:price_move+volume_spike",
  "the Radar fingerprint must contain only sorted primary rule types"
);
const cooldownMs = settings.cooldownMinutes * 60 * 1000;
const firstBucketEventId = buildRadarEventId(
  "FPT",
  "fast_price_rise",
  [{ type: "volume_spike" }, { type: "price_move" }],
  cooldownMs - 1,
  settings.cooldownMinutes
);
assert.strictEqual(
  firstBucketEventId,
  buildRadarEventId(
    "fpt",
    "fast_price_rise",
    [{ type: "price_move" }, { type: "volume_spike" }],
    cooldownMs - 1,
    settings.cooldownMinutes
  ),
  "equivalent Radar events must have a deterministic event_id regardless of rule order"
);
assert.notStrictEqual(
  firstBucketEventId,
  buildRadarEventId(
    "FPT",
    "fast_price_rise",
    [{ type: "price_move" }, { type: "volume_spike" }],
    cooldownMs,
    settings.cooldownMinutes
  ),
  "the event_id must change in a new cooldown bucket"
);

(async () => {
  let clock = 0;
  let current = null;
  const alerts = [];
  const snapshots = [];
  const controller = createRadarController({
    settings,
    now: () => clock,
    isActive: () => true,
    readSnapshot: () => current ? [current] : [],
    onSnapshot: (snapshot) => snapshots.push(snapshot),
    onAlert: (alert) => alerts.push(alert)
  });

  const sample = async (time, price, bid, ask) => {
    clock = time;
    current = {
      symbol: "FPT",
      matched_price: price,
      volume: 1000000 + time,
      bid_volume: bid,
      ask_volume: ask,
      captured_at_ms: time
    };
    return controller.sampleNow();
  };

  current = { symbol: "VNINDEX", matched_price: 100, captured_at_ms: 0 };
  assert.deepStrictEqual(await controller.sampleNow(), [], "invalid snapshots must not create alerts");
  assert.strictEqual(snapshots.length, 0, "onSnapshot must not run for invalid snapshots");

  assert.deepStrictEqual(await sample(1, 100, 100, 100), [], "the first valid snapshot should not create an alert");
  assert.deepStrictEqual(snapshots[0], {
    symbol: "FPT",
    capturedAt: 1,
    price: 100,
    changePercent: null,
    volume: 1000001,
    bidVolume: 100,
    askVolume: 100
  }, "onSnapshot must receive normalized snapshot fields before rule evaluation");
  await sample(56000, 100.5, 300, 100);
  await sample(58000, 100.7, 320, 100);
  const unconfirmed = await sample(61000, 101, 350, 100);
  assert.strictEqual(unconfirmed.length, 0, "first matching snapshot should wait for confirmation");
  const first = await sample(62000, 101.1, 360, 100);
  assert.strictEqual(first.length, 1, "confirmed alert should be emitted");
  assert.strictEqual(first[0].severity, "attention", "price-only alert stays attention even with supporting order book");

  const duplicate = await sample(63000, 101.2, 370, 100);
  assert.strictEqual(duplicate.length, 0, "cooldown should suppress duplicate alert");
  assert.strictEqual(alerts.length, 1, "onAlert should run once during cooldown");
  assert.strictEqual(snapshots.length, 6, "onSnapshot must run exactly once for every valid sample");

  const deterministicSettings = normalizeSettings({
    ...settings,
    signalConfirmSnapshots: 1
  });
  const deterministicClock = 120000;
  const createDeterministicController = () => {
    let deterministicSnapshot = {
      symbol: "FPT",
      matched_price: 100,
      captured_at_ms: deterministicClock - 60000
    };
    const emitted = [];
    const deterministicController = createRadarController({
      settings: deterministicSettings,
      now: () => deterministicSnapshot.captured_at_ms,
      isActive: () => true,
      readSnapshot: () => [deterministicSnapshot],
      onAlert: (alert) => emitted.push(alert)
    });
    return {
      emitted,
      controller: deterministicController,
      advance() {
        deterministicSnapshot = {
          symbol: "FPT",
          matched_price: 101,
          captured_at_ms: deterministicClock
        };
      }
    };
  };
  const deterministicA = createDeterministicController();
  const deterministicB = createDeterministicController();
  await deterministicA.controller.sampleNow();
  await deterministicB.controller.sampleNow();
  deterministicA.advance();
  deterministicB.advance();
  const deterministicAlertA = await deterministicA.controller.sampleNow();
  const deterministicAlertB = await deterministicB.controller.sampleNow();
  assert.strictEqual(deterministicAlertA.length, 1, "the first deterministic controller should emit an alert");
  assert.strictEqual(deterministicAlertB.length, 1, "the second deterministic controller should emit an alert");
  assert.strictEqual(
    deterministicAlertA[0].event_id,
    deterministicAlertB[0].event_id,
    "controllers evaluating the same snapshot, time and settings must create the same event_id"
  );

  let retryClock = 180000;
  let retrySnapshot = {
    symbol: "FPT",
    matched_price: 100,
    captured_at_ms: retryClock - 60000
  };
  let alertAttempts = 0;
  const attemptedEventIds = [];
  const retryController = createRadarController({
    settings: deterministicSettings,
    now: () => retryClock,
    isActive: () => true,
    readSnapshot: () => [retrySnapshot],
    onAlert: (alert) => {
      alertAttempts += 1;
      attemptedEventIds.push(alert.event_id);
      if (alertAttempts === 1) {
        throw new Error("storage unavailable");
      }
    }
  });
  await retryController.sampleNow();
  retrySnapshot = {
    symbol: "FPT",
    matched_price: 101,
    captured_at_ms: retryClock
  };
  await assert.rejects(
    retryController.sampleNow(),
    /storage unavailable/,
    "an onAlert failure should propagate to the caller"
  );
  retryClock += 1000;
  retrySnapshot = {
    symbol: "FPT",
    matched_price: 101.1,
    captured_at_ms: retryClock
  };
  const retried = await retryController.sampleNow();
  assert.strictEqual(retried.length, 1, "a failed alert should be retried on the next qualifying sample");
  assert.strictEqual(alertAttempts, 2, "the failed alert must not consume its cooldown");
  assert.strictEqual(
    attemptedEventIds[0],
    attemptedEventIds[1],
    "an alert retried within the same cooldown bucket must keep the same event_id"
  );
  retryClock += 1000;
  retrySnapshot = {
    symbol: "FPT",
    matched_price: 101.2,
    captured_at_ms: retryClock
  };
  assert.deepStrictEqual(
    await retryController.sampleNow(),
    [],
    "a successful retry should start cooldown and suppress the next duplicate"
  );

  let scheduledClock = 240000;
  let scheduledSnapshot = {
    symbol: "FPT",
    matched_price: 100,
    captured_at_ms: scheduledClock - 60000
  };
  const scheduledErrors = [];
  const unhandledRejections = [];
  const captureUnhandledRejection = (error) => unhandledRejections.push(error);
  process.on("unhandledRejection", captureUnhandledRejection);
  const scheduledController = createRadarController({
    settings: deterministicSettings,
    now: () => scheduledClock,
    isActive: () => true,
    readSnapshot: () => [scheduledSnapshot],
    onAlert: () => {
      throw new Error("scheduled storage unavailable");
    },
    onError: (error) => scheduledErrors.push(error)
  });
  await scheduledController.sampleNow();
  scheduledSnapshot = {
    symbol: "FPT",
    matched_price: 101,
    captured_at_ms: scheduledClock
  };
  scheduledController.start();
  await new Promise((resolve) => setImmediate(resolve));
  scheduledController.stop();
  await new Promise((resolve) => setImmediate(resolve));
  process.off("unhandledRejection", captureUnhandledRejection);
  assert.strictEqual(scheduledErrors.length, 1, "start should route sampling failures through onError");
  assert.match(scheduledErrors[0].message, /scheduled storage unavailable/);
  assert.strictEqual(unhandledRejections.length, 0, "start sampling failures must not become unhandled rejections");

  controller.stop();
  console.log("Radar regression passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
