const assert = require("assert");
const engine = require("../candle-battle-engine.js");

const DAY = 86400000;
const START = Date.parse("2026-01-01T07:00:00+07:00");

function baseline(count = 30) {
  return Array.from({ length: count }, (_, index) => {
    const center = 100 + Math.sin(index / 5) * 0.25;
    return bar(index, center, center + 1, center - 1, center + (index % 2 ? 0.08 : -0.08), 1000);
  });
}

function bar(index, open, high, low, close, volume = 1000) {
  return {
    symbol: "FPT",
    timeframe: "1D",
    timestamp: new Date(START + index * DAY).toISOString(),
    index,
    open,
    high,
    low,
    close,
    volume
  };
}

function expectState(name, selected, history, expected) {
  const result = engine.analyzeCandle(selected, history);
  assert.strictEqual(result.state, expected, `${name}: expected ${expected}, received ${result.state}`);
  assert(result.observation, `${name}: missing observation`);
  assert(result.interpretation, `${name}: missing interpretation`);
  assert(result.confirmation?.label, `${name}: missing confirmation`);
  assert(result.invalidation?.label, `${name}: missing invalidation`);
  assert(["price_above", "price_below", "price_outside"].includes(result.confirmation?.type), `${name}: confirmation lacks a machine-readable condition`);
  assert(["price_above", "price_below", "none"].includes(result.invalidation?.type), `${name}: invalidation lacks a machine-readable condition`);
  assert(!/cá mập đang|bị thao túng|đang thao túng/i.test(JSON.stringify(result)), `${name}: contains unsupported actor claim`);
  return result;
}

const history = baseline();
const states = engine.STATE;

assert.deepStrictEqual(
  states,
  {
    BUYER_DOMINANT: "buyer_dominant",
    SELLER_DOMINANT: "seller_dominant",
    SELLER_ATTACK_ABSORBED: "seller_attack_absorbed",
    BUYER_ATTACK_REJECTED: "buyer_attack_rejected",
    CONTESTED: "contested",
    MOMENTUM_WEAKENING: "momentum_weakening",
    BREAKOUT_CONFIRMED: "breakout_confirmed",
    BREAKDOWN_CONFIRMED: "breakdown_confirmed"
  },
  "the original eight Candle Battle states changed"
);

expectState(
  "buyer dominant",
  bar(30, 99.45, 100.85, 99.35, 100.72, 1100),
  history,
  states.BUYER_DOMINANT
);
expectState(
  "seller dominant",
  bar(30, 100.55, 100.65, 99.18, 99.3, 1100),
  history,
  states.SELLER_DOMINANT
);
expectState(
  "seller attack absorbed",
  bar(30, 100, 100.45, 98.45, 100.2, 1500),
  history,
  states.SELLER_ATTACK_ABSORBED
);
expectState(
  "buyer attack rejected",
  bar(30, 100, 101.7, 99.65, 99.82, 1500),
  history,
  states.BUYER_ATTACK_REJECTED
);
expectState(
  "contested",
  bar(30, 100, 100.9, 99.1, 100.08, 980),
  history,
  states.CONTESTED
);

const risingHistory = baseline(27).concat([
  bar(27, 99.2, 99.9, 99, 99.8, 1100),
  bar(28, 99.8, 100.7, 99.6, 100.6, 1100),
  bar(29, 100.6, 101.4, 100.4, 101.3, 1100)
]);
expectState(
  "momentum weakening",
  bar(30, 101.2, 101.4, 100.9, 101.3, 520),
  risingHistory,
  states.MOMENTUM_WEAKENING
);
expectState(
  "breakout confirmed",
  bar(30, 100.5, 104, 100.2, 103.8, 2200),
  history,
  states.BREAKOUT_CONFIRMED
);
expectState(
  "breakdown confirmed",
  bar(30, 99.5, 99.7, 96, 96.2, 2200),
  history,
  states.BREAKDOWN_CONFIRMED
);

const flatLevelHistory = Array.from({ length: 20 }, (_, index) => (
  bar(index, 100, 101, 99, 100, 1000)
));
const defaultCompatibleTarget = bar(30, 100.5, 104, 100.2, 103.8, 2200);
assert.deepStrictEqual(
  engine.analyzeCandle(defaultCompatibleTarget, history),
  engine.analyzeCandle(defaultCompatibleTarget, history, {
    levelTolerancePercent: engine.DEFAULT_OPTIONS.levelTolerancePercent,
    breakoutBufferPercent: engine.DEFAULT_OPTIONS.breakoutBufferPercent
  }),
  "explicit default tolerance/buffer options changed the default result"
);

const marginalBreakout = bar(20, 100, 101.08, 99.9, 101.03, 2000);
const defaultBreakoutBuffer = engine.analyzeCandle(marginalBreakout, flatLevelHistory);
const zeroBreakoutBuffer = engine.analyzeCandle(marginalBreakout, flatLevelHistory, {
  breakoutBufferPercent: 0
});
assert.strictEqual(defaultBreakoutBuffer.metrics.breakout, false, "default breakout buffer accepted a marginal break");
assert.strictEqual(zeroBreakoutBuffer.metrics.breakout, true, "zero breakout buffer did not accept a close above resistance");
assert.notStrictEqual(zeroBreakoutBuffer.state, defaultBreakoutBuffer.state, "breakout buffer option did not change classification");

const marginalBreakdown = bar(20, 100, 100.1, 98.92, 98.97, 2000);
const defaultBreakdownBuffer = engine.analyzeCandle(marginalBreakdown, flatLevelHistory);
const zeroBreakdownBuffer = engine.analyzeCandle(marginalBreakdown, flatLevelHistory, {
  breakoutBufferPercent: 0
});
assert.strictEqual(defaultBreakdownBuffer.metrics.breakdown, false, "default breakout buffer accepted a marginal breakdown");
assert.strictEqual(zeroBreakdownBuffer.metrics.breakdown, true, "zero breakout buffer did not accept a close below support");
assert.notStrictEqual(zeroBreakdownBuffer.state, defaultBreakdownBuffer.state, "breakout buffer option did not change breakdown classification");

const toleranceSensitive = bar(20, 100.3, 100.5, 99.6, 100.4, 1000);
const defaultLevelTolerance = engine.analyzeCandle(toleranceSensitive, flatLevelHistory);
const zeroLevelTolerance = engine.analyzeCandle(toleranceSensitive, flatLevelHistory, {
  levelTolerancePercent: 0
});
assert.strictEqual(defaultLevelTolerance.metrics.near_support, true, "default level tolerance lost a nearby support test");
assert.strictEqual(zeroLevelTolerance.metrics.near_support, false, "zero level tolerance still accepted a non-touching support test");
assert.notStrictEqual(zeroLevelTolerance.state, defaultLevelTolerance.state, "level tolerance option did not change classification");

const clampedNegativeOptions = engine.analyzeCandle(toleranceSensitive, flatLevelHistory, {
  levelTolerancePercent: -50,
  breakoutBufferPercent: -50
});
const explicitZeroOptions = engine.analyzeCandle(toleranceSensitive, flatLevelHistory, {
  levelTolerancePercent: 0,
  breakoutBufferPercent: 0
});
assert.deepStrictEqual(
  clampedNegativeOptions,
  explicitZeroOptions,
  "negative percentage options were not clamped to zero"
);
assert.deepStrictEqual(
  engine.analyzeCandle(toleranceSensitive, flatLevelHistory, {
    levelTolerancePercent: Number.NaN,
    breakoutBufferPercent: Number.POSITIVE_INFINITY
  }),
  defaultLevelTolerance,
  "non-finite percentage options did not fall back to defaults"
);
const highPercentageTarget = bar(20, 119, 120.5, 112, 120, 1000);
assert.deepStrictEqual(
  engine.analyzeCandle(highPercentageTarget, flatLevelHistory, {
    levelTolerancePercent: 1000,
    breakoutBufferPercent: 1000
  }),
  engine.analyzeCandle(highPercentageTarget, flatLevelHistory, {
    levelTolerancePercent: 10,
    breakoutBufferPercent: 10
  }),
  "excessive percentage options were not clamped to the supported maximum"
);

const target = bar(30, 100, 100.45, 98.45, 100.2, 1500);
const beforeFutureChange = engine.analyzeCandle(target, history);
const impossibleFuture = bar(31, 500, 700, 1, 2, 999999999);
const afterFutureChange = engine.analyzeCandle(target, [...history, impossibleFuture]);
assert.deepStrictEqual(
  {
    state: afterFutureChange.state,
    observation: afterFutureChange.observation,
    metrics: afterFutureChange.metrics,
    battle_shift: afterFutureChange.battle_shift
  },
  {
    state: beforeFutureChange.state,
    observation: beforeFutureChange.observation,
    metrics: beforeFutureChange.metrics,
    battle_shift: beforeFutureChange.battle_shift
  },
  "future data changed a historical battle result"
);

const cluster = [
  bar(30, 100.4, 100.5, 98.9, 99.05, 1500),
  bar(31, 99.05, 99.4, 98.2, 99.25, 1800),
  bar(32, 99.25, 100.5, 99.1, 100.3, 1700),
  bar(33, 100.3, 101.3, 100.2, 101.15, 1800)
];
const clusterResult = engine.analyzeCluster(cluster, history);
assert.strictEqual(clusterResult.bar_count, 4, "cluster bar count is wrong");
assert.strictEqual(clusterResult.sequence.length, 4, "cluster sequence is missing");
assert(/Bên mua|thế trận/i.test(clusterResult.label), "cluster transition was not summarized");
assert(clusterResult.confirmation?.label && clusterResult.invalidation?.label, "cluster decision levels are missing");

for (let variant = 0; variant < 5; variant += 1) {
  const scale = 1 + variant * 0.02;
  const selected = bar(30 + variant, 100, 103 * scale, 99.8, 102.8 * scale, 1800 + variant * 100);
  const result = engine.analyzeCandle(selected, history);
  assert([states.BUYER_DOMINANT, states.BREAKOUT_CONFIRMED].includes(result.state), `bullish variant ${variant} lost buyer-side classification`);
}

const SHIFT_FIELDS = [
  "available",
  "actionable",
  "status",
  "prior_side",
  "current_side",
  "lookback_bars",
  "prior_streak",
  "current_streak",
  "confidence",
  "label",
  "interpretation"
];

function buyerBar(index, open, volume = 1200) {
  return bar(index, open, open + 1.2, open - 0.15, open + 1, volume);
}

function sellerBar(index, open, volume = 1200) {
  return bar(index, open, open + 0.15, open - 1.2, open - 1, volume);
}

function weakeningBar(index, center, volume = 500) {
  return bar(index, center, center + 0.9, center - 0.9, center + 0.04, volume);
}

function withoutVolume(input) {
  const result = { ...input };
  delete result.volume;
  return result;
}

function assertShiftContract(name, shift) {
  assert(shift && typeof shift === "object", `${name}: missing battle_shift`);
  for (const field of SHIFT_FIELDS) {
    assert(Object.prototype.hasOwnProperty.call(shift, field), `${name}: battle_shift.${field} is missing`);
  }
  assert.strictEqual(typeof shift.available, "boolean", `${name}: available must be boolean`);
  assert.strictEqual(typeof shift.actionable, "boolean", `${name}: actionable must be boolean`);
  assert.strictEqual(typeof shift.status, "string", `${name}: status must be a string`);
  assert(Number.isInteger(shift.lookback_bars), `${name}: lookback_bars must be an integer`);
  assert(Number.isInteger(shift.prior_streak), `${name}: prior_streak must be an integer`);
  assert(Number.isInteger(shift.current_streak), `${name}: current_streak must be an integer`);
  assert(["low", "medium", "high"].includes(shift.confidence), `${name}: invalid confidence ${shift.confidence}`);
  assert(String(shift.label || "").trim(), `${name}: label is empty`);
  assert(String(shift.interpretation || "").trim(), `${name}: interpretation is empty`);
  assert(!/chắc chắn|sẽ đảo chiều|dự đoán/i.test(`${shift.label} ${shift.interpretation}`), `${name}: shift overstates certainty`);
}

function expectShift(name, selected, tail, expected) {
  const result = engine.analyzeCandle(selected, [...baseline(), ...tail]);
  const shift = result.battle_shift;
  assertShiftContract(name, shift);
  for (const [field, value] of Object.entries(expected)) {
    assert.deepStrictEqual(shift[field], value, `${name}: expected ${field}=${JSON.stringify(value)}, received ${JSON.stringify(shift[field])}`);
  }
  return shift;
}

const buyersHolding = expectShift(
  "buyers holding",
  buyerBar(32, 101.5),
  [buyerBar(30, 99.5), buyerBar(31, 100.5)],
  {
    available: true,
    actionable: true,
    status: "holding",
    prior_side: "buyers",
    current_side: "buyers",
    lookback_bars: 3,
    prior_streak: 2,
    current_streak: 3
  }
);
const sellersHolding = expectShift(
  "sellers holding",
  sellerBar(32, 98.5),
  [sellerBar(30, 100.5), sellerBar(31, 99.5)],
  {
    available: true,
    actionable: true,
    status: "holding",
    prior_side: "sellers",
    current_side: "sellers",
    lookback_bars: 3,
    prior_streak: 2,
    current_streak: 3
  }
);
assert.strictEqual(buyersHolding.confidence, sellersHolding.confidence, "holding confidence is not symmetric");

const buyersCounterattack = expectShift(
  "buyers counterattack after two seller candles",
  buyerBar(32, 99.5),
  [sellerBar(30, 101.5), sellerBar(31, 100.5)],
  {
    available: true,
    actionable: true,
    status: "counterattack",
    prior_side: "sellers",
    current_side: "buyers",
    lookback_bars: 3,
    prior_streak: 2,
    current_streak: 1
  }
);
const sellersCounterattack = expectShift(
  "sellers counterattack after two buyer candles",
  sellerBar(32, 101.5),
  [buyerBar(30, 99.5), buyerBar(31, 100.5)],
  {
    available: true,
    actionable: true,
    status: "counterattack",
    prior_side: "buyers",
    current_side: "sellers",
    lookback_bars: 3,
    prior_streak: 2,
    current_streak: 1
  }
);
assert.strictEqual(buyersCounterattack.confidence, sellersCounterattack.confidence, "counterattack confidence is not symmetric");

const buyersLosingGrip = expectShift(
  "buyers losing grip",
  weakeningBar(32, 102.5),
  [buyerBar(30, 100.5), buyerBar(31, 101.5)],
  {
    available: true,
    actionable: true,
    status: "losing_grip",
    prior_side: "buyers",
    current_side: "balanced",
    lookback_bars: 3,
    prior_streak: 2,
    current_streak: 0
  }
);
const sellersLosingGrip = expectShift(
  "sellers losing grip",
  weakeningBar(32, 97.5),
  [sellerBar(30, 99.5), sellerBar(31, 98.5)],
  {
    available: true,
    actionable: true,
    status: "losing_grip",
    prior_side: "sellers",
    current_side: "balanced",
    lookback_bars: 3,
    prior_streak: 2,
    current_streak: 0
  }
);
assert.strictEqual(buyersLosingGrip.confidence, sellersLosingGrip.confidence, "losing-grip confidence is not symmetric");

const mixedPrior = expectShift(
  "mixed prior sides",
  buyerBar(32, 100.5),
  [buyerBar(30, 99.5), sellerBar(31, 100.5)],
  {
    available: true,
    actionable: false,
    status: "mixed",
    current_side: "buyers",
    lookback_bars: 3
  }
);
assert(mixedPrior.prior_side === "mixed" || mixedPrior.prior_side === "balanced", "mixed prior sides were not identified");

const insufficient = engine.analyzeCandle(buyerBar(2, 100), [buyerBar(1, 99)]).battle_shift;
assertShiftContract("insufficient history", insufficient);
assert.strictEqual(insufficient.available, false, "insufficient history must be unavailable");
assert.strictEqual(insufficient.actionable, false, "insufficient history must not be actionable");
assert.strictEqual(insufficient.status, "unavailable", "insufficient history status is wrong");

const missingVolumeTail = [
  withoutVolume(sellerBar(30, 101.5)),
  withoutVolume(sellerBar(31, 100.5))
];
const missingVolume = expectShift(
  "missing volume",
  withoutVolume(buyerBar(32, 99.5)),
  missingVolumeTail,
  {
    available: true,
    actionable: true,
    status: "counterattack",
    prior_side: "sellers",
    current_side: "buyers"
  }
);
assert.notStrictEqual(missingVolume.confidence, "high", "missing volume must not produce high shift confidence");

const shiftFutureTarget = buyerBar(32, 99.5);
const shiftFutureHistory = [...baseline(), sellerBar(30, 101.5), sellerBar(31, 100.5)];
const shiftBeforeFutureMutation = engine.analyzeCandle(shiftFutureTarget, shiftFutureHistory).battle_shift;
const shiftAfterFutureMutation = engine.analyzeCandle(
  shiftFutureTarget,
  [...shiftFutureHistory, bar(33, 500, 700, 1, 2, 999999999)]
).battle_shift;
assert.deepStrictEqual(shiftAfterFutureMutation, shiftBeforeFutureMutation, "future mutation changed battle_shift");

console.log("Candle battle engine regression passed");
