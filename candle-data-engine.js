(function (globalScope) {
  "use strict";

  const CANDLE_SCHEMA_VERSION = "finpilot-candle-v1";
  const TICK_SCHEMA_VERSION = "finpilot-market-tick-v1";
  const DEFAULT_TIME_ZONE = "Asia/Ho_Chi_Minh";
  const DEFAULT_FRESHNESS_MS = 15000;
  const DEFAULT_MAX_AGGREGATED_CANDLES_PER_SYMBOL = 512;
  const DEFAULT_AGGREGATOR_RETENTION_MS = 400 * 24 * 60 * 60 * 1000;
  const MAX_GAP_SCAN = 500;
  const DEFAULT_TRADING_SESSIONS = Object.freeze([
    Object.freeze({ name: "morning", start: "09:00", end: "11:30" }),
    Object.freeze({ name: "afternoon", start: "13:00", end: "15:00" })
  ]);
  const VOLUME_MODE = Object.freeze({
    CUMULATIVE: "cumulative",
    DELTA: "delta",
    UNKNOWN: "unknown"
  });
  const formatterCache = new Map();

  function validateCandle(raw, options = {}) {
    const input = isRecord(raw) ? raw : {};
    const errors = [];
    const symbol = normalizeSymbol(input.symbol ?? options.symbol);
    const timeframe = normalizeTimeframe(input.timeframe ?? options.timeframe);
    const timestampMs = parseTimestampMs(
      input.timestamp ?? input.start_time ?? input.startTime ?? input.time
    );
    const open = toFiniteNumber(input.open ?? input.o);
    const high = toFiniteNumber(input.high ?? input.h);
    const low = toFiniteNumber(input.low ?? input.l);
    const close = toFiniteNumber(input.close ?? input.c);
    const volume = toFiniteNumber(input.volume ?? input.v);

    if (!symbol) errors.push("invalid_symbol");
    if (!timeframe) errors.push("invalid_timeframe");
    if (timestampMs === null) errors.push("invalid_timestamp");
    if (open === null || open <= 0) errors.push("invalid_open");
    if (high === null || high <= 0) errors.push("invalid_high");
    if (low === null || low <= 0) errors.push("invalid_low");
    if (close === null || close <= 0) errors.push("invalid_close");
    if (volume === null || volume < 0) errors.push("invalid_volume");
    if (high !== null && low !== null && high < low) errors.push("high_below_low");
    if (high !== null && open !== null && high < open) errors.push("high_below_open");
    if (high !== null && close !== null && high < close) errors.push("high_below_close");
    if (low !== null && open !== null && low > open) errors.push("low_above_open");
    if (low !== null && close !== null && low > close) errors.push("low_above_close");

    if (errors.length) {
      return { valid: false, errors: uniqueStrings(errors), candle: null };
    }

    const endTimeMs = resolveCandleEndTime(timestampMs, timeframe, input, options);
    const provenance = buildProvenance(input.provenance, {
      provider: input.provider ?? options.provider,
      transport: input.transport ?? options.transport,
      source: input.source ?? options.source,
      eventTime: input.event_time ?? input.eventTime ?? input.timestamp,
      receivedTime: input.received_time ?? input.receivedTime ?? options.receivedTime
    });
    const qualityFlags = uniqueStrings([
      ...(Array.isArray(input.quality_flags) ? input.quality_flags : []),
      ...(Array.isArray(options.qualityFlags) ? options.qualityFlags : [])
    ]);
    const candle = {
      schema_version: CANDLE_SCHEMA_VERSION,
      symbol,
      timeframe,
      timestamp: toIso(timestampMs),
      start_time: toIso(timestampMs),
      end_time: endTimeMs === null ? null : toIso(endTimeMs),
      open,
      high,
      low,
      close,
      volume,
      is_final: typeof input.is_final === "boolean"
        ? input.is_final
        : typeof options.isFinal === "boolean"
          ? options.isFinal
          : true,
      provenance,
      quality_flags: qualityFlags
    };
    const freshnessOptions = isRecord(options.freshness) ? options.freshness : null;
    if (freshnessOptions) {
      candle.freshness = assessFreshness(
        provenance.received_at ?? provenance.event_at ?? candle.timestamp,
        freshnessOptions
      );
    }
    return { valid: true, errors: [], candle };
  }

  function normalizeCandle(raw, options = {}) {
    return validateCandle(raw, options).candle;
  }

  function normalizeCandleSeries(rawBars, options = {}) {
    const input = Array.isArray(rawBars) ? rawBars : [];
    const invalid = [];
    const mismatches = [];
    const duplicates = [];
    const candidates = [];
    let expectedSymbol = normalizeSymbol(options.symbol);
    let expectedTimeframe = normalizeTimeframe(options.timeframe);

    input.forEach((raw, index) => {
      const result = validateCandle(raw, options);
      if (!result.valid) {
        invalid.push({ index, errors: result.errors });
        return;
      }
      const candle = result.candle;
      expectedSymbol = expectedSymbol || candle.symbol;
      expectedTimeframe = expectedTimeframe || candle.timeframe;
      if (candle.symbol !== expectedSymbol || candle.timeframe !== expectedTimeframe) {
        mismatches.push({
          type: "series_identity_mismatch",
          index,
          expected_symbol: expectedSymbol,
          actual_symbol: candle.symbol,
          expected_timeframe: expectedTimeframe,
          actual_timeframe: candle.timeframe
        });
        return;
      }
      candidates.push({ candle, index });
    });

    candidates.sort((left, right) => (
      Date.parse(left.candle.timestamp) - Date.parse(right.candle.timestamp)
      || left.index - right.index
    ));
    const deduped = [];
    for (const candidate of candidates) {
      const previous = deduped[deduped.length - 1];
      if (!previous || previous.candle.timestamp !== candidate.candle.timestamp) {
        deduped.push(candidate);
        continue;
      }
      const conflictFields = candleConflictFields(previous.candle, candidate.candle);
      duplicates.push({
        timestamp: candidate.candle.timestamp,
        first_index: previous.index,
        duplicate_index: candidate.index,
        conflict_fields: conflictFields
      });
      if (conflictFields.length) {
        mismatches.push({
          type: "duplicate_value_mismatch",
          timestamp: candidate.candle.timestamp,
          fields: conflictFields
        });
      }
      if (shouldReplaceDuplicate(previous.candle, candidate.candle, options.duplicatePolicy)) {
        deduped[deduped.length - 1] = candidate;
      }
    }

    const bars = deduped.map((entry) => entry.candle);
    const gaps = detectNormalizedGaps(bars, options);
    return {
      bars,
      diagnostics: {
        input_count: input.length,
        output_count: bars.length,
        invalid_count: invalid.length,
        duplicate_count: duplicates.length,
        mismatch_count: mismatches.length,
        gap_count: gaps.length,
        invalid,
        duplicates,
        mismatches,
        gaps
      }
    };
  }

  function normalizeCandles(rawBars, options = {}) {
    return normalizeCandleSeries(rawBars, options).bars;
  }

  function detectSeriesIssues(rawBars, options = {}) {
    return normalizeCandleSeries(rawBars, options).diagnostics;
  }

  function normalizeOhlcvArrays(payload, options = {}) {
    const data = isRecord(payload?.data) ? payload.data : isRecord(payload) ? payload : {};
    const arrays = {
      timestamp: arrayField(data, ["t", "timestamp", "timestamps", "time"]),
      open: arrayField(data, ["o", "open"]),
      high: arrayField(data, ["h", "high"]),
      low: arrayField(data, ["l", "low"]),
      close: arrayField(data, ["c", "close"]),
      volume: arrayField(data, ["v", "volume"])
    };
    const lengths = Object.fromEntries(
      Object.entries(arrays).map(([field, values]) => [field, values ? values.length : null])
    );
    const missingFields = Object.entries(arrays)
      .filter(([, values]) => !values)
      .map(([field]) => field);
    const presentLengths = Object.values(lengths).filter(Number.isInteger);
    const arrayLengthMismatch = presentLengths.length > 0 && new Set(presentLengths).size > 1;
    const diagnostics = {
      lengths,
      missing_fields: missingFields,
      array_length_mismatch: arrayLengthMismatch,
      errors: []
    };
    if (missingFields.length) diagnostics.errors.push("missing_ohlcv_arrays");
    if (arrayLengthMismatch) diagnostics.errors.push("array_length_mismatch");
    if (diagnostics.errors.length && options.strictLengths !== false) {
      return { bars: [], diagnostics };
    }

    const count = presentLengths.length ? Math.min(...presentLengths) : 0;
    const rawBars = [];
    for (let index = 0; index < count; index += 1) {
      rawBars.push({
        symbol: options.symbol ?? data.symbol,
        timeframe: options.timeframe ?? data.timeframe,
        timestamp: arrays.timestamp?.[index],
        open: arrays.open?.[index],
        high: arrays.high?.[index],
        low: arrays.low?.[index],
        close: arrays.close?.[index],
        volume: arrays.volume?.[index],
        provider: options.provider,
        transport: options.transport ?? "rest",
        source: options.source,
        is_final: options.isFinal !== false
      });
    }
    const normalized = normalizeCandleSeries(rawBars, options);
    diagnostics.normalization = normalized.diagnostics;
    return { bars: normalized.bars, diagnostics };
  }

  function normalizeTick(raw, options = {}) {
    if (!isRecord(raw)) return null;
    const symbol = normalizeSymbol(raw.symbol ?? raw.sym ?? raw.ticker ?? options.symbol);
    const price = toFiniteNumber(
      raw.price ?? raw.matched_price ?? raw.last_price ?? raw.lastPrice ?? raw.close
    );
    const volume = toFiniteNumber(raw.volume ?? raw.total_volume ?? raw.totalVolume ?? raw.vol);
    const receivedTimeMs = parseTimestampMs(
      raw.received_time ?? raw.receivedTime ?? raw.captured_at ?? raw.capturedAt
        ?? options.receivedTime ?? options.now
    );
    const eventTimeMs = parseTimestampMs(
      raw.event_time ?? raw.eventTime ?? raw.exchange_time ?? raw.exchangeTime
        ?? raw.timestamp ?? raw.ts ?? options.eventTime ?? receivedTimeMs
    );
    if (!symbol || price === null || price <= 0 || eventTimeMs === null || receivedTimeMs === null) {
      return null;
    }
    if (volume !== null && volume < 0) return null;
    const volumeMode = normalizeVolumeMode(raw.volume_mode ?? raw.volumeMode ?? options.volumeMode);
    const sequence = normalizeSequence(raw.sequence ?? raw.seq ?? raw.sequence_number);
    const provenance = buildProvenance(raw.provenance, {
      provider: raw.provider ?? options.provider,
      transport: raw.transport ?? options.transport,
      source: raw.source ?? options.source,
      eventTime: eventTimeMs,
      receivedTime: receivedTimeMs
    });
    return {
      schema_version: TICK_SCHEMA_VERSION,
      symbol,
      price,
      matched_price: price,
      volume,
      volume_mode: volumeMode,
      change_percent: toFiniteNumber(raw.change_percent ?? raw.changePercent),
      bid_volume: nonNegativeNumberOrNull(raw.bid_volume ?? raw.bidVolume),
      ask_volume: nonNegativeNumberOrNull(raw.ask_volume ?? raw.askVolume),
      event_time: toIso(eventTimeMs),
      event_time_ms: eventTimeMs,
      received_time: toIso(receivedTimeMs),
      received_time_ms: receivedTimeMs,
      sequence,
      provider: provenance.provider,
      transport: provenance.transport,
      source: provenance.source,
      provenance,
      quality_flags: uniqueStrings(raw.quality_flags)
    };
  }

  function buildProvenance(raw, defaults = {}) {
    const input = isRecord(raw) ? raw : {};
    return {
      provider: normalizeMetadataValue(input.provider ?? defaults.provider) ?? "unknown",
      transport: normalizeMetadataValue(input.transport ?? defaults.transport) ?? "unknown",
      source: normalizeMetadataValue(input.source ?? defaults.source) ?? "unknown",
      event_at: isoOrNull(input.event_at ?? input.eventTime ?? defaults.eventTime),
      received_at: isoOrNull(input.received_at ?? input.receivedTime ?? defaults.receivedTime)
    };
  }

  function assessFreshness(value, options = {}) {
    const observedAtMs = parseTimestampMs(
      isRecord(value)
        ? value.received_time ?? value.received_at ?? value.event_time ?? value.event_at ?? value.timestamp
        : value
    );
    const nowMs = parseTimestampMs(options.now ?? Date.now());
    const maxAgeMs = nonNegativeNumberOrNull(options.maxAgeMs) ?? DEFAULT_FRESHNESS_MS;
    if (observedAtMs === null || nowMs === null) {
      return { status: "unknown", age_ms: null, max_age_ms: maxAgeMs, observed_at: null };
    }
    const ageMs = nowMs - observedAtMs;
    const futureToleranceMs = nonNegativeNumberOrNull(options.futureToleranceMs) ?? 1000;
    return {
      status: ageMs < -futureToleranceMs ? "future" : ageMs > maxAgeMs ? "stale" : "fresh",
      age_ms: ageMs,
      max_age_ms: maxAgeMs,
      observed_at: toIso(observedAtMs)
    };
  }

  function mergeMarketSnapshots(wsSnapshot, domSnapshot, options = {}) {
    const now = options.now ?? Date.now();
    const wsTicks = normalizeSnapshotEntries(wsSnapshot, {
      provider: options.wsProvider ?? "iboard",
      transport: "websocket",
      source: "ws",
      volumeMode: options.wsVolumeMode ?? VOLUME_MODE.CUMULATIVE,
      now
    });
    const domTicks = normalizeSnapshotEntries(domSnapshot, {
      provider: options.domProvider ?? "iboard",
      transport: "dom",
      source: "dom",
      volumeMode: options.domVolumeMode ?? VOLUME_MODE.CUMULATIVE,
      now
    });
    const groups = new Map();
    for (const tick of [...wsTicks, ...domTicks]) {
      if (!groups.has(tick.symbol)) groups.set(tick.symbol, []);
      groups.get(tick.symbol).push(tick);
    }

    const ticks = [];
    const bySymbol = {};
    const diagnostics = {
      ws_symbols: uniqueStrings(wsTicks.map((tick) => tick.symbol)),
      dom_symbols: uniqueStrings(domTicks.map((tick) => tick.symbol)),
      selected_sources: {},
      stale_symbols: []
    };
    for (const [symbol, candidates] of groups.entries()) {
      candidates.sort(compareSnapshotCandidates);
      const primary = candidates[candidates.length - 1];
      const merged = { ...primary };
      const fieldSources = { price: primary.source };
      for (const field of ["volume", "change_percent", "bid_volume", "ask_volume"]) {
        if (merged[field] !== null && merged[field] !== undefined) {
          fieldSources[field] = primary.source;
          continue;
        }
        for (let index = candidates.length - 2; index >= 0; index -= 1) {
          if (candidates[index][field] !== null && candidates[index][field] !== undefined) {
            merged[field] = candidates[index][field];
            fieldSources[field] = candidates[index].source;
            break;
          }
        }
      }
      const maxAgeMs = primary.source === "ws"
        ? options.wsMaxAgeMs ?? options.maxAgeMs ?? DEFAULT_FRESHNESS_MS
        : options.domMaxAgeMs ?? options.maxAgeMs ?? DEFAULT_FRESHNESS_MS;
      merged.freshness = assessFreshness(primary, { now, maxAgeMs });
      merged.field_sources = fieldSources;
      merged.candidate_sources = uniqueStrings(candidates.map((tick) => tick.source));
      merged.quality_flags = uniqueStrings([
        ...primary.quality_flags,
        ...(merged.freshness.status === "stale" ? ["stale_snapshot"] : [])
      ]);
      if (merged.freshness.status === "stale") diagnostics.stale_symbols.push(symbol);
      diagnostics.selected_sources[symbol] = primary.source;
      ticks.push(merged);
      bySymbol[symbol] = merged;
    }
    ticks.sort((left, right) => left.symbol.localeCompare(right.symbol));
    diagnostics.stale_symbols.sort();
    return { ticks, by_symbol: bySymbol, diagnostics };
  }

  function getCandleBucket(value, timeframeInput, options = {}) {
    const timestampMs = parseTimestampMs(value);
    const timeframe = normalizeTimeframe(timeframeInput);
    const spec = timeframeSpec(timeframe);
    if (timestampMs === null || !spec) return null;
    const timeZone = options.timeZone || DEFAULT_TIME_ZONE;
    const parts = getZonedParts(timestampMs, timeZone);
    if (!parts) return null;

    if (spec.kind === "day") {
      const startMs = zonedDateTimeToEpoch({ ...parts, hour: 0, minute: 0, second: 0 }, timeZone);
      const next = addZonedDays(parts, 1, timeZone, 0);
      return buildBucket(timeframe, timeZone, startMs, next, "day", null, false);
    }
    if (spec.kind === "week") {
      const localDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
      const dayOfWeek = localDate.getUTCDay();
      const daysSinceMonday = (dayOfWeek + 6) % 7;
      const monday = addZonedDays(parts, -daysSinceMonday, timeZone, 0);
      const mondayParts = getZonedParts(monday, timeZone);
      const nextMonday = addZonedDays(mondayParts, 7, timeZone, 0);
      return buildBucket(timeframe, timeZone, monday, nextMonday, "week", null, false);
    }
    if (spec.kind === "month") {
      const startMs = zonedDateTimeToEpoch({
        ...parts,
        day: 1,
        hour: 0,
        minute: 0,
        second: 0
      }, timeZone);
      const nextMonth = new Date(Date.UTC(parts.year, parts.month, 1));
      const endMs = zonedDateTimeToEpoch({
        year: nextMonth.getUTCFullYear(),
        month: nextMonth.getUTCMonth() + 1,
        day: 1,
        hour: 0,
        minute: 0,
        second: 0
      }, timeZone);
      return buildBucket(timeframe, timeZone, startMs, endMs, "month", null, false);
    }

    const sessionAware = options.sessionAware !== false;
    const localMinute = parts.hour * 60 + parts.minute + (parts.second / 60);
    if (!sessionAware) {
      const startMinute = Math.floor(localMinute / spec.minutes) * spec.minutes;
      const startMs = zonedDateTimeToEpoch({
        ...parts,
        hour: Math.floor(startMinute / 60),
        minute: startMinute % 60,
        second: 0
      }, timeZone);
      return buildBucket(
        timeframe,
        timeZone,
        startMs,
        startMs + spec.duration_ms,
        "continuous",
        null,
        false
      );
    }

    const sessions = normalizeSessions(options.sessions);
    for (let index = 0; index < sessions.length; index += 1) {
      const session = sessions[index];
      if (localMinute < session.start_minute || localMinute >= session.end_minute) continue;
      const offset = localMinute - session.start_minute;
      const bucketOffset = Math.floor(offset / spec.minutes) * spec.minutes;
      const bucketStartMinute = session.start_minute + bucketOffset;
      const bucketEndMinute = Math.min(bucketStartMinute + spec.minutes, session.end_minute);
      const startMs = localMinuteToEpoch(parts, bucketStartMinute, timeZone);
      const endMs = localMinuteToEpoch(parts, bucketEndMinute, timeZone);
      return buildBucket(
        timeframe,
        timeZone,
        startMs,
        endMs,
        session.name,
        index,
        bucketEndMinute - bucketStartMinute < spec.minutes
      );
    }
    return null;
  }

  function getNextBucketStart(value, timeframeInput, options = {}) {
    const timeframe = normalizeTimeframe(timeframeInput);
    const spec = timeframeSpec(timeframe);
    const bucket = getCandleBucket(value, timeframe, options);
    if (!spec || !bucket) return null;
    if (spec.kind === "day") {
      return toIso(nextTradingDayStart(Date.parse(bucket.start_time), options.timeZone || DEFAULT_TIME_ZONE));
    }
    if (spec.kind === "week") return bucket.end_time;
    if (spec.kind === "month") return bucket.end_time;
    if (options.sessionAware === false) return bucket.end_time;

    const timeZone = options.timeZone || DEFAULT_TIME_ZONE;
    const sessions = normalizeSessions(options.sessions);
    const parts = getZonedParts(Date.parse(bucket.start_time), timeZone);
    const session = sessions[bucket.session_index];
    const endMinute = zonedMinute(Date.parse(bucket.end_time), timeZone);
    if (session && endMinute < session.end_minute) return bucket.end_time;
    if (bucket.session_index !== null && bucket.session_index + 1 < sessions.length) {
      return toIso(localMinuteToEpoch(parts, sessions[bucket.session_index + 1].start_minute, timeZone));
    }
    return toIso(nextTradingSessionStart(parts, sessions[0].start_minute, timeZone));
  }

  function createTickToCandleAggregator(options = {}) {
    const timeframe = normalizeTimeframe(options.timeframe);
    if (!timeframe) throw new Error("A valid timeframe is required.");
    const settings = {
      timeframe,
      timeZone: options.timeZone || DEFAULT_TIME_ZONE,
      sessions: options.sessions,
      sessionAware: options.sessionAware !== false,
      provider: options.provider,
      transport: options.transport,
      source: options.source,
      volumeMode: normalizeVolumeMode(options.volumeMode),
      freshnessMs: nonNegativeNumberOrNull(options.freshnessMs) ?? DEFAULT_FRESHNESS_MS,
      maxCandlesPerSymbol: normalizePositiveInteger(
        options.maxCandlesPerSymbol,
        DEFAULT_MAX_AGGREGATED_CANDLES_PER_SYMBOL
      ),
      retentionMs: nonNegativeNumberOrNull(options.retentionMs) ?? DEFAULT_AGGREGATOR_RETENTION_MS
    };
    const candleMap = new Map();
    const candleKeysBySymbol = new Map();
    const currentBucketBySymbol = new Map();
    const lastSignatureBySymbol = new Map();
    const volumeStateBySymbol = new Map();
    const diagnostics = {
      accepted_ticks: 0,
      rejected_ticks: 0,
      duplicate_ticks: 0,
      out_of_order_ticks: 0,
      late_ticks: 0,
      outside_session_ticks: 0,
      volume_resets: 0,
      pruned_candles: 0,
      events: []
    };

    function ingestTick(raw, overrides = {}) {
      const tick = normalizeTick(raw, {
        provider: overrides.provider ?? settings.provider,
        transport: overrides.transport ?? settings.transport,
        source: overrides.source ?? settings.source,
        volumeMode: overrides.volumeMode ?? settings.volumeMode,
        now: overrides.now ?? options.now ?? Date.now(),
        receivedTime: overrides.receivedTime,
        eventTime: overrides.eventTime
      });
      if (!tick) return reject("invalid_tick", null);
      const signature = tickSignature(tick);
      if (lastSignatureBySymbol.get(tick.symbol) === signature) {
        diagnostics.duplicate_ticks += 1;
        return reject("duplicate_tick", tick);
      }
      const bucket = getCandleBucket(tick.event_time_ms, timeframe, settings);
      if (!bucket) {
        diagnostics.outside_session_ticks += 1;
        return reject("outside_session", tick);
      }

      const bucketStartMs = Date.parse(bucket.start_time);
      const currentStartMs = currentBucketBySymbol.get(tick.symbol);
      if (currentStartMs !== undefined && bucketStartMs < currentStartMs) {
        diagnostics.late_ticks += 1;
        diagnostics.out_of_order_ticks += 1;
        recordDiagnostic("late_tick", tick, bucket.start_time);
        return reject("late_tick", tick);
      }
      if (currentStartMs === undefined || bucketStartMs > currentStartMs) {
        finalizeOlderCandles(tick.symbol, bucketStartMs, tick.received_time);
        currentBucketBySymbol.set(tick.symbol, bucketStartMs);
      }

      const key = candleKey(tick.symbol, timeframe, bucketStartMs);
      let candle = candleMap.get(key);
      const order = tickOrder(tick);
      const outOfOrder = candle ? compareOrders(order, candle._last_order) < 0 : false;
      if (outOfOrder) {
        diagnostics.out_of_order_ticks += 1;
        recordDiagnostic("out_of_order_tick", tick, bucket.start_time);
      }
      const volumeResult = calculateVolumeContribution(tick, bucket, outOfOrder);
      if (!candle) {
        candle = createAggregateCandle(tick, bucket, volumeResult.contribution);
        candleMap.set(key, candle);
        if (!candleKeysBySymbol.has(tick.symbol)) {
          candleKeysBySymbol.set(tick.symbol, []);
        }
        candleKeysBySymbol.get(tick.symbol).push(key);
      } else {
        updateAggregateCandle(candle, tick, order, volumeResult.contribution, outOfOrder);
      }
      if (volumeResult.reset) {
        diagnostics.volume_resets += 1;
        addQualityFlag(candle, "cumulative_volume_reset");
        recordDiagnostic("cumulative_volume_reset", tick, bucket.start_time);
      }
      lastSignatureBySymbol.set(tick.symbol, signature);
      diagnostics.accepted_ticks += 1;
      pruneSymbolCandles(tick.symbol, tick.event_time_ms);
      return { accepted: true, reason: outOfOrder ? "out_of_order_merged" : "accepted", tick, candle: cloneCandle(candle) };
    }

    function calculateVolumeContribution(tick, bucket, outOfOrder) {
      if (tick.volume === null || outOfOrder) return { contribution: 0, reset: false };
      const mode = tick.volume_mode === VOLUME_MODE.UNKNOWN ? settings.volumeMode : tick.volume_mode;
      if (mode === VOLUME_MODE.DELTA) return { contribution: tick.volume, reset: false };
      if (mode !== VOLUME_MODE.CUMULATIVE) return { contribution: 0, reset: false };
      const sessionDate = zonedDateKey(tick.event_time_ms, settings.timeZone);
      const state = volumeStateBySymbol.get(tick.symbol);
      if (!state || state.session_date !== sessionDate) {
        volumeStateBySymbol.set(tick.symbol, {
          session_date: sessionDate,
          value: tick.volume,
          order: tickOrder(tick)
        });
        return { contribution: tick.volume, reset: false };
      }
      if (compareOrders(tickOrder(tick), state.order) < 0) return { contribution: 0, reset: false };
      const reset = tick.volume < state.value;
      const contribution = reset ? tick.volume : tick.volume - state.value;
      state.value = tick.volume;
      state.order = tickOrder(tick);
      return { contribution, reset };
    }

    function finalizeOlderCandles(symbol, nextBucketStartMs, finalizedAt) {
      for (const key of candleKeysBySymbol.get(symbol) || []) {
        const candle = candleMap.get(key);
        if (candle && Date.parse(candle.start_time) < nextBucketStartMs) {
          candle.is_final = true;
          candle.finalized_at = finalizedAt;
        }
      }
    }

    function finalizeThrough(value) {
      const cutoffMs = parseTimestampMs(value);
      if (cutoffMs === null) return 0;
      let finalized = 0;
      for (const candle of candleMap.values()) {
        if (!candle.is_final && Date.parse(candle.end_time) <= cutoffMs) {
          candle.is_final = true;
          candle.finalized_at = toIso(cutoffMs);
          finalized += 1;
        }
      }
      for (const symbol of candleKeysBySymbol.keys()) {
        pruneSymbolCandles(symbol, cutoffMs);
      }
      return finalized;
    }

    function getCandles(query = {}) {
      const hasSymbolQuery = query.symbol !== undefined && query.symbol !== null && query.symbol !== "";
      const symbol = hasSymbolQuery ? normalizeSymbol(query.symbol) : null;
      if (hasSymbolQuery && !symbol) return [];
      const candles = symbol
        ? (candleKeysBySymbol.get(symbol) || []).map((key) => candleMap.get(key)).filter(Boolean)
        : [...candleMap.values()].sort((left, right) => Date.parse(left.start_time) - Date.parse(right.start_time));
      return candles
        .filter((candle) => query.includePartial !== false || candle.is_final)
        .map(cloneCandle);
    }

    function getDiagnostics() {
      return {
        ...diagnostics,
        retained_candles: candleMap.size,
        retained_symbols: candleKeysBySymbol.size,
        max_candles_per_symbol: settings.maxCandlesPerSymbol,
        retention_ms: settings.retentionMs,
        events: diagnostics.events.map((event) => ({ ...event }))
      };
    }

    function pruneSymbolCandles(symbol, referenceMs) {
      const keys = candleKeysBySymbol.get(symbol);
      if (!keys?.length) return 0;
      const currentBucketStart = currentBucketBySymbol.get(symbol);
      const cutoffMs = Number.isFinite(referenceMs) ? referenceMs - settings.retentionMs : null;
      let pruned = 0;
      while (keys.length) {
        const key = keys[0];
        const candle = candleMap.get(key);
        if (!candle) {
          keys.shift();
          continue;
        }
        const candleStartMs = Date.parse(candle.start_time);
        const overCount = keys.length > settings.maxCandlesPerSymbol;
        const pastRetention = cutoffMs !== null && Date.parse(candle.end_time) <= cutoffMs;
        if (candleStartMs === currentBucketStart || (!overCount && !pastRetention)) {
          break;
        }
        keys.shift();
        candleMap.delete(key);
        pruned += 1;
      }
      if (!keys.length) candleKeysBySymbol.delete(symbol);
      diagnostics.pruned_candles += pruned;
      return pruned;
    }

    function reject(reason, tick, count = true) {
      if (count) diagnostics.rejected_ticks += 1;
      return { accepted: false, reason, tick, candle: null };
    }

    function recordDiagnostic(type, tick, bucketStart) {
      if (diagnostics.events.length >= 100) diagnostics.events.shift();
      diagnostics.events.push({
        type,
        symbol: tick.symbol,
        event_time: tick.event_time,
        received_time: tick.received_time,
        sequence: tick.sequence,
        bucket_start: bucketStart
      });
    }

    return Object.freeze({ ingestTick, finalizeThrough, getCandles, getDiagnostics });
  }

  function reconcileCandles(restInput, builtInput, options = {}) {
    const rest = normalizeCandle(restInput, {
      symbol: options.symbol,
      timeframe: options.timeframe,
      provider: options.restProvider ?? "rest",
      transport: "rest",
      source: "rest"
    });
    const built = normalizeCandle(builtInput, {
      symbol: options.symbol,
      timeframe: options.timeframe,
      provider: options.builtProvider ?? "tick_aggregator",
      transport: options.builtTransport ?? "websocket",
      source: "built"
    });
    if (!rest || !built) {
      return {
        status: "not_comparable",
        matched: false,
        errors: [!rest ? "invalid_rest_candle" : null, !built ? "invalid_built_candle" : null].filter(Boolean),
        differences: {},
        quality_flags: ["reconciliation_not_comparable"]
      };
    }
    const identityMismatch = [];
    if (rest.symbol !== built.symbol) identityMismatch.push("symbol");
    if (rest.timeframe !== built.timeframe) identityMismatch.push("timeframe");
    if (rest.timestamp !== built.timestamp) identityMismatch.push("timestamp");
    const differences = {};
    const mismatchedFields = [];
    for (const field of ["open", "high", "low", "close", "volume"]) {
      const fieldOptions = field === "volume"
        ? {
          absoluteTolerance: options.volumeAbsoluteTolerance ?? 0,
          relativeTolerance: options.volumeRelativeTolerance ?? 0
        }
        : {
          absoluteTolerance: options.priceAbsoluteTolerance ?? 0,
          relativeTolerance: options.priceRelativeTolerance ?? 0
        };
      differences[field] = compareNumericValues(rest[field], built[field], fieldOptions);
      if (!differences[field].within_tolerance) mismatchedFields.push(field);
    }
    const matched = identityMismatch.length === 0 && mismatchedFields.length === 0;
    return {
      status: matched ? "matched" : "mismatch",
      matched,
      identity_mismatch: identityMismatch,
      mismatched_fields: mismatchedFields,
      differences,
      quality_flags: matched
        ? []
        : uniqueStrings([
          ...identityMismatch.map((field) => `rest_built_${field}_mismatch`),
          ...mismatchedFields.map((field) => `rest_built_${field}_mismatch`)
        ])
    };
  }

  function reconcileCandleSeries(restBars, builtBars, options = {}) {
    const rest = normalizeCandles(restBars, options);
    const built = normalizeCandles(builtBars, options);
    const restByKey = new Map(rest.map((bar) => [seriesCandleKey(bar), bar]));
    const builtByKey = new Map(built.map((bar) => [seriesCandleKey(bar), bar]));
    const keys = uniqueStrings([...restByKey.keys(), ...builtByKey.keys()]).sort();
    const matches = [];
    const missingFromRest = [];
    const missingFromBuilt = [];
    for (const key of keys) {
      if (!restByKey.has(key)) {
        missingFromRest.push(key);
      } else if (!builtByKey.has(key)) {
        missingFromBuilt.push(key);
      } else {
        matches.push({ key, result: reconcileCandles(restByKey.get(key), builtByKey.get(key), options) });
      }
    }
    return {
      matched: !missingFromRest.length
        && !missingFromBuilt.length
        && matches.every((entry) => entry.result.matched),
      matches,
      missing_from_rest: missingFromRest,
      missing_from_built: missingFromBuilt
    };
  }

  function createAggregateCandle(tick, bucket, volume) {
    const provenance = {
      providers: uniqueStrings([tick.provider]),
      transports: uniqueStrings([tick.transport]),
      sources: uniqueStrings([tick.source]),
      first_received_at: tick.received_time,
      last_received_at: tick.received_time
    };
    return {
      schema_version: CANDLE_SCHEMA_VERSION,
      symbol: tick.symbol,
      timeframe: bucket.timeframe,
      timestamp: bucket.start_time,
      start_time: bucket.start_time,
      end_time: bucket.end_time,
      open: tick.price,
      high: tick.price,
      low: tick.price,
      close: tick.price,
      volume,
      is_final: false,
      session: bucket.session,
      tick_count: 1,
      first_event_time: tick.event_time,
      last_event_time: tick.event_time,
      last_sequence: tick.sequence,
      provenance,
      freshness: null,
      quality_flags: uniqueStrings(tick.quality_flags),
      _first_order: tickOrder(tick),
      _last_order: tickOrder(tick)
    };
  }

  function updateAggregateCandle(candle, tick, order, volumeContribution, outOfOrder) {
    candle.high = Math.max(candle.high, tick.price);
    candle.low = Math.min(candle.low, tick.price);
    candle.volume += volumeContribution;
    candle.tick_count += 1;
    if (compareOrders(order, candle._first_order) < 0) {
      candle.open = tick.price;
      candle.first_event_time = tick.event_time;
      candle._first_order = order;
    }
    if (compareOrders(order, candle._last_order) >= 0) {
      candle.close = tick.price;
      candle.last_event_time = tick.event_time;
      candle.last_sequence = tick.sequence;
      candle._last_order = order;
    }
    if (outOfOrder) addQualityFlag(candle, "out_of_order_tick_merged");
    candle.provenance.providers = uniqueStrings([...candle.provenance.providers, tick.provider]);
    candle.provenance.transports = uniqueStrings([...candle.provenance.transports, tick.transport]);
    candle.provenance.sources = uniqueStrings([...candle.provenance.sources, tick.source]);
    if (Date.parse(tick.received_time) < Date.parse(candle.provenance.first_received_at)) {
      candle.provenance.first_received_at = tick.received_time;
    }
    if (Date.parse(tick.received_time) > Date.parse(candle.provenance.last_received_at)) {
      candle.provenance.last_received_at = tick.received_time;
    }
    candle.quality_flags = uniqueStrings([...candle.quality_flags, ...tick.quality_flags]);
  }

  function cloneCandle(candle) {
    const clone = {
      ...candle,
      provenance: {
        ...candle.provenance,
        providers: [...candle.provenance.providers],
        transports: [...candle.provenance.transports],
        sources: [...candle.provenance.sources]
      },
      quality_flags: [...candle.quality_flags]
    };
    delete clone._first_order;
    delete clone._last_order;
    return clone;
  }

  function normalizeSnapshotEntries(snapshot, defaults) {
    const metadata = isRecord(snapshot) ? snapshot : {};
    let entries = [];
    if (Array.isArray(snapshot)) {
      entries = snapshot;
    } else if (Array.isArray(metadata.ticks)) {
      entries = metadata.ticks;
    } else if (Array.isArray(metadata.items)) {
      entries = metadata.items;
    } else if (Array.isArray(metadata.quotes)) {
      entries = metadata.quotes;
    } else if (isRecord(snapshot)) {
      entries = Object.entries(snapshot)
        .filter(([key, value]) => !["captured_at", "capturedAt", "provider", "transport", "source"].includes(key) && isRecord(value))
        .map(([symbol, value]) => ({ symbol, ...value }));
    }
    const receivedTime = metadata.captured_at ?? metadata.capturedAt ?? metadata.received_time ?? defaults.now;
    return entries.map((entry) => normalizeTick(entry, {
      provider: entry.provider ?? metadata.provider ?? defaults.provider,
      transport: entry.transport ?? metadata.transport ?? defaults.transport,
      source: entry.source ?? metadata.source ?? defaults.source,
      volumeMode: entry.volume_mode ?? defaults.volumeMode,
      receivedTime,
      eventTime: entry.event_time ?? entry.timestamp ?? receivedTime,
      now: defaults.now
    })).filter(Boolean);
  }

  function compareSnapshotCandidates(left, right) {
    return left.event_time_ms - right.event_time_ms
      || left.received_time_ms - right.received_time_ms
      || sourcePriority(left.source) - sourcePriority(right.source);
  }

  function sourcePriority(source) {
    if (source === "ws") return 2;
    if (source === "dom") return 1;
    return 0;
  }

  function detectNormalizedGaps(bars, options) {
    const gaps = [];
    for (let index = 1; index < bars.length; index += 1) {
      const previous = bars[index - 1];
      const current = bars[index];
      let expected = getNextBucketStart(previous.timestamp, previous.timeframe, options);
      if (!expected || Date.parse(current.timestamp) <= Date.parse(expected)) continue;
      const missing = [];
      let scans = 0;
      while (expected && Date.parse(expected) < Date.parse(current.timestamp) && scans < MAX_GAP_SCAN) {
        missing.push(expected);
        expected = getNextBucketStart(expected, previous.timeframe, options);
        scans += 1;
      }
      if (missing.length) {
        gaps.push({
          after: previous.timestamp,
          before: current.timestamp,
          missing_count: missing.length,
          missing_timestamps: missing,
          truncated: scans >= MAX_GAP_SCAN
        });
      }
    }
    return gaps;
  }

  function buildBucket(timeframe, timeZone, startMs, endMs, session, sessionIndex, isShort) {
    return {
      timeframe,
      time_zone: timeZone,
      start_time: toIso(startMs),
      end_time: toIso(endMs),
      session,
      session_index: sessionIndex,
      is_short_session_bucket: isShort
    };
  }

  function resolveCandleEndTime(timestampMs, timeframe, input, options) {
    const explicit = parseTimestampMs(input.end_time ?? input.endTime);
    if (explicit !== null && explicit > timestampMs) return explicit;
    const bucket = getCandleBucket(timestampMs, timeframe, options);
    if (bucket) return Date.parse(bucket.end_time);
    const spec = timeframeSpec(timeframe);
    return spec?.duration_ms ? timestampMs + spec.duration_ms : null;
  }

  function timeframeSpec(value) {
    const timeframe = normalizeTimeframe(value);
    if (!timeframe) return null;
    if (timeframe === "1D") return { kind: "day", duration_ms: 86400000 };
    if (timeframe === "1W") return { kind: "week", duration_ms: 7 * 86400000 };
    if (timeframe === "1M") return { kind: "month", duration_ms: null };
    const minutes = Number(timeframe.slice(0, -1));
    return { kind: "minute", minutes, duration_ms: minutes * 60000 };
  }

  function normalizeTimeframe(value) {
    if (value === null || value === undefined) return null;
    const raw = String(value).trim();
    if (!raw) return null;
    if (/^\d{1,4}$/.test(raw) && Number(raw) > 0) return `${Number(raw)}m`;
    const minute = raw.match(/^(\d{1,4})\s*m$/)
      || raw.match(/^(\d{1,4})\s*(?:min|mins|minute|minutes)$/i);
    if (minute && Number(minute[1]) > 0) return `${Number(minute[1])}m`;
    const hour = raw.match(/^(\d{1,3})\s*(?:h|hr|hour|hours)$/i);
    if (hour && Number(hour[1]) > 0) return `${Number(hour[1]) * 60}m`;
    const upper = raw.toUpperCase();
    if (upper === "D" || upper === "1D" || upper === "DAY") return "1D";
    if (upper === "W" || upper === "1W" || upper === "WEEK") return "1W";
    if (raw === "M" || upper === "1M" || upper === "MONTH") return "1M";
    return null;
  }

  function normalizePositiveInteger(value, fallback) {
    const number = toFiniteNumber(value);
    return number !== null && number >= 2 ? Math.floor(number) : fallback;
  }

  function normalizeSessions(rawSessions) {
    const input = Array.isArray(rawSessions) && rawSessions.length
      ? rawSessions
      : DEFAULT_TRADING_SESSIONS;
    return input.map((session, index) => {
      const startMinute = parseClockMinute(session.start);
      const endMinute = parseClockMinute(session.end);
      if (startMinute === null || endMinute === null || endMinute <= startMinute) return null;
      return {
        name: normalizeMetadataValue(session.name) ?? `session_${index + 1}`,
        start_minute: startMinute,
        end_minute: endMinute
      };
    }).filter(Boolean).sort((left, right) => left.start_minute - right.start_minute);
  }

  function parseClockMinute(value) {
    const match = String(value || "").match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour < 0 || hour > 24 || minute < 0 || minute > 59) return null;
    if (hour === 24 && minute !== 0) return null;
    return hour * 60 + minute;
  }

  function getZonedParts(value, timeZone) {
    const timestampMs = parseTimestampMs(value);
    if (timestampMs === null) return null;
    const formatter = getFormatter(timeZone);
    const values = Object.fromEntries(
      formatter.formatToParts(new Date(timestampMs))
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value])
    );
    return {
      year: Number(values.year),
      month: Number(values.month),
      day: Number(values.day),
      hour: Number(values.hour) % 24,
      minute: Number(values.minute),
      second: Number(values.second)
    };
  }

  function getFormatter(timeZone) {
    if (!formatterCache.has(timeZone)) {
      formatterCache.set(timeZone, new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23"
      }));
    }
    return formatterCache.get(timeZone);
  }

  function zonedDateTimeToEpoch(parts, timeZone) {
    const desiredUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour || 0,
      parts.minute || 0,
      parts.second || 0
    );
    let candidate = desiredUtc;
    for (let index = 0; index < 3; index += 1) {
      const actual = getZonedParts(candidate, timeZone);
      if (!actual) return null;
      const actualUtc = Date.UTC(
        actual.year,
        actual.month - 1,
        actual.day,
        actual.hour,
        actual.minute,
        actual.second
      );
      const adjustment = desiredUtc - actualUtc;
      candidate += adjustment;
      if (adjustment === 0) break;
    }
    return candidate;
  }

  function localMinuteToEpoch(parts, minuteOfDay, timeZone) {
    if (minuteOfDay >= 1440) {
      const next = addZonedDays(parts, 1, timeZone, minuteOfDay - 1440);
      return next;
    }
    return zonedDateTimeToEpoch({
      year: parts.year,
      month: parts.month,
      day: parts.day,
      hour: Math.floor(minuteOfDay / 60),
      minute: minuteOfDay % 60,
      second: 0
    }, timeZone);
  }

  function addZonedDays(parts, dayDelta, timeZone, minuteOfDay = null) {
    const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + dayDelta));
    const minute = minuteOfDay === null ? parts.hour * 60 + parts.minute : minuteOfDay;
    return zonedDateTimeToEpoch({
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: Math.floor(minute / 60),
      minute: minute % 60,
      second: minuteOfDay === null ? parts.second : 0
    }, timeZone);
  }

  function nextTradingSessionStart(parts, startMinute, timeZone) {
    let dayDelta = 1;
    while (dayDelta <= 8) {
      const localDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + dayDelta));
      const day = localDate.getUTCDay();
      if (day !== 0 && day !== 6) return addZonedDays(parts, dayDelta, timeZone, startMinute);
      dayDelta += 1;
    }
    return addZonedDays(parts, 1, timeZone, startMinute);
  }

  function nextTradingDayStart(value, timeZone) {
    const parts = getZonedParts(value, timeZone);
    return nextTradingSessionStart(parts, 0, timeZone);
  }

  function zonedMinute(value, timeZone) {
    const parts = getZonedParts(value, timeZone);
    return parts ? parts.hour * 60 + parts.minute : null;
  }

  function zonedDateKey(value, timeZone) {
    const parts = getZonedParts(value, timeZone);
    return parts
      ? `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`
      : null;
  }

  function candleConflictFields(left, right) {
    return ["open", "high", "low", "close", "volume", "is_final"]
      .filter((field) => left[field] !== right[field]);
  }

  function shouldReplaceDuplicate(existing, candidate, policy) {
    if (policy === "first") return false;
    const existingReceived = parseTimestampMs(existing.provenance?.received_at);
    const candidateReceived = parseTimestampMs(candidate.provenance?.received_at);
    if (existingReceived !== null || candidateReceived !== null) {
      return (candidateReceived ?? -Infinity) >= (existingReceived ?? -Infinity);
    }
    return true;
  }

  function arrayField(data, names) {
    for (const name of names) {
      if (Array.isArray(data[name])) return data[name];
    }
    return null;
  }

  function compareNumericValues(expected, actual, options) {
    const absolute = Math.abs(actual - expected);
    const relative = expected === 0 ? (absolute === 0 ? 0 : Infinity) : absolute / Math.abs(expected);
    const withinTolerance = absolute <= options.absoluteTolerance || relative <= options.relativeTolerance;
    return {
      rest: expected,
      built: actual,
      absolute_difference: absolute,
      relative_difference: relative,
      within_tolerance: withinTolerance
    };
  }

  function tickOrder(tick) {
    return {
      event_time_ms: tick.event_time_ms,
      sequence: tick.sequence,
      received_time_ms: tick.received_time_ms
    };
  }

  function compareOrders(left, right) {
    if (!right) return 1;
    const eventDifference = left.event_time_ms - right.event_time_ms;
    if (eventDifference) return eventDifference;
    if (typeof left.sequence === "number" && typeof right.sequence === "number") {
      const sequenceDifference = left.sequence - right.sequence;
      if (sequenceDifference) return sequenceDifference;
    } else if (left.sequence !== null && right.sequence !== null && left.sequence !== right.sequence) {
      return String(left.sequence).localeCompare(String(right.sequence));
    }
    return left.received_time_ms - right.received_time_ms;
  }

  function tickSignature(tick) {
    return [tick.symbol, tick.event_time_ms, tick.sequence, tick.price, tick.volume, tick.volume_mode].join("|");
  }

  function candleKey(symbol, timeframe, startMs) {
    return `${symbol}|${timeframe}|${startMs}`;
  }

  function seriesCandleKey(candle) {
    return `${candle.symbol}|${candle.timeframe}|${candle.timestamp}`;
  }

  function addQualityFlag(candle, flag) {
    candle.quality_flags = uniqueStrings([...candle.quality_flags, flag]);
  }

  function normalizeSymbol(value) {
    if (value === null || value === undefined) return null;
    const symbol = String(value).replace(/^[A-Z]+:/i, "").trim().toUpperCase();
    return /^[A-Z0-9._-]{2,16}$/.test(symbol) ? symbol : null;
  }

  function normalizeSequence(value) {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "number") {
      return Number.isSafeInteger(value) && value >= 0 ? value : null;
    }
    const text = String(value).trim();
    if (!text || text.length > 128) return null;
    if (/^\d+$/.test(text)) {
      const number = Number(text);
      return Number.isSafeInteger(number) ? number : text;
    }
    return /^[A-Za-z0-9._:-]+$/.test(text) ? text : null;
  }

  function normalizeVolumeMode(value) {
    const mode = String(value || "").trim().toLowerCase();
    if (["cumulative", "accumulated", "total"].includes(mode)) return VOLUME_MODE.CUMULATIVE;
    if (["delta", "trade", "incremental"].includes(mode)) return VOLUME_MODE.DELTA;
    return VOLUME_MODE.UNKNOWN;
  }

  function normalizeMetadataValue(value) {
    const text = String(value ?? "").trim().toLowerCase();
    return text && text.length <= 80 && /^[a-z0-9._:-]+$/.test(text) ? text : null;
  }

  function toFiniteNumber(value) {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    const cleaned = String(value).replace(/[,\s]/g, "");
    if (!/^[-+]?\d+(?:\.\d+)?$/.test(cleaned)) return null;
    const number = Number(cleaned);
    return Number.isFinite(number) ? number : null;
  }

  function nonNegativeNumberOrNull(value) {
    const number = toFiniteNumber(value);
    return number !== null && number >= 0 ? number : null;
  }

  function parseTimestampMs(value) {
    if (value instanceof Date) {
      const result = value.getTime();
      return Number.isFinite(result) ? result : null;
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return null;
      return Math.abs(value) < 100000000000 ? value * 1000 : value;
    }
    if (typeof value !== "string" || !value.trim()) return null;
    const text = value.trim();
    if (/^-?\d+(?:\.\d+)?$/.test(text)) return parseTimestampMs(Number(text));
    const result = Date.parse(text);
    return Number.isFinite(result) ? result : null;
  }

  function isoOrNull(value) {
    const timestampMs = parseTimestampMs(value);
    return timestampMs === null ? null : toIso(timestampMs);
  }

  function toIso(value) {
    return new Date(value).toISOString();
  }

  function uniqueStrings(values) {
    if (!Array.isArray(values)) return [];
    return [...new Set(values.filter((value) => typeof value === "string" && value.trim()).map((value) => value.trim()))];
  }

  function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  const api = {
    CANDLE_SCHEMA_VERSION,
    TICK_SCHEMA_VERSION,
    DEFAULT_TIME_ZONE,
    DEFAULT_FRESHNESS_MS,
    DEFAULT_MAX_AGGREGATED_CANDLES_PER_SYMBOL,
    DEFAULT_AGGREGATOR_RETENTION_MS,
    DEFAULT_TRADING_SESSIONS,
    VOLUME_MODE,
    normalizeTimeframe,
    validateCandle,
    normalizeCandle,
    normalizeCandles,
    normalizeCandleSeries,
    detectSeriesIssues,
    normalizeOhlcvArrays,
    normalizeTick,
    buildProvenance,
    assessFreshness,
    mergeMarketSnapshots,
    getCandleBucket,
    getNextBucketStart,
    createTickToCandleAggregator,
    reconcileCandles,
    reconcileCandleSeries
  };

  globalScope.FinPilotCandleDataEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
