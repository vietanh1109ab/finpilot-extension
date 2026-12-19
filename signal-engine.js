(function (globalScope) {
  "use strict";

  const DEFAULT_OPTIONS = Object.freeze({
    lookback: 20,
    minScore: 3,
    maxMarkers: 3,
    targetMarkerGapPx: 18
  });
  const MARKER_SELECTION = Object.freeze({
    usefulScoreGap: 2,
    nearTieScoreGap: 1,
    qualityStepWeight: 40,
    recencyWeight: 12,
    typeDiversityBonus: 16,
    battleStateDiversityBonus: 20,
    distanceDiversityBonus: 16,
    distanceSaturationPx: 120,
    nearbySameStatePx: 48,
    nearbySameStatePenalty: 40
  });
  const VOLUME_PROVIDED_FLAG = Symbol.for("finpilot.battle.volumeProvided");

  function buildSignalMarkers(payload, chartWidth, options = {}) {
    const settings = { ...DEFAULT_OPTIONS, ...(options || {}) };
    const bars = normalizeBars(payload?.bars);
    if (bars.length < settings.lookback + 1 || !Number.isFinite(chartWidth) || chartWidth <= 0) {
      return [];
    }

    const visualMapping = normalizeVisualMapping(payload?.visual_mapping, payload?.request_id);
    if (!visualMapping) {
      return [];
    }

    const positionLookup = buildVisualPositionLookup(visualMapping.positions);
    const candidates = scoreBars(bars, settings);
    const mappedCandidates = candidates
      .map((signal) => ({
        signal,
        position: findVisualPosition(signal.bar, positionLookup)
      }))
      .filter((entry) => entry.position);
    if (mappedCandidates.length === 0) {
      return [];
    }

    const bucketSize = resolveBucketSize(visualMapping.barSpacingPx, settings.targetMarkerGapPx);
    const bucketWidthPx = visualMapping.barSpacingPx * Math.max(1, bucketSize);
    const buckets = new Map();

    for (const entry of mappedCandidates) {
      const bucketId = Math.floor((entry.position.xPx - visualMapping.plotLeftPx) / bucketWidthPx);
      const current = buckets.get(bucketId);
      if (!current) {
        buckets.set(bucketId, {
          bucketId,
          strongest: entry,
          entries: [entry]
        });
      } else {
        current.entries.push(entry);
        if (
          entry.signal.score > current.strongest.signal.score
          || (
            entry.signal.score === current.strongest.signal.score
            && entry.position.xPx > current.strongest.position.xPx
          )
        ) {
          current.strongest = entry;
        }
      }
    }

    const markerCandidates = [...buckets.values()]
      .map((bucket) => toMarker(bucket, visualMapping, bucketSize))
      .filter(Boolean);
    return selectMarkerCandidates(markerCandidates, {
      maxMarkers: settings.maxMarkers,
      chartWidth,
      targetMarkerGapPx: settings.targetMarkerGapPx
    });
  }

  function selectMarkerCandidates(candidates, options = {}) {
    const maxMarkers = normalizeMarkerLimit(options.maxMarkers ?? DEFAULT_OPTIONS.maxMarkers);
    const chartWidth = Number.isFinite(options.chartWidth) && options.chartWidth > 0
      ? options.chartWidth
      : 1;
    const nearbySameStatePx = Math.max(
      MARKER_SELECTION.nearbySameStatePx,
      Number.isFinite(options.targetMarkerGapPx) ? options.targetMarkerGapPx * 2 : 0
    );
    const ranked = (Array.isArray(candidates) ? candidates : [])
      .filter((marker) => Number.isFinite(marker?.score) && Number.isFinite(marker?.xRatio))
      .slice()
      .sort(compareMarkerQuality);
    if (maxMarkers === 0 || ranked.length === 0) {
      return [];
    }

    const primary = ranked[0];
    const usefulScoreFloor = primary.score - MARKER_SELECTION.usefulScoreGap;
    const remaining = ranked.slice(1).filter((marker) => marker.score >= usefulScoreFloor);
    const selected = [primary];

    while (selected.length < maxMarkers && remaining.length > 0) {
      const bestRemainingScore = Math.max(...remaining.map((marker) => marker.score));
      const contenders = remaining
        .filter((marker) => marker.score >= bestRemainingScore - MARKER_SELECTION.nearTieScoreGap)
        .map((marker) => ({
          marker,
          value: markerSelectionValue(
            marker,
            selected,
            bestRemainingScore,
            chartWidth,
            nearbySameStatePx
          )
        }))
        .sort((left, right) => (
          right.value - left.value
          || compareMarkerQuality(left.marker, right.marker)
        ));
      const next = contenders[0]?.marker;
      if (!next) {
        break;
      }
      selected.push(next);
      remaining.splice(remaining.indexOf(next), 1);
    }

    return selected
      .map((marker, index) => ({
        ...marker,
        priority: index + 1,
        isPrimary: index === 0
      }))
      .sort((left, right) => (
        left.xRatio - right.xRatio
        || left.priority - right.priority
        || compareMarkerIdentity(left, right)
      ));
  }

  function markerSelectionValue(marker, selected, bestRemainingScore, chartWidth, nearbySameStatePx) {
    const type = String(marker?.type || "").trim();
    const battleState = String(marker?.battleState || "").trim();
    const minimumDistancePx = Math.min(...selected.map((item) => (
      Math.abs(marker.xRatio - item.xRatio) * chartWidth
    )));
    const qualityValue = (
      marker.score - (bestRemainingScore - MARKER_SELECTION.nearTieScoreGap)
    ) * MARKER_SELECTION.qualityStepWeight;
    const recencyValue = marker.xRatio * MARKER_SELECTION.recencyWeight;
    const typeDiversityValue = type && !selected.some((item) => item.type === type)
      ? MARKER_SELECTION.typeDiversityBonus
      : 0;
    const battleStateDiversityValue = battleState && !selected.some((item) => item.battleState === battleState)
      ? MARKER_SELECTION.battleStateDiversityBonus
      : 0;
    const distanceValue = clamp(
      minimumDistancePx / MARKER_SELECTION.distanceSaturationPx,
      0,
      1
    ) * MARKER_SELECTION.distanceDiversityBonus;
    const isNearbySameState = battleState && selected.some((item) => (
      item.battleState === battleState
      && Math.abs(marker.xRatio - item.xRatio) * chartWidth < nearbySameStatePx
    ));
    return qualityValue
      + recencyValue
      + typeDiversityValue
      + battleStateDiversityValue
      + distanceValue
      - (isNearbySameState ? MARKER_SELECTION.nearbySameStatePenalty : 0);
  }

  function compareMarkerQuality(left, right) {
    return right.score - left.score
      || right.xRatio - left.xRatio
      || compareMarkerIdentity(left, right);
  }

  function compareMarkerIdentity(left, right) {
    const leftIndex = strictFiniteOrNull(left?.selectedBar?.index);
    const rightIndex = strictFiniteOrNull(right?.selectedBar?.index);
    if (leftIndex !== null || rightIndex !== null) {
      if (leftIndex === null) {
        return 1;
      }
      if (rightIndex === null) {
        return -1;
      }
      if (leftIndex !== rightIndex) {
        return leftIndex - rightIndex;
      }
    }

    const leftTimestamp = Date.parse(left?.selectedBar?.timestamp || left?.startTimestamp || "");
    const rightTimestamp = Date.parse(right?.selectedBar?.timestamp || right?.startTimestamp || "");
    if (Number.isFinite(leftTimestamp) || Number.isFinite(rightTimestamp)) {
      if (!Number.isFinite(leftTimestamp)) {
        return 1;
      }
      if (!Number.isFinite(rightTimestamp)) {
        return -1;
      }
      if (leftTimestamp !== rightTimestamp) {
        return leftTimestamp - rightTimestamp;
      }
    }

    const leftId = String(left?.id || "");
    const rightId = String(right?.id || "");
    return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
  }

  function normalizeMarkerLimit(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : DEFAULT_OPTIONS.maxMarkers;
  }

  function normalizeBars(value) {
    return (Array.isArray(value) ? value : [])
      .map((bar) => normalizeBar(bar))
      .filter(Boolean)
      .sort(compareBars)
      .filter((bar, index, bars) => index === 0 || barKey(bar) !== barKey(bars[index - 1]));
  }

  function normalizeBar(bar) {
    const timestamp = String(bar?.timestamp || "").trim();
    const timeMs = Date.parse(timestamp);
    const open = finiteOrNull(bar?.open);
    const high = finiteOrNull(bar?.high);
    const low = finiteOrNull(bar?.low);
    const close = finiteOrNull(bar?.close);
    const volume = finiteOrNull(bar?.volume);
    if (!timestamp || !Number.isFinite(timeMs) || [open, high, low, close].some((value) => value === null)) {
      return null;
    }
    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
      return null;
    }
    const normalized = {
      ...bar,
      timestamp,
      timeMs,
      open,
      high,
      low,
      close,
      volume,
      index: strictFiniteOrNull(bar?.index)
    };
    Object.defineProperty(normalized, VOLUME_PROVIDED_FLAG, {
      value: hasBarProvidedVolume(bar),
      enumerable: false
    });
    return normalized;
  }

  function selectVisibleBars(bars, visibleRange) {
    if (!bars.length) {
      return [];
    }
    const firstIndex = finiteOrNull(visibleRange?.firstIndex);
    const lastIndex = finiteOrNull(visibleRange?.lastIndex);
    if (firstIndex !== null && lastIndex !== null && bars.some((bar) => bar.index !== null)) {
      const min = Math.min(firstIndex, lastIndex);
      const max = Math.max(firstIndex, lastIndex);
      const selected = bars.filter((bar) => bar.index !== null && bar.index >= min && bar.index <= max);
      if (selected.length) {
        return selected;
      }
    }

    const from = normalizeRangeTime(visibleRange?.from);
    const to = normalizeRangeTime(visibleRange?.to);
    if (from !== null && to !== null) {
      const min = Math.min(from, to);
      const max = Math.max(from, to);
      const selected = bars.filter((bar) => bar.timeMs >= min && bar.timeMs <= max);
      if (selected.length) {
        return selected;
      }
    }

    return bars.slice(-Math.min(180, bars.length));
  }

  function scoreBars(barsInput, options = {}) {
    const settings = { ...DEFAULT_OPTIONS, ...(options || {}) };
    const bars = normalizeBars(barsInput);
    const results = [];
    for (let index = settings.lookback; index < bars.length; index += 1) {
      const bar = bars[index];
      const history = bars.slice(Math.max(0, index - Math.max(50, settings.lookback)), index);
      const baseline = history.slice(-settings.lookback);
      const signal = scoreBar(bar, baseline);
      if (signal && signal.score >= settings.minScore) {
        results.push({ ...signal, bar, sourceIndex: index });
      }
    }
    return results;
  }

  function scoreBar(bar, history) {
    if (!bar || !Array.isArray(history) || history.length < 8) {
      return null;
    }
    const battleEngine = getBattleEngine();
    if (battleEngine) {
      const battle = battleEngine.analyzeCandle(bar, history);
      const stateScores = {
        breakout_confirmed: 8,
        breakdown_confirmed: 8,
        seller_attack_absorbed: 7,
        buyer_attack_rejected: 7,
        buyer_dominant: 5,
        seller_dominant: 5,
        momentum_weakening: 4,
        contested: battle.intensity === "strong" ? 4 : battle.intensity === "moderate" ? 3 : 1
      };
      const confidenceAdjustment = battle.confidence === "low" ? -1 : battle.confidence === "high" ? 1 : 0;
      return {
        type: battle.signal_tone || "contested",
        score: clamp((stateScores[battle.state] || 1) + confidenceAdjustment, 1, 8),
        relativeVolume: battle.metrics?.volume_ratio20 ?? null,
        returnPct: battle.metrics?.body_percent ?? 0,
        reason: battle.interpretation,
        battleState: battle.state,
        label: battle.label,
        intensity: battle.intensity,
        confidence: battle.confidence,
        evidence: battle.evidence,
        confirmation: battle.confirmation,
        invalidation: battle.invalidation,
        battleShift: battle.battle_shift || null
      };
    }
    const priorHigh = Math.max(...history.map((item) => item.high));
    const priorLow = Math.min(...history.map((item) => item.low));
    const averageVolume = mean(history.map((item) => item.volume).filter(Number.isFinite));
    const range = Math.max(Math.abs(bar.high - bar.low), Math.abs(bar.close) * 0.0001, 1e-8);
    const body = Math.abs(bar.close - bar.open);
    const upperWick = Math.max(0, bar.high - Math.max(bar.open, bar.close));
    const lowerWick = Math.max(0, Math.min(bar.open, bar.close) - bar.low);
    const closePosition = (bar.close - bar.low) / range;
    const returnPct = percentChange(bar.close, bar.open);
    const relativeVolume = averageVolume > 0 && Number.isFinite(bar.volume)
      ? bar.volume / averageVolume
      : null;

    let pressure = 0;
    let support = 0;
    const pressureReasons = [];
    const supportReasons = [];

    if (relativeVolume !== null && relativeVolume >= 1.8) {
      pressure += 2;
      support += 1;
      pressureReasons.push(`khối lượng gấp ${relativeVolume.toFixed(1)} lần nền`);
      supportReasons.push(`khối lượng gấp ${relativeVolume.toFixed(1)} lần nền`);
    } else if (relativeVolume !== null && relativeVolume >= 1.5) {
      support += 1;
      supportReasons.push(`khối lượng cao hơn nền ${relativeVolume.toFixed(1)} lần`);
    }
    if (returnPct <= -1.2) {
      pressure += 2;
      pressureReasons.push(`giá giảm ${Math.abs(returnPct).toFixed(1)}%`);
    }
    if (returnPct >= 1) {
      support += 2;
      supportReasons.push(`giá tăng ${returnPct.toFixed(1)}%`);
    }
    if (closePosition <= 0.25) {
      pressure += 1;
      pressureReasons.push("đóng cửa sát đáy nến");
    }
    if (closePosition >= 0.75) {
      support += 1;
      supportReasons.push("đóng cửa sát đỉnh nến");
    }
    if (bar.close < priorLow) {
      pressure += 2;
      pressureReasons.push("đóng cửa thủng đáy 20 nến trước");
    }
    if (bar.close > priorHigh) {
      support += 2;
      supportReasons.push("đóng cửa vượt đỉnh 20 nến trước");
    }
    if (bar.low <= priorLow * 1.01 && closePosition >= 0.55) {
      support += 2;
      supportReasons.push("rút chân tại vùng đáy cũ");
    }
    if (upperWick > Math.max(body * 1.5, range * 0.18) && bar.close <= bar.open) {
      pressure += 1;
      pressureReasons.push("bị bán xuống từ vùng giá cao");
    }
    if (lowerWick > Math.max(body * 1.5, range * 0.18)) {
      support += 1;
      supportReasons.push("có lực mua kéo giá khỏi đáy");
    }

    const type = support > pressure ? "support" : "pressure";
    const score = Math.max(support, pressure);
    const reasons = type === "support" ? supportReasons : pressureReasons;
    return {
      type,
      score: Math.min(8, score),
      relativeVolume,
      returnPct,
      reason: reasons.slice(0, 2).join(", ") || "giá và khối lượng có biến động đáng chú ý"
    };
  }

  function toMarker(bucket, visualMapping, bucketSize) {
    const entries = (bucket?.entries || [])
      .filter((entry) => entry?.signal && entry?.position)
      .slice()
      .sort((left, right) => left.position.xPx - right.position.xPx);
    if (!bucket?.strongest?.signal || entries.length === 0) {
      return null;
    }

    const strongestEntry = bucket.strongest;
    const strongest = strongestEntry.signal;
    const startEntry = entries[0];
    const endEntry = entries[entries.length - 1];
    const startX = startEntry.position.xPx;
    const endX = endEntry.position.xPx;
    const widthPx = clamp((endX - startX) + visualMapping.barSpacingPx, 10, 44);
    const startBar = startEntry.signal.bar;
    const endBar = endEntry.signal.bar;
    return {
      id: `${strongest.type}-${barKey(strongest.bar)}`,
      type: strongest.type,
      score: strongest.score,
      xPx: strongestEntry.position.xPx,
      xRatio: strongestEntry.position.xRatio,
      widthPx,
      count: entries.length,
      startTimestamp: startBar.timestamp,
      endTimestamp: endBar.timestamp,
      selectedBar: strongest.bar,
      reason: strongest.reason,
      relativeVolume: strongest.relativeVolume,
      returnPct: strongest.returnPct,
      battleState: strongest.battleState || null,
      label: strongest.label || null,
      intensity: strongest.intensity || null,
      confidence: strongest.confidence || null,
      evidence: strongest.evidence || [],
      confirmation: strongest.confirmation || null,
      invalidation: strongest.invalidation || null,
      battleShift: strongest.battleShift || null,
      clustered: bucketSize > 1 || entries.length > 1
    };
  }

  function normalizeVisualMapping(mapping, requestId) {
    const expectedSnapshotId = String(requestId || "").trim();
    const snapshotId = String(mapping?.snapshot_id || "").trim();
    const plotLeftPx = strictFiniteOrNull(mapping?.plot_left_px);
    const plotWidthPx = strictFiniteOrNull(mapping?.plot_width_px);
    const barSpacingPx = strictFiniteOrNull(mapping?.bar_spacing_px);
    if (
      mapping?.schema_version !== "finpilot-signal-coordinate-v1"
      || !expectedSnapshotId
      || snapshotId !== expectedSnapshotId
      || plotLeftPx === null
      || plotWidthPx === null
      || plotWidthPx <= 1
      || barSpacingPx === null
      || barSpacingPx <= 0
      || !Array.isArray(mapping.positions)
      || mapping.positions.length < 2
    ) {
      return null;
    }

    const plotRightPx = plotLeftPx + plotWidthPx;
    const seenIndexes = new Set();
    const positions = [];
    for (const position of mapping.positions) {
      const index = strictFiniteOrNull(position?.index);
      const timestamp = String(position?.timestamp || "").trim();
      const xPx = strictFiniteOrNull(position?.x_px);
      const xRatio = strictFiniteOrNull(position?.x_ratio);
      const expectedRatio = xPx === null ? null : (xPx - plotLeftPx) / plotWidthPx;
      if (
        index === null
        || seenIndexes.has(index)
        || !timestamp
        || !Number.isFinite(Date.parse(timestamp))
        || xPx === null
        || xPx < plotLeftPx
        || xPx > plotRightPx
        || xRatio === null
        || xRatio < 0
        || xRatio > 1
        || expectedRatio === null
        || Math.abs(xRatio - expectedRatio) > 0.002
      ) {
        return null;
      }
      seenIndexes.add(index);
      positions.push({ index, timestamp, xPx, xRatio });
    }

    return {
      plotLeftPx,
      plotWidthPx,
      barSpacingPx,
      positions
    };
  }

  function buildVisualPositionLookup(positions) {
    const byIndex = new Map();
    const byTimestamp = new Map();
    const timestampCounts = new Map();
    for (const position of positions || []) {
      byIndex.set(position.index, position);
      timestampCounts.set(position.timestamp, (timestampCounts.get(position.timestamp) || 0) + 1);
      if (!byTimestamp.has(position.timestamp)) {
        byTimestamp.set(position.timestamp, position);
      }
    }
    return { byIndex, byTimestamp, timestampCounts };
  }

  function findVisualPosition(bar, lookup) {
    if (Number.isFinite(bar?.index) && lookup.byIndex.has(bar.index)) {
      return lookup.byIndex.get(bar.index);
    }
    const timestamp = String(bar?.timestamp || "").trim();
    return timestamp && lookup.timestampCounts.get(timestamp) === 1
      ? lookup.byTimestamp.get(timestamp) || null
      : null;
  }

  function getBattleEngine() {
    if (globalScope.FinPilotCandleBattleEngine) {
      return globalScope.FinPilotCandleBattleEngine;
    }
    if (typeof require === "function") {
      try {
        return require("./candle-battle-engine.js");
      } catch (_error) {
        return null;
      }
    }
    return null;
  }

  function resolveBucketSize(spacing, targetGapPx = DEFAULT_OPTIONS.targetMarkerGapPx) {
    if (!Number.isFinite(spacing) || spacing <= 0) {
      return 1;
    }
    if (spacing >= 8) {
      return 1;
    }
    if (spacing >= 4) {
      return 3;
    }
    return Math.max(4, Math.ceil(targetGapPx / spacing));
  }

  function normalizeRangeTime(value) {
    const number = finiteOrNull(value);
    if (number === null) {
      return null;
    }
    return Math.abs(number) < 1e12 ? number * 1000 : number;
  }

  function compareBars(left, right) {
    if (left.index !== null && right.index !== null && left.index !== right.index) {
      return left.index - right.index;
    }
    return left.timeMs - right.timeMs;
  }

  function barKey(bar) {
    return bar?.index !== null && bar?.index !== undefined
      ? `i:${bar.index}`
      : `t:${bar?.timestamp || ""}`;
  }

  function finiteOrNull(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function strictFiniteOrNull(value) {
    if (value === null || value === undefined || String(value).trim() === "") {
      return null;
    }
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function hasBarProvidedVolume(bar) {
    if (typeof bar?.[VOLUME_PROVIDED_FLAG] === "boolean") {
      return bar[VOLUME_PROVIDED_FLAG];
    }
    const value = bar?.volume;
    return value !== null
      && value !== undefined
      && String(value).trim() !== ""
      && Number.isFinite(Number(value));
  }

  function mean(values) {
    return values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
  }

  function percentChange(current, previous) {
    return Number.isFinite(current) && Number.isFinite(previous) && previous !== 0
      ? ((current - previous) / Math.abs(previous)) * 100
      : 0;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  const api = {
    DEFAULT_OPTIONS,
    normalizeBars,
    selectVisibleBars,
    scoreBars,
    scoreBar,
    resolveBucketSize,
    selectMarkerCandidates,
    buildSignalMarkers
  };

  globalScope.FinPilotSignalEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
