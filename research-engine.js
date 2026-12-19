(function initFinPilotResearchEngine(root, factory) {
  const api = factory(root);
  if (root) {
    root.FinPilotResearchEngine = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.FinPilotResearchEngine = api;
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createFinPilotResearchEngine(root) {
  'use strict';

  const MAX_ANALOG_SEARCH_BARS = 5000;
  const MIN_WINDOW_BARS = 3;
  const MIN_ANALOG_QUERY_BARS = 8;
  const DEFAULT_ANALOG_QUERY_BARS = 20;
  const DEFAULT_ANALOG_HORIZON = 5;
  const DEFAULT_ANALOG_LIMIT = 5;
  const DEFAULT_EXIT_HORIZON = 20;

  function roundNumber(value, digits = 2) {
    const num = Number(value);
    if (!Number.isFinite(num)) return null;
    const factor = 10 ** digits;
    return Math.round(num * factor) / factor;
  }

  function toStrictPositiveNumber(value) {
    if (value == null || value === '' || typeof value === 'boolean') return null;
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : null;
  }

  function toOptionalNonNegativeNumber(value) {
    if (value === undefined || value === null || value === '') {
      return { valid: true, value: null };
    }
    if (typeof value === 'boolean') {
      return { valid: false, value: null };
    }
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0) {
      return { valid: false, value: null };
    }
    return { valid: true, value: num };
  }

  function parseTimestampToIso(value) {
    if (value == null || value === '' || typeof value === 'boolean') return null;

    if (value instanceof Date) {
      const ms = value.getTime();
      return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
    }

    if (typeof value === 'number') {
      if (!Number.isFinite(value) || value <= 0) return null;
      const ms = value < 1e11 ? Math.round(value * 1000) : Math.round(value);
      const date = new Date(ms);
      return Number.isFinite(date.getTime()) ? date.toISOString() : null;
    }

    if (typeof value === 'string') {
      const text = value.trim();
      if (!text) return null;
      if (/^[+-]?\d+(\.\d+)?$/.test(text)) {
        const numeric = Number(text);
        if (!Number.isFinite(numeric) || numeric <= 0) return null;
        const ms = numeric < 1e11 ? Math.round(numeric * 1000) : Math.round(numeric);
        const date = new Date(ms);
        return Number.isFinite(date.getTime()) ? date.toISOString() : null;
      }
      const parsedMs = Date.parse(text);
      if (!Number.isFinite(parsedMs) || parsedMs <= 0) return null;
      return new Date(parsedMs).toISOString();
    }

    return null;
  }

  function extractRawTimestamp(rawBar) {
    if (!rawBar || typeof rawBar !== 'object') return null;
    if (rawBar.timestamp !== undefined && rawBar.timestamp !== null && rawBar.timestamp !== '') return rawBar.timestamp;
    if (rawBar.start_time !== undefined && rawBar.start_time !== null && rawBar.start_time !== '') return rawBar.start_time;
    if (rawBar.startTime !== undefined && rawBar.startTime !== null && rawBar.startTime !== '') return rawBar.startTime;
    if (rawBar.time !== undefined && rawBar.time !== null && rawBar.time !== '') return rawBar.time;
    if (rawBar.date !== undefined && rawBar.date !== null && rawBar.date !== '') return rawBar.date;
    if (rawBar.datetime !== undefined && rawBar.datetime !== null && rawBar.datetime !== '') return rawBar.datetime;
    if (rawBar.t !== undefined && rawBar.t !== null && rawBar.t !== '') return rawBar.t;
    return null;
  }

  function normalizeSingleBar(rawBar) {
    if (!rawBar || typeof rawBar !== 'object' || Array.isArray(rawBar)) return null;

    const timestamp = parseTimestampToIso(extractRawTimestamp(rawBar));
    if (!timestamp) return null;

    const open = toStrictPositiveNumber(rawBar.open !== undefined ? rawBar.open : rawBar.o);
    const high = toStrictPositiveNumber(rawBar.high !== undefined ? rawBar.high : rawBar.h);
    const low = toStrictPositiveNumber(rawBar.low !== undefined ? rawBar.low : rawBar.l);
    const close = toStrictPositiveNumber(rawBar.close !== undefined ? rawBar.close : rawBar.c);

    if (open == null || high == null || low == null || close == null) {
      return null;
    }

    const maxBody = Math.max(open, close);
    const minBody = Math.min(open, close);
    if (high < maxBody || low > minBody || high < low) {
      return null;
    }

    const rawVolume = rawBar.volume !== undefined ? rawBar.volume : rawBar.v;
    const volumeCheck = toOptionalNonNegativeNumber(rawVolume);
    if (!volumeCheck.valid) {
      return null;
    }

    return {
      timestamp,
      open,
      high,
      low,
      close,
      volume: volumeCheck.value
    };
  }

  /**
   * normalizeBars(rawBars)
   * Validates positive OHLCV geometry, normalizes ISO/Date/unix/candle-engine timestamps,
   * sorts ascending and deduplicates by timestamp. Rejects malformed entries without fabricating values.
   */
  function normalizeBars(rawBars) {
    if (!Array.isArray(rawBars) || rawBars.length === 0) {
      return [];
    }

    const validWithOrder = [];
    for (let index = 0; index < rawBars.length; index += 1) {
      const normalized = normalizeSingleBar(rawBars[index]);
      if (!normalized) continue;
      validWithOrder.push({
        bar: normalized,
        epochMs: Date.parse(normalized.timestamp),
        originalIndex: index
      });
    }

    if (validWithOrder.length === 0) {
      return [];
    }

    validWithOrder.sort((left, right) => {
      if (left.epochMs !== right.epochMs) {
        return left.epochMs - right.epochMs;
      }
      return left.originalIndex - right.originalIndex;
    });

    const deduped = [];
    const seenEpochMs = new Set();
    for (let index = 0; index < validWithOrder.length; index += 1) {
      const item = validWithOrder[index];
      if (seenEpochMs.has(item.epochMs)) continue;
      seenEpochMs.add(item.epochMs);
      deduped.push(item.bar);
    }

    return deduped;
  }

  function resolveClampedIndices(length, startIndex, endIndex) {
    if (!Number.isInteger(length) || length <= 0) return null;

    let resolvedStart = startIndex === undefined || startIndex === null ? 0 : Number(startIndex);
    let resolvedEnd = endIndex === undefined || endIndex === null ? length - 1 : Number(endIndex);

    if (!Number.isFinite(resolvedStart) || !Number.isFinite(resolvedEnd)) {
      return null;
    }

    resolvedStart = Math.trunc(resolvedStart);
    resolvedEnd = Math.trunc(resolvedEnd);

    const clampedStart = Math.max(0, Math.min(length - 1, resolvedStart));
    const clampedEnd = Math.max(0, Math.min(length - 1, resolvedEnd));

    if (clampedStart > clampedEnd) {
      return null;
    }

    return {
      startIndex: clampedStart,
      endIndex: clampedEnd
    };
  }

  function computePriorSelectionRelativeVolume(bars, targetIndex) {
    if (!Array.isArray(bars) || targetIndex <= 0 || targetIndex >= bars.length) {
      return null;
    }
    const targetBar = bars[targetIndex];
    if (!targetBar || typeof targetBar.volume !== 'number' || !Number.isFinite(targetBar.volume) || targetBar.volume <= 0) {
      return null;
    }

    const priorVolumes = [];
    for (let idx = 0; idx < targetIndex; idx += 1) {
      const vol = bars[idx] && bars[idx].volume;
      if (typeof vol === 'number' && Number.isFinite(vol) && vol > 0) {
        priorVolumes.push(vol);
      }
    }

    if (priorVolumes.length === 0) {
      return null;
    }

    const avgPriorVolume = priorVolumes.reduce((sum, value) => sum + value, 0) / priorVolumes.length;
    if (!Number.isFinite(avgPriorVolume) || avgPriorVolume <= 0) {
      return null;
    }

    return roundNumber(targetBar.volume / avgPriorVolume, 2);
  }

  /**
   * analyzeWindow(rawBars, startIndex, endIndex)
   * Strictly clamps indices to valid range, requires >= 3 selected bars, and uses ONLY
   * the selected slice (no future leakage).
   */
  function analyzeWindow(rawBars, startIndex, endIndex) {
    const normalized = normalizeBars(rawBars);
    if (normalized.length < MIN_WINDOW_BARS) {
      return null;
    }

    const bounds = resolveClampedIndices(normalized.length, startIndex, endIndex);
    if (!bounds) {
      return null;
    }

    const selectedBars = normalized
      .slice(bounds.startIndex, bounds.endIndex + 1)
      .map((bar) => ({
        timestamp: bar.timestamp,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume
      }));

    if (selectedBars.length < MIN_WINDOW_BARS) {
      return null;
    }

    let support = Infinity;
    let resistance = -Infinity;
    let supportIndex = 0;
    let resistanceIndex = 0;

    for (let idx = 0; idx < selectedBars.length; idx += 1) {
      const bar = selectedBars[idx];
      if (bar.low < support) {
        support = bar.low;
        supportIndex = idx;
      }
      if (bar.high > resistance) {
        resistance = bar.high;
        resistanceIndex = idx;
      }
    }

    const windowRange = Math.max(0, resistance - support);

    let topCandleIndex = 0;
    let topCandleScore = -1;

    for (let idx = 0; idx < selectedBars.length; idx += 1) {
      const bar = selectedBars[idx];
      const range = Math.max(0, bar.high - bar.low);
      const body = Math.abs(bar.close - bar.open);
      const relVol = computePriorSelectionRelativeVolume(selectedBars, idx);
      const volWeight = relVol != null ? Math.min(2.5, Math.max(0.75, relVol)) : 1;
      const score = (body * 1.4 + range * 0.6) * volWeight;
      if (score > topCandleScore) {
        topCandleScore = score;
        topCandleIndex = idx;
      }
    }

    const topBar = selectedBars[topCandleIndex];
    const topRelativeVolume = computePriorSelectionRelativeVolume(selectedBars, topCandleIndex);
    const topDirectionLabel = topBar.close > topBar.open
      ? 'Nến tăng nổi bật'
      : (topBar.close < topBar.open ? 'Nến giảm nổi bật' : 'Nến cân bằng nổi bật');
    const volumeText = topRelativeVolume != null
      ? `KL gấp ${topRelativeVolume}x trung bình các nến trước trong vùng chọn`
      : 'chưa đủ dữ liệu khối lượng để đối chiếu';

    const evidence = [];

    const meaningfulEntry = {
      timestamp: topBar.timestamp,
      kind: 'meaningful_candle',
      label: `${topDirectionLabel} (${volumeText})`,
      price: topBar.close,
      relativeVolume: topRelativeVolume
    };
    evidence.push(meaningfulEntry);

    const supportBar = selectedBars[supportIndex];
    evidence.push({
      timestamp: supportBar.timestamp,
      kind: 'window_support',
      label: `Mức thấp nhất được ghi nhận trong vùng chọn (${roundNumber(support, 4)})`,
      price: support,
      relativeVolume: computePriorSelectionRelativeVolume(selectedBars, supportIndex)
    });

    const resistanceBar = selectedBars[resistanceIndex];
    evidence.push({
      timestamp: resistanceBar.timestamp,
      kind: 'window_resistance',
      label: `Mức cao nhất được ghi nhận trong vùng chọn (${roundNumber(resistance, 4)})`,
      price: resistance,
      relativeVolume: computePriorSelectionRelativeVolume(selectedBars, resistanceIndex)
    });

    const firstBar = selectedBars[0];
    const lastBar = selectedBars[selectedBars.length - 1];
    const netChangePct = firstBar.open > 0
      ? roundNumber(((lastBar.close - firstBar.open) / firstBar.open) * 100, 2)
      : 0;
    const rangePct = support > 0 ? roundNumber((windowRange / support) * 100, 2) : 0;

    const structureDesc = windowRange === 0
      ? 'Giá đi ngang tuyệt đối (biên độ phẳng) trong phạm vi quan sát.'
      : (netChangePct > 0.35
        ? `Giá nghiêng tăng (${netChangePct}%) trong phạm vi quan sát.`
        : (netChangePct < -0.35
          ? `Giá nghiêng giảm (${netChangePct}%) trong phạm vi quan sát.`
          : `Giá dao động tích lũy (${netChangePct}%) trong phạm vi quan sát.`));

    const observation = [
      `Mô tả vùng chọn (${selectedBars.length} nến): biên dưới (support mô tả mức thấp nhất đã diễn ra) tại ${roundNumber(support, 4)} và biên trên (resistance mô tả mức cao nhất đã diễn ra) tại ${roundNumber(resistance, 4)} (biên độ ${rangePct}%).`,
      structureDesc,
      `Nến đáng chú ý nhất tại ${topBar.timestamp} đóng cửa ở ${roundNumber(topBar.close, 4)} (${volumeText}). Đây là thống kê mô tả dữ liệu lịch sử đã chọn, không phải dự báo tương lai.`
    ].join(' ');

    const invalidation = [
      `Bối cảnh mô tả của vùng chọn hiện tại mất hiệu lực nếu giá đóng cửa phá vỡ xuống dưới mức thấp lịch sử ${roundNumber(support, 4)} (phủ nhận kịch bản giữ nền) hoặc vượt dứt khoát lên trên mức cao lịch sử ${roundNumber(resistance, 4)} (phủ nhận trạng thái đi ngang trong biên).`
    ].join(' ');

    return {
      bars: selectedBars,
      support,
      resistance,
      evidence,
      observation,
      invalidation
    };
  }

  function normalizeCloseShapeVector(bars) {
    const closes = bars.map((bar) => bar.close);
    let minClose = Infinity;
    let maxClose = -Infinity;
    for (let idx = 0; idx < closes.length; idx += 1) {
      if (closes[idx] < minClose) minClose = closes[idx];
      if (closes[idx] > maxClose) maxClose = closes[idx];
    }

    const span = maxClose - minClose;
    const isFlat = !Number.isFinite(span) || span <= 1e-12;
    if (isFlat) {
      return {
        isFlat: true,
        values: closes.map(() => 0.5)
      };
    }

    return {
      isFlat: false,
      values: closes.map((value) => (value - minClose) / span)
    };
  }

  function normalizeVolumeShapeVector(bars) {
    const volumes = [];
    for (let idx = 0; idx < bars.length; idx += 1) {
      const vol = bars[idx].volume;
      if (typeof vol !== 'number' || !Number.isFinite(vol) || vol < 0) {
        return null;
      }
      volumes.push(vol);
    }

    const mean = volumes.reduce((sum, val) => sum + val, 0) / volumes.length;
    if (!Number.isFinite(mean) || mean <= 0) {
      return {
        isFlat: true,
        values: volumes.map(() => 0.5)
      };
    }

    let minVol = Infinity;
    let maxVol = -Infinity;
    for (let idx = 0; idx < volumes.length; idx += 1) {
      if (volumes[idx] < minVol) minVol = volumes[idx];
      if (volumes[idx] > maxVol) maxVol = volumes[idx];
    }

    const span = maxVol - minVol;
    if (!Number.isFinite(span) || span <= 1e-12) {
      return {
        isFlat: true,
        values: volumes.map(() => 0.5)
      };
    }

    return {
      isFlat: false,
      values: volumes.map((val) => (val - minVol) / span)
    };
  }

  function computeRmsVectorDistance(vecA, vecB) {
    if (!vecA || !vecB || vecA.length !== vecB.length || vecA.length === 0) {
      return Infinity;
    }
    let sumSq = 0;
    for (let idx = 0; idx < vecA.length; idx += 1) {
      const diff = vecA[idx] - vecB[idx];
      sumSq += diff * diff;
    }
    return Math.sqrt(sumSq / vecA.length);
  }

  function computeWindowDistance(queryShape, queryVolShape, candidateBars) {
    const candidateShape = normalizeCloseShapeVector(candidateBars);
    let closeDistance;
    if (queryShape.isFlat && candidateShape.isFlat) {
      closeDistance = 0;
    } else if (queryShape.isFlat !== candidateShape.isFlat) {
      closeDistance = 1;
    } else {
      closeDistance = computeRmsVectorDistance(queryShape.values, candidateShape.values);
    }

    if (!Number.isFinite(closeDistance)) {
      return Infinity;
    }

    if (queryVolShape) {
      const candidateVolShape = normalizeVolumeShapeVector(candidateBars);
      if (candidateVolShape) {
        let volDistance;
        if (queryVolShape.isFlat && candidateVolShape.isFlat) {
          volDistance = 0;
        } else if (queryVolShape.isFlat !== candidateVolShape.isFlat) {
          volDistance = 0.5;
        } else {
          volDistance = computeRmsVectorDistance(queryVolShape.values, candidateVolShape.values);
        }
        if (Number.isFinite(volDistance)) {
          return roundNumber(closeDistance * 0.8 + volDistance * 0.2, 6);
        }
      }
    }

    return roundNumber(closeDistance, 6);
  }

  function cloneBarsSlice(bars, start, endInclusive) {
    const result = [];
    for (let idx = start; idx <= endInclusive; idx += 1) {
      const bar = bars[idx];
      result.push({
        timestamp: bar.timestamp,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume
      });
    }
    return result;
  }

  /**
   * findAnalogs(rawBars, { startIndex, endIndex, horizon = 5, limit = 5 } = {})
   * Finds historical non-overlapping windows matching the query window without future leakage.
   * Candidate windows must satisfy candidateEndIndex + horizon < queryStartIndex.
   * Does NOT claim similarity is win probability.
   */
  function findAnalogs(rawBars, options = {}) {
    if (!options || typeof options !== 'object') {
      return [];
    }

    const allNormalized = normalizeBars(rawBars);
    if (allNormalized.length === 0) {
      return [];
    }

    const rawHorizon = options.horizon === undefined ? DEFAULT_ANALOG_HORIZON : Number(options.horizon);
    const rawLimit = options.limit === undefined ? DEFAULT_ANALOG_LIMIT : Number(options.limit);

    if (!Number.isFinite(rawHorizon) || Math.trunc(rawHorizon) < 1) {
      return [];
    }
    if (!Number.isFinite(rawLimit) || Math.trunc(rawLimit) < 1) {
      return [];
    }

    const horizon = Math.trunc(rawHorizon);
    const limit = Math.trunc(rawLimit);

    let queryEnd = options.endIndex === undefined || options.endIndex === null
      ? allNormalized.length - 1
      : Number(options.endIndex);
    if (!Number.isFinite(queryEnd)) return [];
    queryEnd = Math.trunc(queryEnd);

    let queryStart = options.startIndex === undefined || options.startIndex === null
      ? queryEnd - DEFAULT_ANALOG_QUERY_BARS + 1
      : Number(options.startIndex);
    if (!Number.isFinite(queryStart)) return [];
    queryStart = Math.trunc(queryStart);

    if (queryStart < 0 && (options.startIndex === undefined || options.startIndex === null)) {
      queryStart = 0;
    }

    if (
      queryStart < 0
      || queryEnd < 0
      || queryStart >= allNormalized.length
      || queryEnd >= allNormalized.length
      || queryStart > queryEnd
    ) {
      return [];
    }

    const queryLength = queryEnd - queryStart + 1;
    if (queryLength < MIN_ANALOG_QUERY_BARS) {
      return [];
    }

    // Bound search space to at most MAX_ANALOG_SEARCH_BARS ending at queryEnd (never reading > queryEnd)
    const boundedFloorIndex = Math.max(0, queryEnd - MAX_ANALOG_SEARCH_BARS + 1);
    if (queryStart < boundedFloorIndex) {
      return [];
    }

    // Strict future leakage prevention: only access bars up to queryEnd
    const visibleBars = allNormalized.slice(0, queryEnd + 1);
    const queryBars = cloneBarsSlice(visibleBars, queryStart, queryEnd);
    const queryShape = normalizeCloseShapeVector(queryBars);
    const queryVolShape = normalizeVolumeShapeVector(queryBars);

    // Candidate [candStart, candEnd] of length queryLength must satisfy:
    // candEnd + horizon < queryStart  =>  candEnd <= queryStart - horizon - 1
    const maxCandidateEnd = queryStart - horizon - 1;
    const minCandidateStart = boundedFloorIndex;
    const maxCandidateStart = maxCandidateEnd - queryLength + 1;

    if (maxCandidateStart < minCandidateStart) {
      return [];
    }

    const candidates = [];
    for (let candStart = minCandidateStart; candStart <= maxCandidateStart; candStart += 1) {
      const candEnd = candStart + queryLength - 1;
      if (candEnd + horizon >= queryStart) {
        continue;
      }

      const sampleBars = cloneBarsSlice(visibleBars, candStart, candEnd);
      const futureBars = cloneBarsSlice(visibleBars, candEnd + 1, candEnd + horizon);
      if (sampleBars.length !== queryLength || futureBars.length !== horizon) {
        continue;
      }

      const distance = computeWindowDistance(queryShape, queryVolShape, sampleBars);
      if (!Number.isFinite(distance)) {
        continue;
      }

      const baseClose = sampleBars[sampleBars.length - 1].close;
      const horizonClose = futureBars[futureBars.length - 1].close;
      if (!Number.isFinite(baseClose) || baseClose <= 0 || !Number.isFinite(horizonClose)) {
        continue;
      }

      const futureReturnPct = roundNumber(((horizonClose - baseClose) / baseClose) * 100, 2);

      candidates.push({
        startIndex: candStart,
        endIndex: candEnd,
        distance,
        futureReturnPct,
        sampleBars,
        futureBars
      });
    }

    candidates.sort((left, right) => {
      if (left.distance !== right.distance) {
        return left.distance - right.distance;
      }
      return left.startIndex - right.startIndex;
    });

    const selected = [];
    for (let idx = 0; idx < candidates.length; idx += 1) {
      if (selected.length >= limit) break;
      const candidate = candidates[idx];
      const overlapsExisting = selected.some(
        (chosen) => !(candidate.endIndex < chosen.startIndex || chosen.endIndex < candidate.startIndex)
      );
      if (overlapsExisting) continue;
      selected.push(candidate);
    }

    return selected;
  }

  function extractPlanId(plan, index) {
    if (!plan || typeof plan !== 'object') return `plan_${index + 1}`;
    const rawId = plan.id ?? plan.plan_id ?? plan.planId;
    if (typeof rawId === 'string' && rawId.trim()) return rawId.trim();
    if (typeof rawId === 'number' && Number.isFinite(rawId)) return String(rawId);
    return `plan_${index + 1}`;
  }

  function extractPlanBias(plan) {
    if (!plan || typeof plan !== 'object') return 'unknown';
    const intended = String(plan.journal?.intended_action ?? plan.intended_action ?? '')
      .trim()
      .toLowerCase();
    if (intended === 'long') return 'bullish';
    if (intended === 'short') return 'bearish';

    const thesisSide = String(plan.thesis?.side ?? plan.side ?? '')
      .trim()
      .toLowerCase();
    if (thesisSide === 'buyers' || thesisSide === 'bullish' || thesisSide === 'long') return 'bullish';
    if (thesisSide === 'sellers' || thesisSide === 'bearish' || thesisSide === 'short') return 'bearish';
    if (thesisSide === 'balanced') return 'neutral';

    const raw = String(plan.directional_bias ?? plan.directionalBias ?? plan.bias ?? '')
      .trim()
      .toLowerCase();
    if (raw === 'bullish' || raw === 'long' || raw === 'up' || raw === 'buyers') return 'bullish';
    if (raw === 'bearish' || raw === 'short' || raw === 'down' || raw === 'sellers') return 'bearish';
    if (raw === 'neutral' || raw === 'watch' || raw === 'observe' || raw === 'sideways' || raw === 'flat' || raw === 'balanced') {
      return 'neutral';
    }
    if (intended === 'observe' || intended === 'skip') return 'neutral';
    return 'unknown';
  }

  function extractPlanEntryPrice(plan) {
    if (!plan || typeof plan !== 'object') return null;
    const journalZone = plan.journal?.entry_zone ?? plan.entry_zone ?? plan.entryZone;
    if (journalZone && typeof journalZone === 'object' && !Array.isArray(journalZone)) {
      const lower = toStrictPositiveNumber(journalZone.lower);
      const upper = toStrictPositiveNumber(journalZone.upper);
      if (lower != null && upper != null && lower <= upper) {
        return (lower + upper) / 2;
      }
    }
    const directEntry = toStrictPositiveNumber(
      plan.entry_price ?? plan.entryPrice ?? plan.entry_zone ?? plan.entryZone ?? plan.entry
    );
    if (directEntry != null) return directEntry;

    const confirmationPrice = toStrictPositiveNumber(plan.conditions?.confirmation?.price);
    if (confirmationPrice != null) return confirmationPrice;

    const anchorClose = toStrictPositiveNumber(plan.anchor?.close);
    if (anchorClose != null) return anchorClose;

    return null;
  }

  function extractPlanStopPrice(plan) {
    if (!plan || typeof plan !== 'object') return null;
    if (plan.journal && typeof plan.journal === 'object' && 'stop_price' in plan.journal) {
      return toStrictPositiveNumber(plan.journal.stop_price);
    }
    const directStop = toStrictPositiveNumber(
      plan.stop_price ?? plan.stopPrice ?? plan.stop_loss ?? plan.stopLoss ?? plan.stop
    );
    if (directStop != null) return directStop;

    return toStrictPositiveNumber(plan.conditions?.invalidation?.price);
  }

  function extractPlanTarget1(plan) {
    if (!plan || typeof plan !== 'object') return null;
    const journalTarget = toStrictPositiveNumber(plan.journal?.target_price);
    if (journalTarget != null) return journalTarget;

    if (Array.isArray(plan.targets) && plan.targets.length > 0) {
      const t0 = toStrictPositiveNumber(plan.targets[0]);
      if (t0 != null) return t0;
    }
    return toStrictPositiveNumber(
      plan.target_price ?? plan.targetPrice ?? plan.target_1 ?? plan.target1 ?? plan.target
    );
  }

  function isPlanSkipped(plan) {
    if (!plan || typeof plan !== 'object') return false;
    const intended = String(plan.journal?.intended_action ?? plan.intended_action ?? '')
      .trim()
      .toLowerCase();
    if (intended === 'skip') return true;
    const skipReason = String(plan.journal?.skip_reason ?? plan.skip_reason ?? '').trim();
    if (skipReason.length > 0) return true;
    const status = String(plan.status ?? '').trim().toLowerCase();
    return status === 'skipped' || status === 'cancelled' || status === 'canceled';
  }

  function computePlannedRiskReward(plan) {
    if (!plan || typeof plan !== 'object') return null;
    const entry = extractPlanEntryPrice(plan);
    const stop = extractPlanStopPrice(plan);
    const target = extractPlanTarget1(plan);
    const bias = extractPlanBias(plan);

    if (entry == null || stop == null || target == null) return null;

    if (bias === 'bearish') {
      const risk = stop - entry;
      const reward = entry - target;
      if (risk <= 0 || reward <= 0) return null;
      return roundNumber(reward / risk, 2);
    }

    if (bias === 'bullish') {
      const risk = entry - stop;
      const reward = target - entry;
      if (risk <= 0 || reward <= 0) return null;
      return roundNumber(reward / risk, 2);
    }

    return null;
  }

  function extractReviewPlanId(review) {
    if (!review || typeof review !== 'object') return '';
    const raw = review.plan_id ?? review.planId ?? review.setup_plan_id ?? review.id;
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
    if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
    return '';
  }

  function normalizeReviewOutcome(review) {
    const raw = String(review?.outcome ?? review?.status ?? '')
      .trim()
      .toLowerCase();
    if (
      raw === 'follow_through'
      || raw === 'failed'
      || raw === 'timed_out'
      || raw === 'skipped'
      || raw === 'open_or_unreviewed'
    ) {
      return raw;
    }
    return '';
  }

  /**
   * buildCoachReport(plans, reviews)
   * Evaluates setup-plan-engine and setup-review-engine records.
   * Never infers actual executed trades from plans; only inspects recorded intentions
   * (missing stop, planned risk/return, skipped plans, directional cases) and stored review metrics.
   */
  function buildCoachReport(plans, reviews) {
    const rawPlans = Array.isArray(plans)
      ? plans.filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      : [];
    const rawReviews = Array.isArray(reviews)
      ? reviews.filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      : [];

    const planCount = rawPlans.length;
    const reviewCount = rawReviews.length;
    const findings = [];
    const practiceSet = new Set();

    const addPracticeIds = (ids) => {
      for (let idx = 0; idx < ids.length; idx += 1) {
        if (ids[idx]) practiceSet.add(ids[idx]);
      }
    };

    if (planCount === 0 && reviewCount === 0) {
      findings.push({
        id: 'insufficient_sample',
        title: 'Chưa đủ mẫu kế hoạch và đánh giá để tổng hợp',
        detail: 'Mẫu hiện tại: 0 kế hoạch (planCount=0) và 0 bản đánh giá (reviewCount=0). Báo cáo chỉ phân tích ý định được ghi nhận trong kế hoạch và số liệu review đã lưu, không suy diễn giao dịch thực tế.',
        planIds: []
      });
      return {
        planCount: 0,
        reviewCount: 0,
        findings,
        practicePlanIds: []
      };
    }

    const normalizedPlans = rawPlans.map((plan, index) => {
      const id = extractPlanId(plan, index);
      const bias = extractPlanBias(plan);
      const entry = extractPlanEntryPrice(plan);
      const stop = extractPlanStopPrice(plan);
      const target1 = extractPlanTarget1(plan);
      const invalidation = String(
        plan.conditions?.invalidation?.label ?? plan.invalidation ?? ''
      ).trim();
      const status = String(plan.status ?? '').trim().toLowerCase();
      const skipped = isPlanSkipped(plan);
      const rr = computePlannedRiskReward(plan);
      return {
        id,
        bias,
        entry,
        stop,
        target1,
        invalidation,
        status,
        skipped,
        rr
      };
    });

    const reviewsByPlanId = new Map();
    for (let idx = 0; idx < rawReviews.length; idx += 1) {
      const review = rawReviews[idx];
      const planId = extractReviewPlanId(review);
      if (planId && !reviewsByPlanId.has(planId)) {
        reviewsByPlanId.set(planId, review);
      }
    }

    // 1. Missing stop loss or invalidation intention in directional plans
    const directionalPlans = normalizedPlans.filter((plan) => plan.bias === 'bullish' || plan.bias === 'bearish');
    const missingStopPlans = normalizedPlans.filter((plan) => {
      if (plan.bias === 'bullish' || plan.bias === 'bearish') {
        if (plan.stop == null) return true;
        if (plan.entry != null) {
          if (plan.bias === 'bullish' && plan.stop >= plan.entry) return true;
          if (plan.bias === 'bearish' && plan.stop <= plan.entry) return true;
        }
        return false;
      }
      return plan.stop == null && !plan.invalidation;
    });

    if (missingStopPlans.length > 0) {
      const ids = missingStopPlans.map((item) => item.id);
      addPracticeIds(ids);
      findings.push({
        id: 'missing_stop_intention',
        title: 'Kế hoạch thiếu mốc cắt lỗ (stop loss) hoặc điều kiện vô hiệu hợp lệ',
        detail: `Ghi nhận ${missingStopPlans.length}/${planCount} kế hoạch chưa xác định mốc cắt lỗ hợp lệ theo chiều kỳ vọng (cỡ mẫu n=${planCount} kế hoạch). Đây là ghi nhận về ý định lập kế hoạch, không suy diễn lệnh đã khớp thực tế.`,
        planIds: ids
      });
    }

    // 2. Planned risk/return ratio on plans with entry, stop, and target
    const plansWithRr = normalizedPlans.filter((plan) => plan.rr != null);
    const lowRrPlans = plansWithRr.filter((plan) => plan.rr < 1.5);
    const incompleteRrDirectional = directionalPlans.filter((plan) => plan.rr == null);

    if (lowRrPlans.length > 0 || incompleteRrDirectional.length > 0) {
      const ids = Array.from(new Set([
        ...lowRrPlans.map((item) => item.id),
        ...incompleteRrDirectional.map((item) => item.id)
      ]));
      addPracticeIds(ids);
      const avgRr = plansWithRr.length > 0
        ? roundNumber(plansWithRr.reduce((sum, item) => sum + item.rr, 0) / plansWithRr.length, 2)
        : null;
      const rrSummaryText = avgRr != null
        ? `Tỷ lệ R:R dự kiến trung bình đạt ${avgRr}R trên ${plansWithRr.length}/${planCount} kế hoạch đủ thông số`
        : `Có 0/${planCount} kế hoạch đủ bộ entry/stop/target hợp lệ để tính R:R dự kiến`;
      findings.push({
        id: 'planned_risk_return',
        title: 'Tỷ lệ lợi nhuận/rủi ro (R:R) dự kiến trên kế hoạch cần củng cố',
        detail: `${rrSummaryText}; có ${lowRrPlans.length} kế hoạch có R:R dự kiến < 1.5R và ${incompleteRrDirectional.length} kế hoạch có hướng chưa đủ mốc tính R:R (cỡ mẫu n=${planCount} kế hoạch). Số liệu phản ánh cấu trúc kế hoạch dự kiến, không phải kết quả giao dịch thực.`,
        planIds: ids
      });
    } else if (plansWithRr.length > 0) {
      const avgRr = roundNumber(plansWithRr.reduce((sum, item) => sum + item.rr, 0) / plansWithRr.length, 2);
      findings.push({
        id: 'planned_risk_return',
        title: 'Tỷ lệ lợi nhuận/rủi ro (R:R) dự kiến được thiết lập rõ ràng',
        detail: `Trên ${plansWithRr.length}/${planCount} kế hoạch có đủ entry, stop và target, R:R dự kiến trung bình đạt ${avgRr}R (cỡ mẫu n=${plansWithRr.length}). Đây là thông số ý định trên kế hoạch, không giả định lệnh thực tế đã vào.`,
        planIds: plansWithRr.map((item) => item.id)
      });
    }

    // 3. Directional distribution across recorded plans
    if (planCount > 0) {
      const bullishIds = normalizedPlans.filter((p) => p.bias === 'bullish').map((p) => p.id);
      const bearishIds = normalizedPlans.filter((p) => p.bias === 'bearish').map((p) => p.id);
      const neutralIds = normalizedPlans.filter((p) => p.bias === 'neutral' || p.bias === 'unknown').map((p) => p.id);
      findings.push({
        id: 'directional_cases',
        title: 'Phân bổ chiều hướng kỳ vọng (directional bias) trong các kế hoạch',
        detail: `Mẫu n=${planCount} kế hoạch ghi nhận: ${bullishIds.length} kịch bản tăng (bullish), ${bearishIds.length} kịch bản giảm (bearish), và ${neutralIds.length} kịch bản trung lập/quan sát (neutral/watch). Chỉ thống kê ý định đã lưu, không suy đoán lịch sử chỉnh sửa ngoài bản ghi hiện tại.`,
        planIds: normalizedPlans.map((p) => p.id)
      });
    }

    // 4. Skipped or unreviewed plans
    const skippedPlanIdsSet = new Set();
    for (let idx = 0; idx < normalizedPlans.length; idx += 1) {
      const plan = normalizedPlans[idx];
      if (plan.skipped) {
        skippedPlanIdsSet.add(plan.id);
      }
    }
    for (let idx = 0; idx < rawReviews.length; idx += 1) {
      const review = rawReviews[idx];
      const outcome = normalizeReviewOutcome(review);
      const planId = extractReviewPlanId(review);
      if (outcome === 'skipped' && planId) {
        skippedPlanIdsSet.add(planId);
      }
    }

    if (skippedPlanIdsSet.size > 0) {
      const skippedIds = Array.from(skippedPlanIdsSet);
      addPracticeIds(skippedIds);
      findings.push({
        id: 'skipped_plans',
        title: 'Các kế hoạch được ghi nhận bỏ qua (skipped)',
        detail: `Có ${skippedIds.length} kế hoạch được đánh dấu skipped trong tổng số ${planCount} kế hoạch và ${reviewCount} bản review. Việc ghi nhận kế hoạch bỏ qua giúp đối chiếu kịch bản mà không gán ghép thành lệnh giao dịch thực tế.`,
        planIds: skippedIds
      });
    }

    // 5. Stored review metrics (outcome counts, MFE, MAE)
    if (reviewCount > 0) {
      const followThroughIds = [];
      const failedIds = [];
      const timedOutIds = [];
      const adverseExcursionIds = [];
      const mfeValues = [];
      const maeValues = [];
      const allReviewedPlanIds = [];

      for (let idx = 0; idx < rawReviews.length; idx += 1) {
        const review = rawReviews[idx];
        const planId = extractReviewPlanId(review) || `review_${idx + 1}`;
        allReviewedPlanIds.push(planId);

        const outcome = normalizeReviewOutcome(review);
        if (outcome === 'follow_through') followThroughIds.push(planId);
        if (outcome === 'failed') failedIds.push(planId);
        if (outcome === 'timed_out') timedOutIds.push(planId);

        const rawMfe = review.mfe_percent ?? review.mfePercent;
        const rawMae = review.mae_percent ?? review.maePercent;
        const mfe = rawMfe !== null && rawMfe !== undefined && rawMfe !== '' ? Number(rawMfe) : NaN;
        const mae = rawMae !== null && rawMae !== undefined && rawMae !== '' ? Number(rawMae) : NaN;

        if (Number.isFinite(mfe) && mfe >= 0) mfeValues.push(mfe);
        if (Number.isFinite(mae) && mae >= 0) maeValues.push(mae);

        if (
          outcome === 'failed'
          || outcome === 'timed_out'
          || (Number.isFinite(mfe) && Number.isFinite(mae) && mae > mfe)
        ) {
          adverseExcursionIds.push(planId);
        }
      }

      addPracticeIds(adverseExcursionIds);

      const avgMfe = mfeValues.length > 0
        ? roundNumber(mfeValues.reduce((sum, val) => sum + val, 0) / mfeValues.length, 2)
        : null;
      const avgMae = maeValues.length > 0
        ? roundNumber(maeValues.reduce((sum, val) => sum + val, 0) / maeValues.length, 2)
        : null;

      const excursionDetail = avgMfe != null && avgMae != null
        ? `MFE trung bình ${avgMfe}% và MAE trung bình ${avgMae}% (n=${ Math.min(mfeValues.length, maeValues.length) } bản ghi có MFE/MAE).`
        : 'Chưa đủ thông số MFE/MAE định lượng trong một số bản ghi.';

      findings.push({
        id: 'stored_review_metrics',
        title: 'Tổng hợp kết quả hậu kiểm (setup review) đã lưu',
        detail: `Trên cỡ mẫu n=${reviewCount} bản review đã lưu: ${followThroughIds.length} đi đúng kịch bản (follow_through), ${failedIds.length} chạm mốc vô hiệu (failed), ${timedOutIds.length} hết thời gian quan sát (timed_out). ${excursionDetail} Số liệu chỉ phản ánh biến động của kịch bản được đánh giá, không suy diễn thời điểm khớp lệnh thực tế.`,
        planIds: Array.from(new Set(adverseExcursionIds.length > 0 ? adverseExcursionIds : allReviewedPlanIds))
      });
    } else if (planCount > 0) {
      const unreviewedIds = normalizedPlans.map((item) => item.id);
      addPracticeIds(unreviewedIds);
      findings.push({
        id: 'missing_reviews',
        title: 'Chưa có bản ghi hậu kiểm (setup review) cho các kế hoạch hiện tại',
        detail: `Đã ghi nhận n=${planCount} kế hoạch nhưng có 0 bản review (reviewCount=0). Hãy cập nhật hậu kiểm để theo dõi MFE/MAE và kết quả kịch bản.`,
        planIds: unreviewedIds
      });
    }

    if (planCount < 3 || reviewCount < 3) {
      const sampleIds = normalizedPlans.map((item) => item.id);
      findings.push({
        id: 'small_sample_notice',
        title: 'Lưu ý cỡ mẫu nhỏ khi đọc thống kê huấn luyện',
        detail: `Cỡ mẫu hiện tại (planCount=${planCount}, reviewCount=${reviewCount}) còn nhỏ (< 3 bản ghi), chỉ nên dùng để rà soát từng kịch bản cụ thể thay vì kết luận xu hướng dài hạn.`,
        planIds: sampleIds
      });
    }

    return {
      planCount,
      reviewCount,
      findings,
      practicePlanIds: Array.from(practiceSet)
    };
  }

  function createEntryDescriptor(payload) {
    const entryObj = {
      price: payload.entryPrice,
      entryPrice: payload.entryPrice,
      effectiveEntryPrice: payload.effectiveEntryPrice,
      index: payload.entryBarIndex,
      entryIndex: payload.entryBarIndex,
      decisionIndex: payload.decisionIndex,
      timestamp: payload.entryTimestamp,
      decisionTimestamp: payload.decisionTimestamp,
      stop: payload.stop,
      target: payload.target,
      risk: payload.riskPerUnit,
      feeBps: payload.feeBps,
      slippageBps: payload.slippageBps,
      horizon: payload.horizon
    };

    return entryObj;
  }

  function computeLongExitMetrics(entryPrice, exitPrice, stopPrice, feeBps, slippageBps) {
    const slipRate = slippageBps / 10000;
    const effectiveEntry = entryPrice * (1 + slipRate);
    const effectiveExit = exitPrice * (1 - slipRate);
    const grossAfterSlippagePct = ((effectiveExit - effectiveEntry) / effectiveEntry) * 100;
    const roundTripFeePct = (feeBps * 2) / 100;
    const netReturnPct = grossAfterSlippagePct - roundTripFeePct;

    const initialRiskPct = ((entryPrice - stopPrice) / entryPrice) * 100;
    const rMultiple = initialRiskPct > 0 ? netReturnPct / initialRiskPct : 0;

    return {
      exitPrice: roundNumber(exitPrice, 6),
      returnPct: roundNumber(netReturnPct, 4),
      rMultiple: roundNumber(rMultiple, 4)
    };
  }

  function simulateLongScenario(postDecisionBars, decisionIndex, entryPrice, stopPrice, targetPrice, horizon, feeBps, slippageBps, scenarioSpec) {
    const maxOffset = Math.min(postDecisionBars.length - 1, horizon);

    // Note: postDecisionBars[0] is decision bar (entryIndex), postDecisionBars[1] is entry bar (entryIndex + 1)
    for (let offset = 1; offset <= maxOffset; offset += 1) {
      const bar = postDecisionBars[offset];
      const absoluteBarIndex = decisionIndex + offset;

      const openStops = bar.open <= stopPrice;
      const openTargets = targetPrice != null && bar.open >= targetPrice;
      const lowStops = bar.low <= stopPrice;
      const highTargets = targetPrice != null && bar.high >= targetPrice;

      // 1. Adverse opening gap at or below stop (conservative: check stop gap first)
      if (openStops) {
        const fillPrice = bar.open;
        const metrics = computeLongExitMetrics(entryPrice, fillPrice, stopPrice, feeBps, slippageBps);
        return {
          name: scenarioSpec.name,
          exitPrice: metrics.exitPrice,
          returnPct: metrics.returnPct,
          rMultiple: metrics.rMultiple,
          reason: bar.open < stopPrice ? 'stop_gap' : 'stop',
          exitIndex: absoluteBarIndex
        };
      }

      // 2. Favorable opening gap at or above target (only when open > stopPrice)
      if (openTargets) {
        // Even if open >= target, check if same bar also pierced stop and we treat open fill vs intrabar ambiguity:
        // If the bar opens at/above target, a limit/stop-limit or market-if-touched at open fills at open unless intrabar conservative rule applies when low <= stop.
        // For strict conservative same-bar stop+target rule: if low <= stop AND high >= target on the same bar, stop wins first!
        if (lowStops && highTargets) {
          const metrics = computeLongExitMetrics(entryPrice, stopPrice, stopPrice, feeBps, slippageBps);
          return {
            name: scenarioSpec.name,
            exitPrice: metrics.exitPrice,
            returnPct: metrics.returnPct,
            rMultiple: metrics.rMultiple,
            reason: 'stop_ambiguous_same_bar',
            exitIndex: absoluteBarIndex
          };
        }
        const fillPrice = bar.open;
        const metrics = computeLongExitMetrics(entryPrice, fillPrice, stopPrice, feeBps, slippageBps);
        return {
          name: scenarioSpec.name,
          exitPrice: metrics.exitPrice,
          returnPct: metrics.returnPct,
          rMultiple: metrics.rMultiple,
          reason: bar.open > targetPrice ? 'target_gap' : 'target',
          exitIndex: absoluteBarIndex
        };
      }

      // 3. Same-bar intrabar touch of BOTH stop and target -> conservative stop first
      if (lowStops && highTargets) {
        const metrics = computeLongExitMetrics(entryPrice, stopPrice, stopPrice, feeBps, slippageBps);
        return {
          name: scenarioSpec.name,
          exitPrice: metrics.exitPrice,
          returnPct: metrics.returnPct,
          rMultiple: metrics.rMultiple,
          reason: 'stop_ambiguous_same_bar',
          exitIndex: absoluteBarIndex
        };
      }

      // 4. Intrabar stop hit
      if (lowStops) {
        const metrics = computeLongExitMetrics(entryPrice, stopPrice, stopPrice, feeBps, slippageBps);
        return {
          name: scenarioSpec.name,
          exitPrice: metrics.exitPrice,
          returnPct: metrics.returnPct,
          rMultiple: metrics.rMultiple,
          reason: 'stop',
          exitIndex: absoluteBarIndex
        };
      }

      // 5. Intrabar target hit
      if (highTargets) {
        const metrics = computeLongExitMetrics(entryPrice, targetPrice, stopPrice, feeBps, slippageBps);
        return {
          name: scenarioSpec.name,
          exitPrice: metrics.exitPrice,
          returnPct: metrics.returnPct,
          rMultiple: metrics.rMultiple,
          reason: 'target',
          exitIndex: absoluteBarIndex
        };
      }
    }

    // 6. Hold to horizon expiration (or end of available data if shorter than horizon)
    const finalBar = postDecisionBars[maxOffset];
    const finalBarIndex = decisionIndex + maxOffset;
    const fillPrice = finalBar.close;
    const metrics = computeLongExitMetrics(entryPrice, fillPrice, stopPrice, feeBps, slippageBps);
    return {
      name: scenarioSpec.name,
      exitPrice: metrics.exitPrice,
      returnPct: metrics.returnPct,
      rMultiple: metrics.rMultiple,
      reason: maxOffset >= horizon ? 'horizon' : 'end_of_data',
      exitIndex: finalBarIndex
    };
  }

  function buildExitErrorResult(errors) {
    const list = Array.isArray(errors) ? errors : [String(errors || 'Tham số đầu vào không hợp lệ.')];
    return {
      entry: null,
      rows: [],
      error: list.join(' '),
      errors: list
    };
  }

  /**
   * compareExits(rawBars, { entryIndex, stop, target, feeBps = 0, slippageBps = 0, horizon = 20 })
   * Deterministic LONG hypothetical exit comparison:
   * - Enters at next bar open (entryIndex + 1) after decision bar entryIndex
   * - Never peeks at pre-decision bars (< entryIndex)
   * - Evaluates 4 scenarios: original target, 1R, 2R, hold horizon
   * - Conservative stop-first resolution on same-bar stop+target touch, handles adverse gaps,
   *   and applies feeBps + slippageBps on both entry and exit sides.
   */
  function compareExits(rawBars, options = {}) {
    const errors = [];

    if (!options || typeof options !== 'object') {
      return buildExitErrorResult(['Cấu hình tham số thoát lệnh (options) không hợp lệ.']);
    }

    const normalized = normalizeBars(rawBars);
    if (normalized.length < 2) {
      return buildExitErrorResult(['Dữ liệu nến không đủ (cần ít nhất 2 nến hợp lệ để vào lệnh ở nến kế tiếp sau quyết định).']);
    }

    const rawDecisionIndex = options.entryIndex;
    if (rawDecisionIndex === undefined || rawDecisionIndex === null || rawDecisionIndex === '' || typeof rawDecisionIndex === 'boolean') {
      errors.push('Thiếu chỉ số nến quyết định (entryIndex).');
    }

    const decisionIndex = Number(rawDecisionIndex);
    if (!Number.isInteger(decisionIndex) || decisionIndex < 0) {
      errors.push('entryIndex phải là số nguyên không âm.');
    } else if (decisionIndex >= normalized.length - 1) {
      errors.push(`entryIndex (${decisionIndex}) phải nhỏ hơn chỉ số nến cuối (${normalized.length - 1}) để có nến mở cửa kế tiếp.`);
    }

    const stopPrice = toStrictPositiveNumber(options.stop);
    if (stopPrice == null) {
      errors.push('Mức cắt lỗ (stop) phải là số dương (> 0).');
    }

    const targetPrice = toStrictPositiveNumber(options.target);
    if (targetPrice == null) {
      errors.push('Mức chốt lời (target) phải là số dương (> 0).');
    }

    const rawFeeBps = options.feeBps === undefined ? 0 : options.feeBps;
    const rawSlippageBps = options.slippageBps === undefined ? 0 : options.slippageBps;
    const rawHorizon = options.horizon === undefined ? DEFAULT_EXIT_HORIZON : options.horizon;

    const feeBps = typeof rawFeeBps === 'boolean' || rawFeeBps === '' || rawFeeBps === null ? NaN : Number(rawFeeBps);
    const slippageBps = typeof rawSlippageBps === 'boolean' || rawSlippageBps === '' || rawSlippageBps === null ? NaN : Number(rawSlippageBps);
    const horizon = typeof rawHorizon === 'boolean' || rawHorizon === '' || rawHorizon === null ? NaN : Number(rawHorizon);

    if (!Number.isFinite(feeBps) || feeBps < 0) {
      errors.push('Chi phí giao dịch (feeBps) phải là số không âm (>= 0).');
    }
    if (!Number.isFinite(slippageBps) || slippageBps < 0) {
      errors.push('Độ trượt giá (slippageBps) phải là số không âm (>= 0).');
    }
    if (!Number.isFinite(horizon) || Math.trunc(horizon) < 1) {
      errors.push('Kỳ hạn nắm giữ (horizon) phải là số nguyên dương (>= 1).');
    }

    if (errors.length > 0) {
      return buildExitErrorResult(errors);
    }

    const horizonBars = Math.trunc(horizon);

    // Never peek at bars prior to decisionIndex
    const postDecisionBars = normalized.slice(decisionIndex);
    const decisionBar = postDecisionBars[0];
    const entryBar = postDecisionBars[1];
    const entryBarIndex = decisionIndex + 1;
    const entryPrice = entryBar.open;

    if (!(stopPrice < entryPrice)) {
      errors.push(`Mức cắt lỗ stop (${stopPrice}) phải nhỏ hơn giá mở cửa vào lệnh kế tiếp entry (${entryPrice}) cho kịch bản LONG.`);
    }
    if (!(targetPrice > entryPrice)) {
      errors.push(`Mức chốt lời target (${targetPrice}) phải lớn hơn giá mở cửa vào lệnh kế tiếp entry (${entryPrice}) cho kịch bản LONG.`);
    }

    if (errors.length > 0) {
      return buildExitErrorResult(errors);
    }

    const riskPerUnit = entryPrice - stopPrice;
    const target1R = entryPrice + riskPerUnit;
    const target2R = entryPrice + riskPerUnit * 2;
    const effectiveEntryPrice = roundNumber(entryPrice * (1 + slippageBps / 10000), 6);

    const scenarioSpecs = [
      { name: 'original_target', targetPrice },
      { name: '1R', targetPrice: target1R },
      { name: '2R', targetPrice: target2R },
      { name: 'hold_horizon', targetPrice: null }
    ];

    const rows = scenarioSpecs.map((spec) =>
      simulateLongScenario(
        postDecisionBars,
        decisionIndex,
        entryPrice,
        stopPrice,
        spec.targetPrice,
        horizonBars,
        feeBps,
        slippageBps,
        spec
      )
    );

    const entry = createEntryDescriptor({
      entryPrice,
      effectiveEntryPrice,
      entryBarIndex,
      decisionIndex,
      entryTimestamp: entryBar.timestamp,
      decisionTimestamp: decisionBar.timestamp,
      stop: stopPrice,
      target: targetPrice,
      riskPerUnit: roundNumber(riskPerUnit, 6),
      feeBps,
      slippageBps,
      horizon: horizonBars
    });

    return {
      entry,
      rows
    };
  }

  return Object.freeze({
    normalizeBars,
    analyzeWindow,
    findAnalogs,
    buildCoachReport,
    compareExits
  });
});
