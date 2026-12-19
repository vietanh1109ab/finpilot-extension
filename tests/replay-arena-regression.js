const assert = require("assert");
const engine = require("../replay-arena-engine.js");

function buildBars(count, startPrice = 100, step = 0) {
  const start = Date.parse("2026-01-02T00:00:00.000Z");
  return Array.from({ length: count }, (_, index) => {
    const base = startPrice + (step * index);
    return {
      timestamp: new Date(start + (index * 86400000)).toISOString(),
      open: base,
      high: base + 2,
      low: base - 2,
      close: base + 0.5,
      volume: 1000 + index
    };
  });
}

function setBar(bars, index, values) {
  bars[index] = { ...bars[index], ...values };
  return bars;
}

function finish(session) {
  let guard = 0;
  while (session.status === engine.STATUS.IN_TRADE) {
    engine.advanceReplay(session);
    guard += 1;
    assert.ok(guard <= 100, "replay must eventually resolve");
  }
  return session;
}

// Normalization rejects malformed OHLC, sorts, and deduplicates equal instants.
(function testNormalizeBars() {
  const raw = [
    { timestamp: "2026-01-03T00:00:00.000Z", open: 10, high: 11, low: 9, close: 10.5 },
    { timestamp: "2026-01-02T07:00:00+07:00", open: 10, high: 11, low: 9, close: 10.5 },
    { timestamp: "2026-01-02T00:00:00.000Z", open: 99, high: 100, low: 98, close: 99 },
    { timestamp: "invalid", open: 10, high: 11, low: 9, close: 10 },
    { timestamp: "2026-01-04T00:00:00.000Z", open: 10, high: 5, low: 9, close: 10.5 },
    null
  ];
  const bars = engine.normalizeBars(raw);
  assert.strictEqual(bars.length, 2, "only two valid, unique instants should remain");
  assert.strictEqual(bars[0].timestamp, "2026-01-02T07:00:00+07:00");
  assert.strictEqual(bars[0].open, 10, "the first duplicate occurrence must win");
})();

// Session creation validates inputs and establishes deterministic v2 defaults.
(function testCreateSession() {
  assert.throws(
    () => engine.createReplaySession({ symbol: "FPT", bars: buildBars(4) }),
    /quá ngắn/
  );
  assert.throws(
    () => engine.createReplaySession({ symbol: "bad!", bars: buildBars(40) }),
    /ba chữ cái/
  );

  const options = {
    symbol: "HOSE:fpt",
    bars: buildBars(40),
    seed: 7,
    source: "ssi_history",
    provenance: { request_id: "history-7", provider: "SSI" },
    transactionCosts: { feeBps: 10, slippageBps: 5 }
  };
  const a = engine.createReplaySession(options);
  const b = engine.createReplaySession(options);
  assert.strictEqual(a.schema_version, engine.SESSION_SCHEMA_VERSION);
  assert.strictEqual(a.engine_version, engine.ENGINE_VERSION);
  assert.strictEqual(a.symbol, "FPT");
  assert.strictEqual(a.entry_mode, engine.ENTRY_MODE.NEXT_OPEN);
  assert.strictEqual(a.both_hit_policy, engine.BOTH_HIT_POLICY.CONSERVATIVE);
  assert.strictEqual(a.visible_count, b.visible_count, "same seed must select the same scenario");
  assert.strictEqual(a.source, "ssi_history");
  assert.deepStrictEqual(a.provenance, { provider: "SSI", request_id: "history-7" });
  assert.deepStrictEqual(a.transaction_costs, {
    fee_bps_per_side: 10,
    slippage_bps_per_side: 5
  });
  assert.ok(a.visible_count >= engine.MIN_VISIBLE_BARS);
  assert.ok(a.visible_count <= a.bars.length - engine.MIN_FUTURE_BARS);
})();

// The default next-open mode must not peek at or fill from a hidden future bar.
(function testNoFutureDataBeforeAdvance() {
  const bars = buildBars(40);
  setBar(bars, 10, { open: 321, high: 325, low: 319, close: 324 });
  const session = engine.createReplaySession({ symbol: "FPT", bars, visibleCount: 10 });
  const decisionBar = engine.getDecisionBar(session);
  engine.submitDecision(session, { direction: "long", invalidationPrice: 90, targetPrice: 400 });

  assert.strictEqual(engine.getVisibleBars(session).length, 10);
  assert.strictEqual(engine.getDecisionBar(session), decisionBar, "decision bar must remain fixed after submission");
  assert.strictEqual(session.trade.entry_pending, true);
  assert.strictEqual(session.trade.entry_price, null, "hidden next open must not be read during decision submission");
  assert.strictEqual(session.decision.entry_price, null);
  assert.strictEqual(session.replay_record, null, "no result record exists before resolution");

  engine.advanceReplay(session);
  assert.strictEqual(session.trade.entry_price, 321, "entry fills only when the next bar is revealed");
  assert.strictEqual(session.trade.entry_bar_index, 10);
})();

// A long setup resolves immediately when the newly revealed bar reaches target.
(function testTargetHit() {
  const bars = buildBars(40);
  setBar(bars, 9, { open: 99, high: 101, low: 98, close: 100 });
  setBar(bars, 10, { open: 101, high: 111, low: 99, close: 109 });
  const session = engine.createReplaySession({ symbol: "FPT", bars, visibleCount: 10 });
  engine.submitDecision(session, {
    direction: "long",
    invalidationPrice: 95,
    targetPrice: 110
  });

  const revealed = engine.advanceReplay(session);
  assert.strictEqual(revealed.timestamp, bars[10].timestamp);
  assert.strictEqual(session.status, engine.STATUS.RESOLVED);
  assert.strictEqual(session.trade.outcome, engine.OUTCOME.TARGET_HIT);
  assert.strictEqual(session.trade.entry_price, 101);
  assert.strictEqual(session.trade.exit_price, 110);
  assert.strictEqual(session.trade.bars_held, 1);
  assert.ok(session.score.total >= 70, "planned target hit should score as a strong result");
})();

// Stop orders are executable outcomes, including adverse gaps through the stop.
(function testStopHitWithGap() {
  const bars = buildBars(40);
  setBar(bars, 9, { open: 99, high: 101, low: 98, close: 100 });
  setBar(bars, 10, { open: 93, high: 97, low: 92, close: 94 });
  const session = engine.createReplaySession({ symbol: "FPT", bars, visibleCount: 10 });
  engine.submitDecision(session, {
    direction: "long",
    invalidationPrice: 95,
    targetPrice: 110
  });
  engine.advanceReplay(session);

  assert.strictEqual(session.trade.outcome, engine.OUTCOME.STOP_HIT);
  assert.strictEqual(session.trade.entry_price, 93);
  assert.strictEqual(session.trade.exit_price, 93, "gap stop uses the worse opening execution");
  assert.strictEqual(session.trade.gross_return_pct, 0, "entry-bar stop gap cannot invent a loss before entry");
  assert.strictEqual(session.score.mfe_pct, 0, "unseen intrabar path after an open exit is excluded");
  assert.strictEqual(session.score.mae_pct, 0, "unseen intrabar path after an open exit is excluded");

  setBar(bars, 10, { open: 93, high: 111, low: 92, close: 108 });
  const optimistic = engine.createReplaySession({
    symbol: "FPT",
    bars,
    visibleCount: 10,
    bothHitPolicy: "optimistic"
  });
  engine.submitDecision(optimistic, {
    direction: "long",
    invalidationPrice: 95,
    targetPrice: 110
  });
  engine.advanceReplay(optimistic);
  assert.strictEqual(
    optimistic.trade.outcome,
    engine.OUTCOME.STOP_HIT,
    "an opening stop gap must override optimistic intrabar policy"
  );
  assert.strictEqual(optimistic.trade.exit_price, 93);
  assert.ok(optimistic.score.result_return_pct <= 0, "opening stop gap must never create fake profit");
})();

// A target crossed before the next-open fill resolves at open with no fake gain.
(function testTargetGapOnEntry() {
  const bars = buildBars(40);
  setBar(bars, 9, { open: 99, high: 101, low: 98, close: 100 });
  setBar(bars, 10, { open: 112, high: 115, low: 111, close: 114 });
  const session = engine.createReplaySession({ symbol: "FPT", bars, visibleCount: 10 });
  engine.submitDecision(session, {
    direction: "long",
    invalidationPrice: 95,
    targetPrice: 110
  });
  engine.advanceReplay(session);
  assert.strictEqual(session.trade.outcome, engine.OUTCOME.TARGET_HIT);
  assert.strictEqual(session.trade.entry_price, 112);
  assert.strictEqual(session.trade.exit_price, 112);
  assert.strictEqual(session.trade.gross_return_pct, 0);
  assert.strictEqual(session.score.mfe_pct, 0);
  assert.strictEqual(session.score.mae_pct, 0);
})();

// Conservative is the default when OHLC cannot reveal which level hit first.
(function testBothHitPolicies() {
  const bars = buildBars(40);
  setBar(bars, 9, { open: 99, high: 101, low: 98, close: 100 });
  setBar(bars, 10, { open: 100, high: 111, low: 94, close: 105 });

  const conservative = engine.createReplaySession({ symbol: "FPT", bars, visibleCount: 10 });
  engine.submitDecision(conservative, {
    direction: "long",
    invalidationPrice: 95,
    targetPrice: 110
  });
  engine.advanceReplay(conservative);
  assert.strictEqual(conservative.trade.outcome, engine.OUTCOME.STOP_HIT);
  assert.strictEqual(conservative.trade.exit_price, 95);

  const optimistic = engine.createReplaySession({
    symbol: "FPT",
    bars,
    visibleCount: 10,
    bothHitPolicy: "optimistic"
  });
  engine.submitDecision(optimistic, {
    direction: "long",
    invalidationPrice: 95,
    targetPrice: 110
  });
  engine.advanceReplay(optimistic);
  assert.strictEqual(optimistic.trade.outcome, engine.OUTCOME.TARGET_HIT);
  assert.strictEqual(optimistic.trade.exit_price, 110);
})();

// Short levels use the inverse trigger and validation directions.
(function testShortTarget() {
  const bars = buildBars(40);
  setBar(bars, 9, { open: 99, high: 101, low: 98, close: 100 });
  setBar(bars, 10, { open: 99, high: 101, low: 89, close: 91 });
  const session = engine.createReplaySession({ symbol: "FPT", bars, visibleCount: 10 });
  engine.submitDecision(session, {
    direction: "short",
    invalidationPrice: 105,
    targetPrice: 90
  });
  engine.advanceReplay(session);
  assert.strictEqual(session.trade.outcome, engine.OUTCOME.TARGET_HIT);
  assert.ok(session.trade.mfe_pct > 0);
  assert.ok(session.score.result_return_pct > 0);
})();

// decision_close preserves the v1 entry behavior for old callers.
(function testDecisionCloseCompatibility() {
  const bars = buildBars(40, 100, 1);
  const session = engine.createReplaySession({
    symbol: "FPT",
    bars,
    visibleCount: 10,
    maxHoldBars: 6,
    entryMode: "decision_close"
  });
  const decisionBar = engine.getDecisionBar(session);
  engine.submitDecision(session, { direction: "long", invalidationSet: true });

  assert.strictEqual(session.status, engine.STATUS.IN_TRADE);
  assert.strictEqual(session.trade.entry_pending, false);
  assert.strictEqual(session.trade.entry_price, decisionBar.close);
  assert.strictEqual(session.decision.entry_timestamp, decisionBar.timestamp);
  finish(session);
  assert.strictEqual(session.trade.outcome, engine.OUTCOME.TIMED_OUT);
  assert.strictEqual(session.trade.bars_held, 6);
  assert.strictEqual(session.score.breakdown.set_invalidation, 15);
})();

// A user can exit at a visible price before max hold; pending entries cannot exit.
(function testEarlyExit() {
  const bars = buildBars(40);
  setBar(bars, 9, { open: 99, high: 102, low: 98, close: 100 });
  const pending = engine.createReplaySession({ symbol: "FPT", bars, visibleCount: 10 });
  engine.submitDecision(pending, { direction: "long" });
  assert.throws(() => engine.exitTrade(pending), /chưa được thực hiện/);

  const session = engine.createReplaySession({
    symbol: "FPT",
    bars,
    visibleCount: 10,
    entryMode: "decision_close"
  });
  engine.submitDecision(session, { direction: "long", invalidationPrice: 95 });
  engine.advanceReplay(session);
  engine.exitTrade(session, { price: 101 });
  assert.strictEqual(session.status, engine.STATUS.RESOLVED);
  assert.strictEqual(session.trade.outcome, engine.OUTCOME.MANUAL_EXIT);
  assert.strictEqual(session.trade.exit_price, 101);
  assert.strictEqual(session.trade.bars_held, 1);
  assert.strictEqual(engine.advanceReplay(session), null);
})();

// Skip is a valid low-score decision and never receives invalidation credit.
(function testSkipNoInvalidationReward() {
  const session = engine.createReplaySession({ symbol: "FPT", bars: buildBars(40), visibleCount: 12 });
  engine.submitDecision(session, {
    direction: "skip",
    invalidationSet: true,
    invalidationPrice: 1,
    targetPrice: 999
  });
  assert.strictEqual(session.status, engine.STATUS.RESOLVED);
  assert.strictEqual(session.trade, null);
  assert.strictEqual(session.score.outcome, engine.OUTCOME.SKIPPED);
  assert.strictEqual(session.score.total, 35);
  assert.strictEqual(session.score.breakdown.set_invalidation, 0);
  assert.strictEqual(session.decision.invalidation_set, false);
  assert.strictEqual(session.replay_record.outcome, engine.OUTCOME.SKIPPED);
})();

// Stop and target prices must be finite, positive, and directionally valid.
(function testInvalidationValidation() {
  const makeSession = () => engine.createReplaySession({
    symbol: "FPT",
    bars: buildBars(40),
    visibleCount: 10
  });
  const close = engine.getDecisionBar(makeSession()).close;
  assert.throws(
    () => engine.submitDecision(makeSession(), { direction: "long", invalidationPrice: close }),
    /Long phải thấp hơn/
  );
  assert.throws(
    () => engine.submitDecision(makeSession(), { direction: "long", targetPrice: close }),
    /Long phải cao hơn/
  );
  assert.throws(
    () => engine.submitDecision(makeSession(), { direction: "short", invalidationPrice: close }),
    /Short phải cao hơn/
  );
  assert.throws(
    () => engine.submitDecision(makeSession(), { direction: "short", targetPrice: close }),
    /Short phải thấp hơn/
  );
  assert.throws(
    () => engine.submitDecision(makeSession(), { direction: "long", invalidationPrice: -1 }),
    /số dương hợp lệ/
  );
})();

// Fees and slippage reduce net return without changing raw market return.
(function testTransactionCosts() {
  const bars = buildBars(40);
  setBar(bars, 9, { open: 99, high: 102, low: 98, close: 100 });
  const free = engine.createReplaySession({
    symbol: "FPT",
    bars,
    visibleCount: 10,
    entryMode: "decision_close"
  });
  engine.submitDecision(free, { direction: "long" });
  engine.exitTrade(free, { price: 100 });

  const paid = engine.createReplaySession({
    symbol: "FPT",
    bars,
    visibleCount: 10,
    entryMode: "decision_close",
    transactionCosts: { feeBpsPerSide: 10, slippageBpsPerSide: 5 }
  });
  engine.submitDecision(paid, { direction: "long" });
  engine.exitTrade(paid, { price: 100 });

  assert.strictEqual(free.trade.gross_return_pct, 0);
  assert.strictEqual(free.trade.net_return_pct, 0);
  assert.strictEqual(paid.trade.gross_return_pct, 0);
  assert.ok(paid.trade.net_return_pct < -0.29 && paid.trade.net_return_pct > -0.31);
  assert.ok(paid.score.transaction_cost_pct > 0.29);
  assert.ok(paid.score.result_return_pct < free.score.result_return_pct);
})();

// Replay records are complete, deterministic, serializable, and provenance-aware.
(function testDeterministicReplayRecord() {
  const bars = buildBars(40);
  setBar(bars, 9, { open: 99, high: 101, low: 98, close: 100 });
  setBar(bars, 10, { open: 101, high: 111, low: 99, close: 109 });
  const options = {
    symbol: "FPT",
    timeframe: "1D",
    bars,
    visibleCount: 10,
    seed: 12345,
    source: "ssi_history",
    provenance: { endpoint: "/statistics/charts/history", provider: "SSI", resolution: "D" }
  };
  const run = () => {
    const session = engine.createReplaySession(options);
    engine.submitDecision(session, {
      direction: "long",
      invalidationPrice: 95,
      targetPrice: 110
    });
    engine.advanceReplay(session);
    return engine.getReplayRecord(session);
  };
  const first = run();
  const second = run();

  assert.deepStrictEqual(first, second, "same scenario and decision must produce the same record");
  assert.strictEqual(first.schema_version, engine.RECORD_SCHEMA_VERSION);
  assert.strictEqual(first.engine_version, engine.ENGINE_VERSION);
  assert.strictEqual(first.seed, 12345);
  assert.strictEqual(first.decision_date, bars[9].timestamp);
  assert.strictEqual(first.direction, "long");
  assert.strictEqual(first.entry_price, 101);
  assert.strictEqual(first.invalidation_price, 95);
  assert.strictEqual(first.target_price, 110);
  assert.strictEqual(first.outcome, engine.OUTCOME.TARGET_HIT);
  assert.strictEqual(first.source, "ssi_history");
  assert.deepStrictEqual(first.provenance, {
    endpoint: "/statistics/charts/history",
    provider: "SSI",
    resolution: "D"
  });
  assert.ok(Number.isFinite(first.mfe_pct));
  assert.ok(Number.isFinite(first.mae_pct));
  assert.ok(!Object.prototype.hasOwnProperty.call(first, "generated_at"), "record must not depend on wall-clock time");
  assert.doesNotThrow(() => JSON.stringify(first));
})();

// Legacy guards and direct resolver remain available to v1-style callers.
(function testBackwardCompatibleGuardsAndResolver() {
  const bars = buildBars(40);
  const session = engine.createReplaySession({
    symbol: "FPT",
    bars,
    visibleCount: 12,
    entryMode: engine.ENTRY_MODE.DECISION_CLOSE
  });
  engine.submitDecision(session, { direction: "long", invalidationSet: true });
  assert.throws(
    () => engine.submitDecision(session, { direction: "long" }),
    /không ở trạng thái chờ quyết định/
  );
  engine.resolveTrade(session, engine.OUTCOME.TIMED_OUT);
  assert.strictEqual(session.status, engine.STATUS.RESOLVED);
  assert.strictEqual(session.score.outcome, engine.OUTCOME.TIMED_OUT);
  assert.ok(session.replay_record);

  const invalidDirection = engine.createReplaySession({ symbol: "FPT", bars });
  assert.throws(
    () => engine.submitDecision(invalidDirection, { direction: "up" }),
    /Hướng quyết định không hợp lệ/
  );
  assert.throws(
    () => engine.createReplaySession({ symbol: "FPT", bars, entryMode: "tomorrow_close" }),
    /Chế độ khớp lệnh luyện tập không hợp lệ/
  );
  assert.throws(
    () => engine.createReplaySession({ symbol: "FPT", bars, bothHitPolicy: "random" }),
    /Chính sách xử lý nến chạm cả stop và target không hợp lệ/
  );
})();

console.log("replay-arena-regression: all assertions passed");
