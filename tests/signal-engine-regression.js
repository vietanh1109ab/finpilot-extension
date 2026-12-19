const assert = require("assert");
const engine = require("../signal-engine.js");
const battleEngine = require("../candle-battle-engine.js");

function createBars(count = 100) {
  const start = Date.parse("2026-01-02T07:00:00+07:00");
  return Array.from({ length: count }, (_, index) => {
    const base = 100 + Math.sin(index / 6) * 0.3;
    return {
      symbol: "FPT",
      timeframe: "1D",
      timestamp: new Date(start + index * 86400000).toISOString(),
      index,
      open: base,
      high: base + 0.5,
      low: base - 0.5,
      close: base + 0.05,
      volume: 1000 + (index % 5) * 20
    };
  });
}

function createVisualMapping(sourceBars, chartWidth, options = {}) {
  const firstIndex = options.firstIndex ?? 20;
  const lastIndex = options.lastIndex ?? 90;
  const firstRatio = options.firstRatio ?? 0.08;
  const lastRatio = options.lastRatio ?? 0.76;
  const snapshotId = options.snapshotId || "signal-coordinate-fixture";
  const mappedBars = sourceBars.filter((item) => item.index >= firstIndex && item.index <= lastIndex);
  const ratioStep = mappedBars.length > 1 ? (lastRatio - firstRatio) / (mappedBars.length - 1) : 0;
  return {
    schema_version: "finpilot-signal-coordinate-v1",
    snapshot_id: snapshotId,
    plot_left_px: 0,
    plot_width_px: chartWidth,
    bar_spacing_px: ratioStep * chartWidth,
    positions: mappedBars.map((item, position) => {
      const xRatio = firstRatio + ratioStep * position;
      return {
        index: item.index,
        timestamp: item.timestamp,
        x_px: xRatio * chartWidth,
        x_ratio: xRatio
      };
    })
  };
}

function createSignalPayload(sourceBars, chartWidth, options = {}) {
  const requestId = options.requestId || "signal-coordinate-fixture";
  return {
    request_id: requestId,
    bars: sourceBars,
    visible_range: {
      firstIndex: options.firstIndex ?? 20,
      lastIndex: options.lastIndex ?? 90
    },
    visual_mapping: createVisualMapping(sourceBars, chartWidth, {
      ...options,
      snapshotId: options.snapshotId || requestId
    })
  };
}

function createMarkerCandidate({ id, score, xRatio, type, battleState, index }) {
  return {
    id,
    score,
    xRatio,
    type,
    battleState,
    selectedBar: {
      index,
      timestamp: new Date(Date.parse("2026-01-02T00:00:00Z") + index * 86400000).toISOString()
    }
  };
}

const bars = createBars();
bars[42] = {
  ...bars[42],
  open: 100,
  high: 100.2,
  low: 96.6,
  close: 96.8,
  volume: 3400
};
bars[72] = {
  ...bars[72],
  open: 99.5,
  high: 102.2,
  low: 96.4,
  close: 101.9,
  volume: 3100
};

const scored = engine.scoreBars(bars);
const pressure = scored.find((item) => item.bar.index === 42);
const support = scored.find((item) => item.bar.index === 72);
assert(pressure, "expected a pressure signal at index 42");
assert.strictEqual(pressure.type, "pressure");
assert.strictEqual(pressure.score, 8, "legacy pressure score changed");
assert(support, "expected a support signal at index 72");
assert.strictEqual(support.type, "support");
assert.strictEqual(support.score, 8, "legacy support score changed");

const legacyRanking = [...scored]
  .sort((left, right) => right.score - left.score || left.bar.index - right.bar.index)
  .map((item) => [item.bar.index, item.type, item.score, item.battleState]);
assert.deepStrictEqual(
  legacyRanking,
  [
    [42, "pressure", 8, "breakdown_confirmed"],
    [72, "support", 8, "seller_attack_absorbed"],
    [43, "support", 4, "momentum_weakening"],
    [73, "pressure", 4, "momentum_weakening"],
    [75, "pressure", 4, "momentum_weakening"]
  ],
  "legacy signal ranking changed"
);

const expectedSignalKeys = [
  "bar",
  "battleShift",
  "battleState",
  "confidence",
  "confirmation",
  "evidence",
  "intensity",
  "invalidation",
  "label",
  "reason",
  "relativeVolume",
  "returnPct",
  "score",
  "sourceIndex",
  "type"
].sort();
for (const signal of [pressure, support]) {
  assert.deepStrictEqual(Object.keys(signal).sort(), expectedSignalKeys, "signal added fields beyond battleShift");
  const historyStart = Math.max(0, signal.bar.index - 50);
  const expectedShift = battleEngine.analyzeCandle(
    bars[signal.bar.index],
    bars.slice(historyStart, signal.bar.index)
  ).battle_shift;
  assert.deepStrictEqual(signal.battleShift, expectedShift, `signal ${signal.bar.index} did not carry battle_shift`);
}

const alteredFuture = bars.map((bar) => ({ ...bar }));
alteredFuture[90] = {
  ...alteredFuture[90],
  open: 500,
  high: 700,
  low: 1,
  close: 2,
  volume: 999999999
};
const pressureAfterFutureChange = engine.scoreBars(alteredFuture)
  .find((item) => item.bar.index === 42);
assert.deepStrictEqual(
  { type: pressureAfterFutureChange.type, score: pressureAfterFutureChange.score, reason: pressureAfterFutureChange.reason },
  { type: pressure.type, score: pressure.score, reason: pressure.reason },
  "future bars changed a historical signal"
);

const zoomedInPayload = createSignalPayload(bars, 1000);
const zoomedOutPayload = createSignalPayload(bars, 260);
const zoomedIn = engine.buildSignalMarkers(zoomedInPayload, 1000);
const zoomedOut = engine.buildSignalMarkers(zoomedOutPayload, 260);
assert.strictEqual(engine.DEFAULT_OPTIONS.maxMarkers, 3, "default marker limit must be three");
assert(zoomedIn.length > 0 && zoomedIn.length <= 3, "zoomed-in marker count is invalid");
assert(zoomedOut.length > 0 && zoomedOut.length <= 3, "zoomed-out marker count is invalid");
assert(zoomedOut.every((marker) => marker.xRatio >= 0 && marker.xRatio <= 1), "marker is outside chart");
assert(engine.resolveBucketSize(3, 18) >= 6, "zoomed-out candles were not clustered");
assert(engine.resolveBucketSize(10, 18) === 1, "zoomed-in candles should stay individual");

const singleBucketMarkers = engine.buildSignalMarkers(zoomedOutPayload, 260, {
  maxMarkers: 3,
  targetMarkerGapPx: 1000
});
assert.strictEqual(singleBucketMarkers.length, 1, "wide bucket fixture did not collapse the signals");
assert.strictEqual(
  singleBucketMarkers[0].selectedBar.index,
  72,
  "equal-score signals in one bucket did not prefer the newer marker"
);
const singleBucketSelectedPosition = zoomedOutPayload.visual_mapping.positions.find(
  (position) => position.index === singleBucketMarkers[0].selectedBar.index
);
assert(singleBucketMarkers[0].count > 1, "wide bucket fixture did not retain its cluster range");
assert.strictEqual(
  singleBucketMarkers[0].xRatio,
  singleBucketSelectedPosition.x_ratio,
  "cluster marker xRatio is not anchored to the selected bar"
);
assert.strictEqual(
  singleBucketMarkers[0].xPx,
  singleBucketSelectedPosition.x_px,
  "cluster marker xPx is not anchored to the selected bar"
);

assert.deepStrictEqual(
  zoomedIn.map((marker) => [
    marker.selectedBar.index,
    marker.type,
    marker.score,
    marker.battleState,
    marker.priority,
    marker.isPrimary
  ]),
  [
    [42, "pressure", 8, "breakdown_confirmed", 2, false],
    [72, "support", 8, "seller_attack_absorbed", 1, true]
  ],
  "Battle Beacon marker ranking changed"
);
assert.deepStrictEqual(
  zoomedIn.map((marker) => marker.xRatio),
  [...zoomedIn].sort((left, right) => left.xRatio - right.xRatio).map((marker) => marker.xRatio),
  "marker output is not ordered by xRatio"
);
assert.strictEqual(zoomedIn.filter((marker) => marker.isPrimary).length, 1, "marker output needs one primary");
const primaryMarker = zoomedIn.find((marker) => marker.isPrimary);
assert.strictEqual(primaryMarker.selectedBar.index, 72, "the newer strongest marker must be primary");
assert.strictEqual(primaryMarker.priority, 1, "primary marker priority must be one");
assert.notStrictEqual(zoomedIn[0].selectedBar.index, primaryMarker.selectedBar.index, "primary fell back to the leftmost marker");
assert(zoomedIn.every((marker) => Number.isInteger(marker.priority)), "marker priority is missing");
for (const marker of zoomedIn) {
  const signal = scored.find((item) => item.bar.index === marker.selectedBar.index);
  const selectedPosition = zoomedInPayload.visual_mapping.positions.find(
    (position) => position.index === marker.selectedBar.index
  );
  assert(Object.prototype.hasOwnProperty.call(marker, "battleShift"), "marker is missing battleShift");
  assert.deepStrictEqual(marker.battleShift, signal?.battleShift, "marker battleShift differs from its signal");
  assert.strictEqual(marker.xRatio, selectedPosition.x_ratio, "marker xRatio differs from its selected bar mapping");
  assert.strictEqual(marker.xPx, selectedPosition.x_px, "marker xPx differs from its selected bar mapping");
}

const semanticCandidates = [
  createMarkerCandidate({
    id: "duplicate-older",
    score: 8,
    xRatio: 0.8,
    type: "pressure",
    battleState: "momentum_weakening",
    index: 80
  }),
  createMarkerCandidate({
    id: "duplicate-newer",
    score: 8,
    xRatio: 0.82,
    type: "pressure",
    battleState: "momentum_weakening",
    index: 82
  }),
  createMarkerCandidate({
    id: "diverse-equal",
    score: 8,
    xRatio: 0.7,
    type: "support",
    battleState: "seller_attack_absorbed",
    index: 70
  }),
  createMarkerCandidate({
    id: "diverse-near-tie",
    score: 7,
    xRatio: 0.55,
    type: "contested",
    battleState: "buyer_attack_rejected",
    index: 55
  })
];
const semanticSelection = engine.selectMarkerCandidates(semanticCandidates, {
  maxMarkers: 3,
  chartWidth: 800
});
assert.deepStrictEqual(
  semanticSelection.map((marker) => marker.id),
  ["diverse-near-tie", "diverse-equal", "duplicate-newer"],
  "nearby duplicate state was not replaced by a similarly strong alternative"
);
assert(!semanticSelection.some((marker) => marker.id === "duplicate-older"), "nearby duplicate state survived selection");
assert.deepStrictEqual(
  engine.selectMarkerCandidates([...semanticCandidates].reverse(), { maxMarkers: 3, chartWidth: 800 }),
  semanticSelection,
  "marker selection depends on candidate input order"
);

const weakDiversitySelection = engine.selectMarkerCandidates([
  createMarkerCandidate({
    id: "strong-primary",
    score: 8,
    xRatio: 0.8,
    type: "pressure",
    battleState: "breakdown_confirmed",
    index: 80
  }),
  createMarkerCandidate({
    id: "useful-secondary",
    score: 6,
    xRatio: 0.58,
    type: "pressure",
    battleState: "breakdown_confirmed",
    index: 58
  }),
  createMarkerCandidate({
    id: "weak-color-fill",
    score: 4,
    xRatio: 0.95,
    type: "support",
    battleState: "seller_attack_absorbed",
    index: 95
  })
], { maxMarkers: 3, chartWidth: 800 });
assert.deepStrictEqual(
  weakDiversitySelection.map((marker) => marker.id),
  ["useful-secondary", "strong-primary"],
  "weak signal was selected only to add diversity"
);
assert.strictEqual(
  weakDiversitySelection.find((marker) => marker.isPrimary)?.id,
  "strong-primary",
  "strongest signal did not become primary"
);

const distanceSelection = engine.selectMarkerCandidates([
  createMarkerCandidate({
    id: "distance-primary",
    score: 7,
    xRatio: 0.8,
    type: "support",
    battleState: null,
    index: 80
  }),
  createMarkerCandidate({
    id: "distance-near",
    score: 7,
    xRatio: 0.75,
    type: "support",
    battleState: null,
    index: 75
  }),
  createMarkerCandidate({
    id: "distance-far",
    score: 7,
    xRatio: 0.4,
    type: "support",
    battleState: null,
    index: 40
  })
], { maxMarkers: 2, chartWidth: 800 });
assert.deepStrictEqual(
  distanceSelection.map((marker) => marker.id),
  ["distance-far", "distance-primary"],
  "pixel distance did not separate otherwise equivalent markers"
);

const recencySelection = engine.selectMarkerCandidates([
  createMarkerCandidate({
    id: "older-tie",
    score: 7,
    xRatio: 0.3,
    type: "support",
    battleState: "buyer_dominant",
    index: 30
  }),
  createMarkerCandidate({
    id: "newer-tie",
    score: 7,
    xRatio: 0.75,
    type: "support",
    battleState: "buyer_dominant",
    index: 75
  })
], { maxMarkers: 1, chartWidth: 800 });
assert.deepStrictEqual(recencySelection.map((marker) => marker.id), ["newer-tie"], "recency did not break a score tie");
assert.strictEqual(recencySelection[0].priority, 1, "tie winner did not become primary");
assert.strictEqual(recencySelection[0].isPrimary, true, "tie winner is not primary");

const lastDataPosition = zoomedInPayload.visual_mapping.positions.at(-1);
assert.strictEqual(lastDataPosition.x_ratio, 0.76, "fixture must retain right-side future whitespace");
assert(zoomedIn.every((marker) => marker.xRatio <= 0.76 + 1e-9), "marker moved beyond the last serialized candle");
assert(zoomedIn.every((marker) => marker.xRatio < 1), "marker was normalized into future whitespace at x_ratio=1");
for (const marker of zoomedIn) {
  const markerCenterPx = marker.xPx;
  const markerRightPx = markerCenterPx + marker.widthPx / 2;
  const maximumRightPx = lastDataPosition.x_px + zoomedInPayload.visual_mapping.bar_spacing_px * 0.5 + 1;
  assert(
    markerRightPx <= maximumRightPx,
    `marker right edge ${markerRightPx.toFixed(2)} exceeds last data edge ${maximumRightPx.toFixed(2)}`
  );
}

const belowDefaultMinimumPayload = createSignalPayload(bars.slice(0, engine.DEFAULT_OPTIONS.lookback), 1000, {
  firstIndex: 0,
  lastIndex: engine.DEFAULT_OPTIONS.lookback - 1,
  firstRatio: 0.08,
  lastRatio: 0.76,
  requestId: "below-default-minimum"
});
assert.deepStrictEqual(
  engine.buildSignalMarkers(belowDefaultMinimumPayload, 1000),
  [],
  "default signal marker contract must require lookback + 1 bars"
);

for (const [name, invalidPayload] of [
  ["missing mapping", { ...zoomedInPayload, visual_mapping: undefined }],
  ["wrong schema", {
    ...zoomedInPayload,
    visual_mapping: { ...zoomedInPayload.visual_mapping, schema_version: "legacy-coordinate-v0" }
  }],
  ["snapshot mismatch", {
    ...zoomedInPayload,
    visual_mapping: { ...zoomedInPayload.visual_mapping, snapshot_id: "different-request" }
  }],
  ["invalid plot width", {
    ...zoomedInPayload,
    visual_mapping: { ...zoomedInPayload.visual_mapping, plot_width_px: Number.NaN }
  }],
  ["invalid bar spacing", {
    ...zoomedInPayload,
    visual_mapping: { ...zoomedInPayload.visual_mapping, bar_spacing_px: 0 }
  }]
]) {
  assert.deepStrictEqual(engine.buildSignalMarkers(invalidPayload, 1000), [], `${name} must return no markers`);
}

const duplicateTimestampBars = bars.map((item) => ({ ...item }));
duplicateTimestampBars[43].timestamp = duplicateTimestampBars[42].timestamp;
const duplicatePayload = createSignalPayload(duplicateTimestampBars, 1000, {
  requestId: "duplicate-index-fixture"
});
const duplicateMarkers = engine.buildSignalMarkers(duplicatePayload, 1000);
const duplicateIndexMarker = duplicateMarkers.find((item) => item.selectedBar.index === 42);
const duplicateIndexPosition = duplicatePayload.visual_mapping.positions.find((item) => item.index === 42);
assert(duplicateIndexMarker, "duplicate timestamp signal 42 was dropped despite an exact index mapping");
assert.strictEqual(
  duplicateIndexMarker.xRatio,
  duplicateIndexPosition.x_ratio,
  "duplicate timestamp signal 42 ignored its exact index mapping"
);

const uniqueFallbackPayload = createSignalPayload(bars, 1000, {
  requestId: "unique-timestamp-fallback"
});
const uniqueFallbackPosition = uniqueFallbackPayload.visual_mapping.positions.find((item) => item.index === 72);
uniqueFallbackPosition.index = 172;
const uniqueFallbackMarker = engine.buildSignalMarkers(uniqueFallbackPayload, 1000)
  .find((item) => item.selectedBar.index === 72);
assert(uniqueFallbackMarker, "unique timestamp fallback did not map signal 72");
assert.strictEqual(
  uniqueFallbackMarker.xRatio,
  uniqueFallbackPosition.x_ratio,
  "unique timestamp fallback used the wrong coordinate"
);

const ambiguousFallbackPayload = createSignalPayload(duplicateTimestampBars, 1000, {
  requestId: "ambiguous-timestamp-fallback"
});
ambiguousFallbackPayload.visual_mapping.positions.find((item) => item.index === 42).index = 142;
ambiguousFallbackPayload.visual_mapping.positions.find((item) => item.index === 43).index = 143;
const ambiguousFallbackMarkers = engine.buildSignalMarkers(ambiguousFallbackPayload, 1000);
assert(
  !ambiguousFallbackMarkers.some((item) => item.selectedBar.index === 42 || item.selectedBar.index === 43),
  "ambiguous duplicate timestamp must not be used as a coordinate fallback"
);

console.log("Signal engine regression passed");
