const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const enginePath = path.resolve(__dirname, "..", "candle-data-engine.js");
const engine = require(enginePath);

function candle(overrides = {}) {
  return {
    symbol: "FPT",
    timeframe: "5m",
    timestamp: "2026-07-29T09:00:00+07:00",
    open: 100,
    high: 102,
    low: 99,
    close: 101,
    volume: 1000,
    ...overrides
  };
}

function tick(overrides = {}) {
  return {
    symbol: "FPT",
    price: 100,
    volume: 10,
    volume_mode: "delta",
    event_time: "2026-07-29T09:01:00+07:00",
    received_time: "2026-07-29T09:01:00.100+07:00",
    sequence: 1,
    provider: "ssi",
    transport: "websocket",
    source: "ws",
    ...overrides
  };
}

// Strict candle schema and OHLCV validation.
(function testCandleNormalization() {
  const normalized = engine.normalizeCandle(candle({
    symbol: "HOSE:fpt",
    timeframe: "5",
    timestamp: Date.parse("2026-07-29T09:00:00+07:00") / 1000,
    volume: "1,000",
    provider: "SSI",
    transport: "REST"
  }));
  assert.ok(normalized, "valid OHLCV candle should normalize");
  assert.strictEqual(normalized.schema_version, engine.CANDLE_SCHEMA_VERSION);
  assert.strictEqual(normalized.symbol, "FPT");
  assert.strictEqual(normalized.timeframe, "5m");
  assert.strictEqual(normalized.volume, 1000);
  assert.strictEqual(normalized.provenance.provider, "ssi");
  assert.strictEqual(engine.normalizeTimeframe("1M"), "1M", "monthly timeframe was not normalized");
  assert.strictEqual(engine.normalizeTimeframe("M"), "1M", "SSI monthly resolution was not normalized");
  assert.strictEqual(engine.normalizeTimeframe("1m"), "1m", "monthly support confused one minute with one month");

  const invalidHigh = engine.validateCandle(candle({ high: 100.5, close: 101 }));
  assert.strictEqual(invalidHigh.valid, false, "high below close must be invalid");
  assert.ok(invalidHigh.errors.includes("high_below_close"));
  assert.strictEqual(engine.normalizeCandle(candle({ low: 101.5 })), null, "low above open must be rejected");
  assert.strictEqual(engine.normalizeCandle(candle({ volume: -1 })), null, "negative volume must be rejected");
})();

// Parallel-array history responses fail closed when lengths disagree.
(function testOhlcvArrayMismatch() {
  const mismatch = engine.normalizeOhlcvArrays({
    t: [1785290400, 1785290700],
    o: [100],
    h: [101, 102],
    l: [99, 100],
    c: [100.5, 101.5],
    v: [1000, 1100]
  }, { symbol: "FPT", timeframe: "5m", provider: "ssi" });
  assert.deepStrictEqual(mismatch.bars, [], "strict array mismatch must return no partial bars");
  assert.strictEqual(mismatch.diagnostics.array_length_mismatch, true);
  assert.ok(mismatch.diagnostics.errors.includes("array_length_mismatch"));

  const truncated = engine.normalizeOhlcvArrays({
    t: [1785290400, 1785290700],
    o: [100],
    h: [101, 102],
    l: [99, 100],
    c: [100.5, 101.5],
    v: [1000, 1100]
  }, { symbol: "FPT", timeframe: "5m", strictLengths: false });
  assert.strictEqual(truncated.bars.length, 1, "non-strict mode may normalize the common prefix");
})();

// Series normalization sorts, deduplicates, and reports identity/value/gap issues.
(function testSeriesDiagnostics() {
  const series = engine.normalizeCandleSeries([
    candle({ timestamp: "2026-07-29T09:10:00+07:00", open: 103, high: 104, low: 102, close: 103.5 }),
    candle({
      timestamp: "2026-07-29T09:00:00+07:00",
      received_time: "2026-07-29T09:00:01+07:00"
    }),
    candle({
      timestamp: "2026-07-29T09:00:00+07:00",
      close: 101.5,
      received_time: "2026-07-29T09:00:02+07:00"
    }),
    candle({ symbol: "HPG", timestamp: "2026-07-29T09:15:00+07:00" })
  ]);
  assert.strictEqual(series.bars.length, 2);
  assert.strictEqual(series.bars[0].close, 101.5, "newest received duplicate should win");
  assert.strictEqual(series.diagnostics.duplicate_count, 1);
  assert.ok(series.diagnostics.mismatches.some((issue) => issue.type === "duplicate_value_mismatch"));
  assert.ok(series.diagnostics.mismatches.some((issue) => issue.type === "series_identity_mismatch"));
  assert.strictEqual(series.diagnostics.gap_count, 1);
  assert.deepStrictEqual(series.diagnostics.gaps[0].missing_timestamps, ["2026-07-29T02:05:00.000Z"]);
})();

// Provenance and freshness remain record-specific rather than global to a feed.
(function testProvenanceAndFreshness() {
  const provenance = engine.buildProvenance({}, {
    provider: "SSI",
    transport: "WebSocket",
    source: "WS",
    eventTime: "2026-07-29T10:00:00+07:00",
    receivedTime: "2026-07-29T10:00:01+07:00"
  });
  assert.deepStrictEqual(
    { provider: provenance.provider, transport: provenance.transport, source: provenance.source },
    { provider: "ssi", transport: "websocket", source: "ws" }
  );
  assert.strictEqual(engine.assessFreshness("2026-07-29T03:00:00Z", {
    now: "2026-07-29T03:00:20Z",
    maxAgeMs: 15000
  }).status, "stale");
})();

// WS and DOM snapshots merge coverage per symbol and select freshness independently.
(function testSnapshotMerge() {
  const now = "2026-07-29T03:00:00Z";
  const merged = engine.mergeMarketSnapshots({ ticks: [
    tick({ symbol: "FPT", price: 101, volume: null, event_time: "2026-07-29T02:59:59Z", received_time: "2026-07-29T02:59:59Z" }),
    tick({ symbol: "HPG", price: 28, event_time: "2026-07-29T02:59:20Z", received_time: "2026-07-29T02:59:20Z" }),
    tick({ symbol: "VIC", price: 50, event_time: "2026-07-29T02:59:00Z", received_time: "2026-07-29T02:59:00Z" })
  ] }, { ticks: [
    tick({ symbol: "FPT", price: 100, volume: 1000, source: "dom", transport: "dom", event_time: "2026-07-29T02:59:58Z", received_time: "2026-07-29T02:59:58Z" }),
    tick({ symbol: "HPG", price: 29, source: "dom", transport: "dom", event_time: "2026-07-29T02:59:58Z", received_time: "2026-07-29T02:59:58Z" }),
    tick({ symbol: "MWG", price: 60, source: "dom", transport: "dom", event_time: "2026-07-29T02:59:57Z", received_time: "2026-07-29T02:59:57Z" })
  ] }, { now, wsMaxAgeMs: 5000, domMaxAgeMs: 10000 });

  assert.deepStrictEqual(merged.ticks.map((item) => item.symbol), ["FPT", "HPG", "MWG", "VIC"]);
  assert.strictEqual(merged.by_symbol.FPT.source, "ws", "newer FPT WS tick should provide price");
  assert.strictEqual(merged.by_symbol.FPT.volume, 1000, "older DOM record may fill a missing field");
  assert.strictEqual(merged.by_symbol.FPT.field_sources.volume, "dom");
  assert.strictEqual(merged.by_symbol.HPG.source, "dom", "fresh HPG DOM tick should beat stale WS tick");
  assert.strictEqual(merged.by_symbol.MWG.source, "dom", "DOM-only symbol must not be dropped");
  assert.strictEqual(merged.by_symbol.VIC.freshness.status, "stale");
  assert.deepStrictEqual(merged.diagnostics.stale_symbols, ["VIC"]);
})();

// Time buckets use Vietnamese wall time and do not bridge the lunch break.
(function testVietnamSessionBuckets() {
  const morning = engine.getCandleBucket("2026-07-29T11:29:59+07:00", "5m");
  assert.strictEqual(morning.start_time, "2026-07-29T04:25:00.000Z");
  assert.strictEqual(morning.end_time, "2026-07-29T04:30:00.000Z");
  assert.strictEqual(morning.session, "morning");
  assert.strictEqual(engine.getCandleBucket("2026-07-29T11:45:00+07:00", "5m"), null);

  const afternoon = engine.getCandleBucket("2026-07-29T13:00:00+07:00", "5m");
  assert.strictEqual(afternoon.start_time, "2026-07-29T06:00:00.000Z");
  assert.strictEqual(afternoon.session, "afternoon");

  const shortMorningBucket = engine.getCandleBucket("2026-07-29T11:20:00+07:00", "60m");
  assert.strictEqual(shortMorningBucket.start_time, "2026-07-29T04:00:00.000Z");
  assert.strictEqual(shortMorningBucket.end_time, "2026-07-29T04:30:00.000Z");
  assert.strictEqual(shortMorningBucket.is_short_session_bucket, true);
  assert.strictEqual(
    engine.getNextBucketStart("2026-07-29T11:25:00+07:00", "5m"),
    "2026-07-29T06:00:00.000Z",
    "the next bucket after morning close must start at 13:00 local"
  );

  const monthly = engine.getCandleBucket("2026-07-15T10:00:00+07:00", "1M");
  assert.strictEqual(monthly.start_time, "2026-06-30T17:00:00.000Z");
  assert.strictEqual(monthly.end_time, "2026-07-31T17:00:00.000Z");
  assert.strictEqual(monthly.session, "month");
  assert.strictEqual(engine.getNextBucketStart("2026-07-15T10:00:00+07:00", "1M"), monthly.end_time);
})();

// Tick normalization preserves exchange/receipt clocks and a comparable sequence.
(function testTickNormalization() {
  const normalized = engine.normalizeTick(tick({
    symbol: "hose:fpt",
    price: "101.5",
    sequence: "42"
  }));
  assert.strictEqual(normalized.symbol, "FPT");
  assert.strictEqual(normalized.price, 101.5);
  assert.strictEqual(normalized.sequence, 42);
  assert.ok(normalized.received_time_ms > normalized.event_time_ms);
  assert.strictEqual(normalized.volume_mode, engine.VOLUME_MODE.DELTA);
})();

// Out-of-order ticks can improve the true open/extremes but cannot replace a newer close.
(function testOutOfOrderAggregation() {
  const aggregator = engine.createTickToCandleAggregator({ timeframe: "5m", volumeMode: "delta" });
  assert.strictEqual(aggregator.ingestTick(tick({
    price: 100,
    volume: 10,
    event_time: "2026-07-29T09:01:00+07:00",
    received_time: "2026-07-29T09:01:01+07:00",
    sequence: 2
  })).accepted, true);
  const outOfOrder = aggregator.ingestTick(tick({
    price: 99,
    volume: 7,
    event_time: "2026-07-29T09:00:30+07:00",
    received_time: "2026-07-29T09:01:02+07:00",
    sequence: 1
  }));
  assert.strictEqual(outOfOrder.reason, "out_of_order_merged");
  let first = aggregator.getCandles()[0];
  assert.strictEqual(first.open, 99);
  assert.strictEqual(first.close, 100);
  assert.strictEqual(first.low, 99);
  assert.strictEqual(first.volume, 10, "late delta volume must not be double-counted");
  assert.ok(first.quality_flags.includes("out_of_order_tick_merged"));
  assert.strictEqual(aggregator.getDiagnostics().out_of_order_ticks, 1);

  aggregator.ingestTick(tick({
    price: 101,
    volume: 5,
    event_time: "2026-07-29T09:05:00+07:00",
    received_time: "2026-07-29T09:05:00.100+07:00",
    sequence: 3
  }));
  first = aggregator.getCandles()[0];
  assert.strictEqual(first.is_final, true, "opening a later bucket must finalize the prior candle");
  assert.strictEqual(aggregator.getCandles()[1].is_final, false);
})();

// Cumulative volume uses increments, records resets, while delta volume sums directly.
(function testVolumeModes() {
  const cumulative = engine.createTickToCandleAggregator({ timeframe: "5m", volumeMode: "cumulative" });
  cumulative.ingestTick(tick({ volume: 100, volume_mode: "cumulative", sequence: 1 }));
  cumulative.ingestTick(tick({
    volume: 150,
    volume_mode: "cumulative",
    event_time: "2026-07-29T09:02:00+07:00",
    received_time: "2026-07-29T09:02:00.100+07:00",
    sequence: 2
  }));
  cumulative.ingestTick(tick({
    volume: 20,
    volume_mode: "cumulative",
    event_time: "2026-07-29T09:03:00+07:00",
    received_time: "2026-07-29T09:03:00.100+07:00",
    sequence: 3
  }));
  const cumulativeCandle = cumulative.getCandles()[0];
  assert.strictEqual(cumulativeCandle.volume, 170, "100 + (150-100) + reset 20");
  assert.ok(cumulativeCandle.quality_flags.includes("cumulative_volume_reset"));
  assert.strictEqual(cumulative.getDiagnostics().volume_resets, 1);

  const delta = engine.createTickToCandleAggregator({ timeframe: "5m", volumeMode: "delta" });
  delta.ingestTick(tick({ volume: 10, sequence: 1 }));
  delta.ingestTick(tick({
    volume: 15,
    event_time: "2026-07-29T09:02:00+07:00",
    received_time: "2026-07-29T09:02:00.100+07:00",
    sequence: 2
  }));
  assert.strictEqual(delta.getCandles()[0].volume, 25);
})();

// Aggregators retain a bounded per-symbol window and age out old finalized candles.
(function testAggregatorRetention() {
  const bounded = engine.createTickToCandleAggregator({
    timeframe: "1m",
    sessionAware: false,
    volumeMode: "delta",
    maxCandlesPerSymbol: 3,
    retentionMs: 60 * 60 * 1000
  });
  for (let index = 0; index < 6; index += 1) {
    const timestamp = new Date(Date.parse("2026-07-29T00:00:00.000Z") + index * 60000).toISOString();
    bounded.ingestTick(tick({
      event_time: timestamp,
      received_time: timestamp,
      sequence: index + 1,
      price: 100 + index
    }));
  }
  bounded.ingestTick(tick({
    symbol: "HPG",
    event_time: "2026-07-29T00:05:00.000Z",
    received_time: "2026-07-29T00:05:00.000Z",
    sequence: 1,
    price: 30
  }));
  const retainedFpt = bounded.getCandles({ symbol: "FPT" });
  assert.strictEqual(retainedFpt.length, 3, "per-symbol candle retention exceeded its cap");
  assert.strictEqual(retainedFpt[0].timestamp, "2026-07-29T00:03:00.000Z");
  assert.strictEqual(bounded.getCandles({ symbol: "HPG" }).length, 1, "symbol index lost another ticker");
  assert.strictEqual(bounded.getDiagnostics().pruned_candles, 3);
  assert.strictEqual(bounded.getDiagnostics().retained_candles, 4);

  const ageBounded = engine.createTickToCandleAggregator({
    timeframe: "1m",
    sessionAware: false,
    volumeMode: "delta",
    maxCandlesPerSymbol: 100,
    retentionMs: 2 * 60000
  });
  [0, 1, 2, 5].forEach((minute, index) => {
    const timestamp = new Date(Date.parse("2026-07-29T00:00:00.000Z") + minute * 60000).toISOString();
    ageBounded.ingestTick(tick({
      event_time: timestamp,
      received_time: timestamp,
      sequence: index + 1,
      price: 100 + index
    }));
  });
  assert.deepStrictEqual(
    ageBounded.getCandles({ symbol: "FPT" }).map((bar) => bar.timestamp),
    ["2026-07-29T00:05:00.000Z"],
    "time retention kept candles older than the configured window"
  );
})();

// REST reconciliation exposes exact field deltas and configurable tolerances.
(function testReconciliation() {
  const rest = candle({ close: 101, volume: 1000 });
  const built = candle({ close: 101.02, volume: 990 });
  const strict = engine.reconcileCandles(rest, built);
  assert.strictEqual(strict.status, "mismatch");
  assert.deepStrictEqual(strict.mismatched_fields, ["close", "volume"]);
  assert.ok(strict.quality_flags.includes("rest_built_close_mismatch"));

  const tolerant = engine.reconcileCandles(rest, built, {
    priceAbsoluteTolerance: 0.05,
    volumeAbsoluteTolerance: 10
  });
  assert.strictEqual(tolerant.status, "matched");
  assert.strictEqual(tolerant.differences.close.within_tolerance, true);
})();

// The same artifact must expose a browser global without CommonJS.
(function testBrowserGlobalExport() {
  const source = fs.readFileSync(enginePath, "utf8");
  const context = vm.createContext({ Intl, Date, Map, Set, Object, Array, Number, String, Math, RegExp });
  vm.runInContext(source, context, { filename: "candle-data-engine.js" });
  assert.ok(context.FinPilotCandleDataEngine, "browser global export is missing");
  assert.strictEqual(typeof context.FinPilotCandleDataEngine.normalizeCandle, "function");
})();

console.log("candle-data-engine-regression: all assertions passed");
