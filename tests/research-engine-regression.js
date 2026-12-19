const assert = require('assert');
const path = require('path');

const researchEngine = require(path.join(__dirname, '..', 'research-engine.js'));
const setupPlanEngine = require(path.join(__dirname, '..', 'setup-plan-engine.js'));
const setupReviewEngine = require(path.join(__dirname, '..', 'setup-review-engine.js'));

function buildSyntheticBars(count, options = {}) {
  const baseMs = options.baseMs || Date.parse('2026-01-01T00:00:00.000Z');
  const stepMs = options.stepMs || 3600 * 1000;
  const startPrice = options.startPrice || 100;
  const bars = [];

  for (let i = 0; i < count; i += 1) {
    const wave = Math.sin(i * 0.4) * 2 + i * 0.15;
    const open = Number((startPrice + wave).toFixed(4));
    const close = Number((open + (i % 2 === 0 ? 0.8 : -0.5)).toFixed(4));
    const high = Number((Math.max(open, close) + 0.6).toFixed(4));
    const low = Number((Math.min(open, close) - 0.5).toFixed(4));
    const volume = options.omitVolume ? null : 1000 + (i % 7) * 150;

    bars.push({
      timestamp: new Date(baseMs + i * stepMs).toISOString(),
      open,
      high,
      low,
      close,
      volume
    });
  }
  return bars;
}

function testUmdExports() {
  assert.ok(researchEngine, 'module.exports must be defined');
  assert.strictEqual(
    globalThis.FinPilotResearchEngine,
    researchEngine,
    'globalThis.FinPilotResearchEngine must match module.exports'
  );
  ['normalizeBars', 'analyzeWindow', 'findAnalogs', 'buildCoachReport', 'compareExits'].forEach((fnName) => {
    assert.strictEqual(typeof researchEngine[fnName], 'function', `${fnName} must be an exported function`);
  });
}

function testNormalizeBars() {
  const rawBars = [
    // Out-of-order valid bar with Unix seconds via candle-engine `start_time`
    { start_time: 1704070800, open: 102, high: 105, low: 101, close: 104, volume: 2500 },
    // Earliest valid bar with ISO string and null volume (must preserve null, not fabricate 0)
    { timestamp: '2024-01-01T00:00:00.000Z', open: 100, high: 103, low: 99, close: 102, volume: null },
    // Duplicate timestamp of earliest bar (must be deduplicated, keeping first valid occurrence)
    { timestamp: 1704067200000, open: 999, high: 1000, low: 998, close: 999, volume: 9999 },
    // Valid bar with Date instance and missing volume (must become null)
    { time: new Date('2024-01-01T02:00:00.000Z'), o: '104', h: '106', l: '103', c: '105.5' },
    // Malformed geometry: high < open
    { timestamp: '2024-01-01T03:00:00.000Z', open: 105, high: 104, low: 100, close: 102, volume: 1000 },
    // Malformed geometry: low > close
    { timestamp: '2024-01-01T04:00:00.000Z', open: 105, high: 108, low: 103, close: 101, volume: 1000 },
    // Non-positive prices (zero / negative)
    { timestamp: '2024-01-01T05:00:00.000Z', open: 0, high: 10, low: 0, close: 5, volume: 100 },
    { timestamp: '2024-01-01T06:00:00.000Z', open: 10, high: 12, low: -1, close: 11, volume: 100 },
    // Malformed negative volume (must reject bar, not fabricate)
    { timestamp: '2024-01-01T07:00:00.000Z', open: 105, high: 108, low: 103, close: 106, volume: -50 },
    // Malformed NaN / boolean / missing timestamp
    { timestamp: 'invalid-date', open: 105, high: 108, low: 103, close: 106, volume: 100 },
    { timestamp: '2024-01-01T08:00:00.000Z', open: true, high: 108, low: 103, close: 106, volume: 100 },
    null,
    'bad-item'
  ];

  const normalized = researchEngine.normalizeBars(rawBars);
  assert.strictEqual(normalized.length, 3, 'Must keep only the 3 valid unique bars');

  assert.strictEqual(normalized[0].timestamp, '2024-01-01T00:00:00.000Z');
  assert.strictEqual(normalized[0].open, 100);
  assert.strictEqual(normalized[0].volume, null, 'Missing/null volume must remain null');

  assert.strictEqual(normalized[1].timestamp, '2024-01-01T01:00:00.000Z');
  assert.strictEqual(normalized[1].close, 104);
  assert.strictEqual(normalized[1].volume, 2500);

  assert.strictEqual(normalized[2].timestamp, '2024-01-01T02:00:00.000Z');
  assert.strictEqual(normalized[2].close, 105.5);
  assert.strictEqual(normalized[2].volume, null);

  assert.deepStrictEqual(researchEngine.normalizeBars(null), []);
  assert.deepStrictEqual(researchEngine.normalizeBars([]), []);
}

function testAnalyzeWindow() {
  const bars = [
    { timestamp: '2026-01-01T00:00:00.000Z', open: 100, high: 102, low: 98, close: 101, volume: 1000 },
    { timestamp: '2026-01-01T01:00:00.000Z', open: 101, high: 104, low: 100, close: 103, volume: 1000 },
    { timestamp: '2026-01-01T02:00:00.000Z', open: 103, high: 112, low: 102, close: 111, volume: 3000 },
    { timestamp: '2026-01-01T03:00:00.000Z', open: 111, high: 113, low: 108, close: 109, volume: 1200 },
    // Future extreme bar outside selected [0..3] window
    { timestamp: '2026-01-01T04:00:00.000Z', open: 109, high: 250, low: 40, close: 200, volume: 99000 }
  ];

  // Reject windows smaller than 3 bars
  assert.strictEqual(researchEngine.analyzeWindow(bars.slice(0, 2), 0, 1), null);
  assert.strictEqual(researchEngine.analyzeWindow(bars, 1, 2), null);
  assert.strictEqual(researchEngine.analyzeWindow(bars, 3, 1), null);

  // Analyze window [0..3] and verify zero future leakage from index 4
  const reportA = researchEngine.analyzeWindow(bars, 0, 3);
  const mutatedFutureBars = bars.map((b, idx) =>
    idx === 4 ? { ...b, high: 9999, low: 1, close: 5000, volume: 1000000 } : { ...b }
  );
  const reportB = researchEngine.analyzeWindow(mutatedFutureBars, 0, 3);
  assert.deepStrictEqual(reportA, reportB, 'analyzeWindow must be strictly deterministic and ignore future bars outside selection');

  assert.strictEqual(reportA.bars.length, 4);
  assert.strictEqual(reportA.support, 98, 'support must be min low in selection');
  assert.strictEqual(reportA.resistance, 113, 'resistance must be max high in selection');
  assert.ok(Array.isArray(reportA.evidence) && reportA.evidence.length >= 1);

  const meaningful = reportA.evidence.find((item) => item.kind === 'meaningful_candle');
  assert.ok(meaningful, 'evidence must include meaningful_candle');
  assert.strictEqual(meaningful.timestamp, '2026-01-01T02:00:00.000Z');
  assert.strictEqual(meaningful.price, 111);
  assert.strictEqual(meaningful.relativeVolume, 3, 'bar[2] volume 3000 vs prior selection [1000, 1000] must equal 3x');
  assert.ok(meaningful.label.includes('3x'), 'evidence label must report relative volume vs prior selection');

  assert.ok(typeof reportA.observation === 'string' && reportA.observation.includes('không phải dự báo tương lai'));
  assert.ok(typeof reportA.invalidation === 'string' && reportA.invalidation.includes('98') && reportA.invalidation.includes('113'));

  // Clamp out-of-range indices [-10, 999] -> full normalized array
  const clampedReport = researchEngine.analyzeWindow(bars.slice(0, 4), -10, 999);
  assert.strictEqual(clampedReport.bars.length, 4);

  // Unknown (null) volume when volume is missing in selection
  const noVolumeBars = bars.slice(0, 4).map((b) => ({ ...b, volume: null }));
  const noVolReport = researchEngine.analyzeWindow(noVolumeBars, 0, 3);
  const noVolMeaningful = noVolReport.evidence.find((item) => item.kind === 'meaningful_candle');
  assert.strictEqual(noVolMeaningful.relativeVolume, null, 'relativeVolume must be null when volume is unknown');
  assert.ok(noVolMeaningful.label.includes('chưa đủ dữ liệu'), 'label must explain missing relative volume');
}

function testFindAnalogs() {
  const baseMs = Date.parse('2026-01-01T00:00:00.000Z');
  const stepMs = 3600 * 1000;
  const patternOffsets = [0, 1, 2.5, 1.8, 3.2, 4.5, 3.9, 5.5, 6.2, 7.0]; // length 10

  const bars = [];
  for (let i = 0; i < 90; i += 1) {
    const close = 100 + Math.sin(i * 0.7) * 1.5;
    bars.push({
      timestamp: new Date(baseMs + i * stepMs).toISOString(),
      open: close - 0.3,
      high: close + 0.8,
      low: close - 0.8,
      close,
      volume: 1000 + (i % 5) * 100
    });
  }

  // Inject an exact scaled shape match at [10..19] and overlapping near-match at [12..21],
  // another match at [35..44], and the query at [70..79]
  const applyPattern = (startIdx, basePrice, scale, volScale) => {
    for (let k = 0; k < patternOffsets.length; k += 1) {
      const c = Number((basePrice + patternOffsets[k] * scale).toFixed(4));
      bars[startIdx + k] = {
        timestamp: bars[startIdx + k].timestamp,
        open: Number((c - 0.2).toFixed(4)),
        high: Number((c + 0.5).toFixed(4)),
        low: Number((c - 0.5).toFixed(4)),
        close: c,
        volume: (k + 1) * 200 * volScale
      };
    }
  };

  applyPattern(10, 80, 1.0, 1);
  applyPattern(35, 120, 2.0, 2);
  applyPattern(70, 150, 1.5, 3);

  // Reject query window < 8 bars
  assert.deepStrictEqual(
    researchEngine.findAnalogs(bars, { startIndex: 70, endIndex: 76, horizon: 5, limit: 5 }),
    [],
    'Must reject query shorter than 8 bars'
  );

  const horizon = 5;
  const queryStart = 70;
  const queryEnd = 79;
  const analogs = researchEngine.findAnalogs(bars, {
    startIndex: queryStart,
    endIndex: queryEnd,
    horizon,
    limit: 5
  });

  assert.ok(analogs.length >= 2, 'Should find historical analogs');

  // Verify best analogs are the injected patterns at 10 and 35 with distance 0
  assert.strictEqual(analogs[0].startIndex, 10);
  assert.strictEqual(analogs[0].endIndex, 19);
  assert.strictEqual(analogs[0].distance, 0);
  assert.strictEqual(analogs[1].startIndex, 35);
  assert.strictEqual(analogs[1].endIndex, 44);
  assert.strictEqual(analogs[1].distance, 0);

  // Verify strict boundary: every candidate endIndex + horizon < queryStart, and no overlaps among selected
  for (let i = 0; i < analogs.length; i += 1) {
    const item = analogs[i];
    assert.ok(
      item.endIndex + horizon < queryStart,
      `Candidate endIndex (${item.endIndex}) + horizon (${horizon}) must be strictly < queryStart (${queryStart})`
    );
    assert.strictEqual(item.sampleBars.length, queryEnd - queryStart + 1);
    assert.strictEqual(item.futureBars.length, horizon);
    assert.strictEqual(typeof item.futureReturnPct, 'number');
    assert.strictEqual('winProbability' in item, false, 'Must never claim similarity is win probability');

    for (let j = i + 1; j < analogs.length; j += 1) {
      const other = analogs[j];
      const nonOverlapping = item.endIndex < other.startIndex || other.endIndex < item.startIndex;
      assert.ok(nonOverlapping, `Selected candidates [${item.startIndex}..${item.endIndex}] and [${other.startIndex}..${other.endIndex}] must not overlap`);
    }
  }

  // Verify zero future leakage when bars after queryEnd (80..89) are drastically mutated
  const mutatedFuture = bars.map((b, idx) =>
    idx > queryEnd ? { ...b, open: 9999, high: 15000, low: 5000, close: 12000, volume: 999999 } : { ...b }
  );
  const analogsWithMutatedFuture = researchEngine.findAnalogs(mutatedFuture, {
    startIndex: queryStart,
    endIndex: queryEnd,
    horizon,
    limit: 5
  });
  assert.deepStrictEqual(analogs, analogsWithMutatedFuture, 'findAnalogs must never leak information after queryEnd');

  // Verify flat window handling (all closes identical, no NaN distance)
  const flatBars = buildSyntheticBars(100).map((b) => ({
    ...b,
    open: 100,
    high: 100,
    low: 100,
    close: 100,
    volume: 500
  }));
  const flatAnalogs = researchEngine.findAnalogs(flatBars, { horizon: 5, limit: 3 });
  assert.strictEqual(flatAnalogs.length, 3);
  flatAnalogs.forEach((item) => {
    assert.ok(Number.isFinite(item.distance), 'Flat window distance must be finite, not NaN');
    assert.strictEqual(item.distance, 0);
  });

  // Verify performance bound on > 5000 bars
  const largeBars = buildSyntheticBars(5200);
  const boundedResult = researchEngine.findAnalogs(largeBars, { horizon: 5, limit: 3 });
  assert.ok(Array.isArray(boundedResult) && boundedResult.length > 0);
  boundedResult.forEach((item) => {
    assert.ok(item.startIndex >= 5200 - 5000, 'Candidates must stay within the 5000-bar bounded search window');
  });
}

function testBuildCoachReport() {
  // 1. Insufficient / empty sample handling
  const emptyReport = researchEngine.buildCoachReport([], []);
  assert.strictEqual(emptyReport.planCount, 0);
  assert.strictEqual(emptyReport.reviewCount, 0);
  assert.deepStrictEqual(emptyReport.practicePlanIds, []);
  assert.ok(emptyReport.findings.some((f) => f.id === 'insufficient_sample'));

  // 2. Build realistic plans and reviews using existing setup-plan-engine and setup-review-engine APIs
  const createdMs = Date.parse('2026-01-01T00:00:00.000Z');
  const baseAnchor = {
    timestamp: '2026-01-01T00:00:00.000Z',
    open: 99,
    high: 101,
    low: 97,
    close: 100
  };

  // Plan 1: Bullish plan with missing stop_price (invalidation: none, stop_price: null)
  const planBullMissingStop = setupPlanEngine.createSetupPlan({
    id: 'plan_bull_no_stop',
    symbol: 'VCB',
    timeframe: '1D',
    selected: baseAnchor,
    battle: {
      state: 'buyer_absorption',
      side: 'buyers',
      label: 'Mua hấp thụ',
      observation: 'Quan sát nến',
      interpretation: 'Kịch bản mua',
      confidence: 'medium',
      confirmation: { type: 'price_above', price: 101, label: 'Giá vượt 101' },
      invalidation: { type: 'none' }
    },
    journal: {
      intended_action: 'long',
      entry_zone: { lower: 100, upper: 101 },
      stop_price: null,
      target_price: 108
    }
  }, createdMs);
  assert.ok(planBullMissingStop, 'planBullMissingStop must be valid setup-plan-engine v2 record');

  // Plan 2: Bullish plan with low planned R:R (< 1.5), confirmed and then failed in review
  const planBullLowRrInitial = setupPlanEngine.createSetupPlan({
    id: 'plan_bull_low_rr',
    symbol: 'FPT',
    timeframe: '1D',
    selected: baseAnchor,
    battle: {
      state: 'buyer_breakout',
      side: 'buyers',
      label: 'Mua bứt phá',
      observation: 'Quan sát nến',
      interpretation: 'Kịch bản mua',
      confidence: 'high'
    },
    journal: {
      intended_action: 'long',
      entry_zone: { lower: 100, upper: 100 },
      stop_price: 95,
      target_price: 104 // R:R = 4 / 5 = 0.8 (< 1.5)
    }
  }, createdMs);
  const confirmedBullLowRr = setupPlanEngine.evaluateSetupPlan(
    planBullLowRrInitial,
    { symbol: 'FPT', timeframe: '1D', price: 102, capturedAt: createdMs + 60000 },
    createdMs + 60000
  ).plan;

  // Plan 3: Bearish plan with solid R:R (2.5R), confirmed and followed through in review
  const planBearGoodInitial = setupPlanEngine.createSetupPlan({
    id: 'plan_bear_good',
    symbol: 'SSI',
    timeframe: '1D',
    selected: baseAnchor,
    battle: {
      state: 'seller_pressure',
      side: 'sellers',
      label: 'Bán áp đảo',
      observation: 'Quan sát nến',
      interpretation: 'Kịch bản bán',
      confidence: 'high'
    },
    journal: {
      intended_action: 'short',
      entry_zone: { lower: 100, upper: 100 },
      stop_price: 104,
      target_price: 90 // R:R = 10 / 4 = 2.5
    }
  }, createdMs);
  const confirmedBearGood = setupPlanEngine.evaluateSetupPlan(
    planBearGoodInitial,
    { symbol: 'SSI', timeframe: '1D', price: 96, capturedAt: createdMs + 60000 },
    createdMs + 60000
  ).plan;

  // Plan 4: Skipped / balanced plan
  const planSkipped = setupPlanEngine.createSetupPlan({
    id: 'plan_skipped_1',
    symbol: 'HPG',
    timeframe: '1D',
    selected: baseAnchor,
    battle: {
      state: 'balanced_range',
      side: 'balanced',
      label: 'Cân bằng',
      observation: 'Đi ngang',
      interpretation: 'Quan sát thêm',
      confidence: 'low'
    },
    journal: {
      intended_action: 'skip',
      skip_reason: 'Biên độ hẹp, bỏ qua không giao dịch'
    }
  }, createdMs);

  // Create & evaluate setup reviews via setup-review-engine
  const reviewLowRrTracking = setupReviewEngine.createSetupReview(
    confirmedBullLowRr,
    { symbol: 'FPT', timeframe: '1D', price: 102, capturedAt: createdMs + 60000 },
    createdMs + 60000
  );
  const reviewFailed = setupReviewEngine.evaluateSetupReview(
    reviewLowRrTracking,
    { symbol: 'FPT', timeframe: '1D', price: 94, capturedAt: createdMs + 120000 },
    createdMs + 120000
  ).review;
  assert.strictEqual(reviewFailed.status, 'failed');

  const reviewBearTracking = setupReviewEngine.createSetupReview(
    confirmedBearGood,
    { symbol: 'SSI', timeframe: '1D', price: 96, capturedAt: createdMs + 60000 },
    createdMs + 60000
  );
  const reviewFollowThrough = setupReviewEngine.evaluateSetupReview(
    reviewBearTracking,
    { symbol: 'SSI', timeframe: '1D', price: 89, capturedAt: createdMs + 120000 },
    createdMs + 120000
  ).review;
  assert.strictEqual(reviewFollowThrough.status, 'follow_through');

  const report = researchEngine.buildCoachReport(
    [planBullMissingStop, confirmedBullLowRr, confirmedBearGood, planSkipped],
    [reviewFailed, reviewFollowThrough]
  );

  assert.strictEqual(report.planCount, 4);
  assert.strictEqual(report.reviewCount, 2);
  assert.ok(Array.isArray(report.findings) && report.findings.length >= 4);

  const missingStopFinding = report.findings.find((f) => f.id === 'missing_stop_intention');
  assert.ok(missingStopFinding, 'Must report missing stop intention');
  assert.ok(missingStopFinding.planIds.includes('plan_bull_no_stop'));

  const rrFinding = report.findings.find((f) => f.id === 'planned_risk_return');
  assert.ok(rrFinding, 'Must report planned risk/return finding');
  assert.ok(rrFinding.planIds.includes('plan_bull_low_rr'));
  assert.ok(rrFinding.planIds.includes('plan_bull_no_stop'));

  const skippedFinding = report.findings.find((f) => f.id === 'skipped_plans');
  assert.ok(skippedFinding, 'Must report skipped plans');
  assert.ok(skippedFinding.planIds.includes('plan_skipped_1'));

  const directionalFinding = report.findings.find((f) => f.id === 'directional_cases');
  assert.ok(directionalFinding, 'Must report directional cases distribution');
  assert.strictEqual(directionalFinding.planIds.length, 4);

  const reviewFinding = report.findings.find((f) => f.id === 'stored_review_metrics');
  assert.ok(reviewFinding, 'Must report stored review metrics');
  assert.ok(reviewFinding.detail.includes('MFE') && reviewFinding.detail.includes('MAE'));

  // Ensure practicePlanIds includes actionable plans needing review/practice
  assert.ok(report.practicePlanIds.includes('plan_bull_no_stop'));
  assert.ok(report.practicePlanIds.includes('plan_bull_low_rr'));

  // Verify no fabricated trade execution claims (e.g. "early entry")
  const combinedText = JSON.stringify(report).toLowerCase();
  assert.strictEqual(combinedText.includes('early entry'), false);
  assert.strictEqual(combinedText.includes('vào lệnh sớm'), false);
}

function testCompareExits() {
  const baseBars = [
    // index 0: pre-decision bar
    { timestamp: '2026-01-01T00:00:00.000Z', open: 95, high: 99, low: 94, close: 98, volume: 1000 },
    // index 1: decision bar (entryIndex = 1)
    { timestamp: '2026-01-01T01:00:00.000Z', open: 98, high: 101, low: 97, close: 100, volume: 1200 },
    // index 2: entry bar (entryIndex + 1 = 2), open = 100
    { timestamp: '2026-01-01T02:00:00.000Z', open: 100, high: 106, low: 98, close: 105, volume: 1500 },
    // index 3: reaches 112 (hits 2R=110 and original target=112)
    { timestamp: '2026-01-01T03:00:00.000Z', open: 105, high: 113, low: 104, close: 111, volume: 1800 },
    // index 4: horizon bar if horizon=3
    { timestamp: '2026-01-01T04:00:00.000Z', open: 111, high: 115, low: 109, close: 114, volume: 1400 }
  ];

  // 1. Standard scenario comparison without costs (entry=100, stop=95 => 1R=105, 2R=110, target=112, horizon=3)
  const result = researchEngine.compareExits(baseBars, {
    entryIndex: 1,
    stop: 95,
    target: 112,
    feeBps: 0,
    slippageBps: 0,
    horizon: 3
  });

  assert.ok(result.entry, 'entry must be populated');
  assert.strictEqual(result.entry.price, 100);
  assert.strictEqual(result.entry.entryIndex, 2, 'entry must occur on next bar open (entryIndex + 1)');
  assert.strictEqual(result.rows.length, 4);

  const byName = Object.fromEntries(result.rows.map((r) => [r.name, r]));
  assert.strictEqual(byName.original_target.exitPrice, 112);
  assert.strictEqual(byName.original_target.exitIndex, 3);
  assert.strictEqual(byName.original_target.returnPct, 12);
  assert.strictEqual(byName.original_target.rMultiple, 2.4);
  assert.strictEqual(byName.original_target.reason, 'target');

  assert.strictEqual(byName['1R'].exitPrice, 105);
  assert.strictEqual(byName['1R'].exitIndex, 2, '1R (105) is hit on bar 2 (high=106)');
  assert.strictEqual(byName['1R'].returnPct, 5);
  assert.strictEqual(byName['1R'].rMultiple, 1);

  assert.strictEqual(byName['2R'].exitPrice, 110);
  assert.strictEqual(byName['2R'].exitIndex, 3, '2R (110) is hit on bar 3 (high=113)');
  assert.strictEqual(byName['2R'].returnPct, 10);
  assert.strictEqual(byName['2R'].rMultiple, 2);

  assert.strictEqual(byName.hold_horizon.exitPrice, 114);
  assert.strictEqual(byName.hold_horizon.exitIndex, 4);
  assert.strictEqual(byName.hold_horizon.returnPct, 14);
  assert.strictEqual(byName.hold_horizon.rMultiple, 2.8);
  assert.strictEqual(byName.hold_horizon.reason, 'horizon');

  // 2. Verify zero pre-decision peeking: mutating bar 0 (< entryIndex) must not change results
  const mutatedPreDecision = baseBars.map((b, idx) =>
    idx === 0 ? { ...b, open: 10, high: 500, low: 5, close: 250 } : { ...b }
  );
  const resultPreMutated = researchEngine.compareExits(mutatedPreDecision, {
    entryIndex: 1,
    stop: 95,
    target: 112,
    feeBps: 0,
    slippageBps: 0,
    horizon: 3
  });
  assert.deepStrictEqual(result.rows, resultPreMutated.rows, 'compareExits must never peek at pre-decision bars');

  // 3. Same-bar stop + target ambiguity -> conservative stop first
  const ambiguousBars = [
    { timestamp: '2026-01-01T00:00:00.000Z', open: 100, high: 101, low: 99, close: 100, volume: 1000 },
    // Next bar opens at 100, touches BOTH low=94 (<= stop 95) and high=115 (>= target 110)
    { timestamp: '2026-01-01T01:00:00.000Z', open: 100, high: 115, low: 94, close: 108, volume: 2000 }
  ];
  const ambResult = researchEngine.compareExits(ambiguousBars, {
    entryIndex: 0,
    stop: 95,
    target: 110,
    feeBps: 0,
    slippageBps: 0,
    horizon: 5
  });
  ['original_target', '1R', '2R'].forEach((name) => {
    const row = ambResult.rows.find((r) => r.name === name);
    assert.strictEqual(row.exitPrice, 95, `${name} must conservatively exit at stop when same bar hits both stop and target`);
    assert.strictEqual(row.returnPct, -5);
    assert.strictEqual(row.rMultiple, -1);
    assert.ok(row.reason.includes('stop'), 'Reason must indicate stop exit');
  });

  // 4. Adverse opening gap below stop -> fills at gap open price, plus two-sided costs
  const gapBars = [
    { timestamp: '2026-01-01T00:00:00.000Z', open: 100, high: 102, low: 99, close: 100, volume: 1000 },
    // Entry bar opens at 100, closes at 101 (no stop/target hit yet)
    { timestamp: '2026-01-01T01:00:00.000Z', open: 100, high: 102, low: 97, close: 101, volume: 1000 },
    // Bar 2 gaps down to open=90 (below stop=95)
    { timestamp: '2026-01-01T02:00:00.000Z', open: 90, high: 93, low: 88, close: 91, volume: 3000 }
  ];
  const gapNoCost = researchEngine.compareExits(gapBars, {
    entryIndex: 0,
    stop: 95,
    target: 110,
    feeBps: 0,
    slippageBps: 0,
    horizon: 5
  });
  const gapOrigNoCost = gapNoCost.rows.find((r) => r.name === 'original_target');
  assert.strictEqual(gapOrigNoCost.exitPrice, 90, 'Adverse gap below stop must exit at bar.open (90), not stop (95)');
  assert.strictEqual(gapOrigNoCost.returnPct, -10);
  assert.strictEqual(gapOrigNoCost.rMultiple, -2);
  assert.strictEqual(gapOrigNoCost.reason, 'stop_gap');

  const gapWithCost = researchEngine.compareExits(gapBars, {
    entryIndex: 0,
    stop: 95,
    target: 110,
    feeBps: 10, // 20 bps round-trip = 0.20%
    slippageBps: 20, // 20 bps each side
    horizon: 5
  });
  const gapOrigWithCost = gapWithCost.rows.find((r) => r.name === 'original_target');
  assert.ok(
    gapOrigWithCost.returnPct < gapOrigNoCost.returnPct,
    'Two-sided feeBps and slippageBps must reduce net returnPct'
  );
  assert.ok(
    gapOrigWithCost.rMultiple < gapOrigNoCost.rMultiple,
    'Two-sided costs must reduce rMultiple'
  );

  // 5. Validation errors for invalid stop/target/entryIndex
  const invalidStop = researchEngine.compareExits(baseBars, {
    entryIndex: 1,
    stop: 100, // stop >= entry (100)
    target: 112
  });
  assert.strictEqual(invalidStop.entry, null);
  assert.strictEqual(invalidStop.rows.length, 0);
  assert.ok(typeof invalidStop.error === 'string' && invalidStop.error.length > 0);

  const invalidTarget = researchEngine.compareExits(baseBars, {
    entryIndex: 1,
    stop: 95,
    target: 99 // target <= entry (100)
  });
  assert.strictEqual(invalidTarget.entry, null);
  assert.ok(invalidTarget.error.includes('target'));

  const invalidLastBarDecision = researchEngine.compareExits(baseBars, {
    entryIndex: baseBars.length - 1, // no next bar to enter on
    stop: 95,
    target: 120
  });
  assert.strictEqual(invalidLastBarDecision.entry, null);
  assert.ok(invalidLastBarDecision.error.includes('entryIndex'));
}

function main() {
  testUmdExports();
  testNormalizeBars();
  testAnalyzeWindow();
  testFindAnalogs();
  testBuildCoachReport();
  testCompareExits();
  console.log('Research engine regression checks passed.');
}

main();
