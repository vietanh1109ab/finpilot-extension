(function (globalScope) {
  "use strict";

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: false,
    emailEnabled: false,
    email: "",
    webhookUrl: "",
    sharedSecret: "",
    sampleIntervalMs: 2000,
    priceMovePct: 0.8,
    volumeSpikeRatio: 2.5,
    imbalanceRatio: 2,
    imbalanceConfirmSnapshots: 3,
    confirmationMovePct: 0.2,
    levelDistancePct: 0.4,
    cooldownMinutes: 15,
    signalConfirmSnapshots: 2,
    emailSeverity: "strong",
    emailMode: "smart",
    emailWatchlist: [],
    emailMinVolumeRatio: 3,
    emailMinPriceMovePct: 0.7,
    emailCooldownMinutes: 45,
    emailHourlyLimit: 3,
    emailDailyLimit: 8,
    emailGroupMinutes: 5
  });

  const MAX_BUFFER_MS = 5 * 60 * 1000;
  const PRICE_MOVE_WINDOW_MS = 60 * 1000;
  const SAMPLE_TIME_TOLERANCE_MS = 15 * 1000;
  const BUFFER_GAP_RESET_MS = PRICE_MOVE_WINDOW_MS + SAMPLE_TIME_TOLERANCE_MS;

  function normalizeSettings(value = {}) {
    const merged = { ...DEFAULT_SETTINGS, ...(value && typeof value === "object" ? value : {}) };
    return {
      ...merged,
      enabled: Boolean(merged.enabled),
      emailEnabled: Boolean(merged.emailEnabled),
      email: String(merged.email || "").trim(),
      webhookUrl: String(merged.webhookUrl || "").trim(),
      sharedSecret: String(merged.sharedSecret || "").trim(),
      sampleIntervalMs: clampNumber(merged.sampleIntervalMs, 1000, 10000, DEFAULT_SETTINGS.sampleIntervalMs),
      priceMovePct: clampNumber(merged.priceMovePct, 0.1, 10, DEFAULT_SETTINGS.priceMovePct),
      volumeSpikeRatio: clampNumber(merged.volumeSpikeRatio, 1.2, 20, DEFAULT_SETTINGS.volumeSpikeRatio),
      imbalanceRatio: clampNumber(merged.imbalanceRatio, 1.1, 10, DEFAULT_SETTINGS.imbalanceRatio),
      imbalanceConfirmSnapshots: Math.round(clampNumber(merged.imbalanceConfirmSnapshots, 2, 10, DEFAULT_SETTINGS.imbalanceConfirmSnapshots)),
      confirmationMovePct: clampNumber(merged.confirmationMovePct, 0.05, 5, DEFAULT_SETTINGS.confirmationMovePct),
      levelDistancePct: clampNumber(merged.levelDistancePct, 0.05, 5, DEFAULT_SETTINGS.levelDistancePct),
      cooldownMinutes: clampNumber(merged.cooldownMinutes, 1, 240, DEFAULT_SETTINGS.cooldownMinutes),
      signalConfirmSnapshots: Math.round(clampNumber(merged.signalConfirmSnapshots, 1, 5, DEFAULT_SETTINGS.signalConfirmSnapshots)),
      emailSeverity: merged.emailSeverity === "attention" ? "attention" : "strong",
      emailMode: ["smart", "immediate", "in_app"].includes(merged.emailMode) ? merged.emailMode : "smart",
      emailWatchlist: normalizeWatchlist(merged.emailWatchlist),
      emailMinVolumeRatio: clampNumber(merged.emailMinVolumeRatio, 1.5, 20, DEFAULT_SETTINGS.emailMinVolumeRatio),
      emailMinPriceMovePct: clampNumber(merged.emailMinPriceMovePct, 0.1, 10, DEFAULT_SETTINGS.emailMinPriceMovePct),
      emailCooldownMinutes: clampNumber(merged.emailCooldownMinutes, 5, 240, DEFAULT_SETTINGS.emailCooldownMinutes),
      emailHourlyLimit: Math.round(clampNumber(merged.emailHourlyLimit, 1, 20, DEFAULT_SETTINGS.emailHourlyLimit)),
      emailDailyLimit: Math.round(clampNumber(merged.emailDailyLimit, 1, 100, DEFAULT_SETTINGS.emailDailyLimit)),
      emailGroupMinutes: clampNumber(merged.emailGroupMinutes, 1, 30, DEFAULT_SETTINGS.emailGroupMinutes)
    };
  }

  function normalizeWatchlist(value) {
    const values = Array.isArray(value) ? value : String(value || "").split(/[\s,;]+/);
    return [...new Set(values
      .map((symbol) => String(symbol || "").trim().toUpperCase())
      .filter((symbol) => /^[A-Z]{3}$/.test(symbol)))]
      .slice(0, 10);
  }

  function clampNumber(value, min, max, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
      return fallback;
    }
    return Math.min(max, Math.max(min, number));
  }

  function normalizeSnapshot(item, capturedAt = Date.now()) {
    const symbol = String(item?.symbol || "").trim().toUpperCase();
    const price = finiteOrNull(item?.matched_price ?? item?.price);
    if (!/^[A-Z]{3}$/.test(symbol) || price === null || price <= 0) {
      return null;
    }
    return {
      symbol,
      capturedAt: finiteOrNull(item?.captured_at_ms) ?? capturedAt,
      price,
      changePercent: finiteOrNull(item?.change_percent),
      volume: finiteOrNull(item?.volume),
      bidVolume: finiteOrNull(item?.bid_volume),
      askVolume: finiteOrNull(item?.ask_volume)
    };
  }

  function finiteOrNull(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function appendSnapshot(buffer, snapshot, now = snapshot?.capturedAt || Date.now()) {
    const existing = Array.isArray(buffer) ? buffer : [];
    const previous = existing[existing.length - 1];
    const gapMs = snapshot && Number.isFinite(previous?.capturedAt)
      ? snapshot.capturedAt - previous.capturedAt
      : 0;
    const source = gapMs > BUFFER_GAP_RESET_MS || gapMs < 0 ? [] : existing;
    const next = source.filter((item) => item?.capturedAt >= now - MAX_BUFFER_MS);
    if (snapshot) {
      next.push(snapshot);
    }
    return next.slice(-180);
  }

  function evaluateSymbolBuffer(buffer, settingsInput, chartContext = null) {
    const settings = normalizeSettings(settingsInput);
    const samples = (Array.isArray(buffer) ? buffer : []).filter((item) => item && Number.isFinite(item.price));
    if (samples.length < 2) {
      return [];
    }

    const latest = samples[samples.length - 1];
    const rules = [];
    const minuteAgo = findSampleAtOrBeforeWithin(
      samples,
      latest.capturedAt - PRICE_MOVE_WINDOW_MS,
      SAMPLE_TIME_TOLERANCE_MS
    );
    if (minuteAgo) {
      const movePercent = percentChange(latest.price, minuteAgo.price);
      if (Math.abs(movePercent) >= settings.priceMovePct) {
        rules.push({
          type: "price_move",
          direction: movePercent > 0 ? "up" : "down",
          value: round(movePercent),
          threshold: settings.priceMovePct,
          label: `Giá ${movePercent > 0 ? "tăng" : "giảm"} ${Math.abs(movePercent).toFixed(2)}% trong 60 giây`
        });
      }
    }

    const volumeRule = evaluateVolumeSpike(samples, settings);
    if (volumeRule) {
      rules.push(volumeRule);
    }

    const hasPrimarySignal = rules.some((rule) => rule.type === "price_move" || rule.type === "volume_spike");
    if (hasPrimarySignal) {
      const imbalanceRule = evaluateOrderImbalance(samples, settings);
      if (imbalanceRule) {
        rules.push({ ...imbalanceRule, supporting: true });
      }

      const levelRule = evaluatePriceLevel(latest, chartContext, settings);
      if (levelRule) {
        rules.push({ ...levelRule, supporting: true });
      }
    }
    return rules;
  }

  function evaluateVolumeSpike(samples, settings) {
    const latest = samples[samples.length - 1];
    if (!Number.isFinite(latest.volume)) {
      return null;
    }
    const points = [];
    for (let minute = 0; minute <= 5; minute += 1) {
      const point = findSampleAtOrBeforeWithin(
        samples,
        latest.capturedAt - minute * PRICE_MOVE_WINDOW_MS,
        SAMPLE_TIME_TOLERANCE_MS
      );
      if (!point || !Number.isFinite(point.volume)) {
        return null;
      }
      points.push(point);
    }
    const deltas = [];
    for (let index = 0; index < points.length - 1; index += 1) {
      deltas.push(Math.max(0, points[index].volume - points[index + 1].volume));
    }
    const currentDelta = deltas[0];
    const baseline = median(deltas.slice(1).filter((value) => value > 0));
    if (!Number.isFinite(baseline) || baseline <= 0 || currentDelta < baseline * settings.volumeSpikeRatio) {
      return null;
    }
    return {
      type: "volume_spike",
      direction: "active",
      value: round(currentDelta / baseline),
      threshold: settings.volumeSpikeRatio,
      label: `Tốc độ khối lượng gấp ${(currentDelta / baseline).toFixed(1)} lần mức gần đây`
    };
  }

  function evaluateOrderImbalance(samples, settings) {
    const count = settings.imbalanceConfirmSnapshots;
    const recent = samples.slice(-count);
    if (recent.length < count || recent.some((item) => !Number.isFinite(item.bidVolume) || !Number.isFinite(item.askVolume))) {
      return null;
    }
    const buyDominant = recent.every((item) => item.bidVolume >= item.askVolume * settings.imbalanceRatio);
    const sellDominant = recent.every((item) => item.askVolume >= item.bidVolume * settings.imbalanceRatio);
    if (!buyDominant && !sellDominant) {
      return null;
    }
    const movePercent = percentChange(recent[recent.length - 1].price, recent[0].price);
    const confirmsDirection = buyDominant
      ? movePercent >= settings.confirmationMovePct
      : movePercent <= -settings.confirmationMovePct;
    if (!confirmsDirection) {
      return null;
    }
    const latest = recent[recent.length - 1];
    const ratio = buyDominant
      ? latest.bidVolume / Math.max(1, latest.askVolume)
      : latest.askVolume / Math.max(1, latest.bidVolume);
    return {
      type: "order_imbalance",
      direction: buyDominant ? "buy" : "sell",
      value: round(ratio),
      threshold: settings.imbalanceRatio,
      label: `${buyDominant ? "Lệnh chờ mua" : "Lệnh chờ bán"} đang cao hơn ${ratio.toFixed(1)} lần bên còn lại`
    };
  }

  function evaluatePriceLevel(latest, chartContext, settings) {
    if (!chartContext || String(chartContext.symbol || "").toUpperCase() !== latest.symbol) {
      return null;
    }
    const support = finiteOrNull(chartContext.support);
    const resistance = finiteOrNull(chartContext.resistance);
    const candidates = [
      support !== null ? { type: "near_support", level: support, label: "hỗ trợ" } : null,
      resistance !== null ? { type: "near_resistance", level: resistance, label: "kháng cự" } : null
    ].filter(Boolean);
    const match = candidates
      .map((candidate) => ({ ...candidate, distance: Math.abs(percentChange(latest.price, candidate.level)) }))
      .filter((candidate) => candidate.distance <= settings.levelDistancePct)
      .sort((a, b) => a.distance - b.distance)[0];
    if (!match) {
      return null;
    }
    return {
      type: match.type,
      direction: "level",
      value: round(match.distance),
      threshold: settings.levelDistancePct,
      level: match.level,
      label: `Giá cách vùng ${match.label} ${match.distance.toFixed(2)}%`
    };
  }

  function findSampleAtOrBefore(samples, timestamp) {
    for (let index = samples.length - 1; index >= 0; index -= 1) {
      if (samples[index].capturedAt <= timestamp) {
        return samples[index];
      }
    }
    return null;
  }

  function findSampleAtOrBeforeWithin(samples, timestamp, toleranceMs) {
    const sample = findSampleAtOrBefore(samples, timestamp);
    if (!sample || timestamp - sample.capturedAt > toleranceMs) {
      return null;
    }
    return sample;
  }

  function percentChange(current, previous) {
    if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) {
      return 0;
    }
    return ((current - previous) / Math.abs(previous)) * 100;
  }

  function median(values) {
    if (!values.length) {
      return null;
    }
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function round(value) {
    return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
  }

  function buildRadarFingerprint(symbol, signalType, primaryRules = []) {
    const normalizedSymbol = String(symbol || "").trim().toUpperCase() || "UNKNOWN";
    const normalizedSignalType = String(signalType || "").trim().toLowerCase() || "unknown";
    const ruleTypes = [...new Set((Array.isArray(primaryRules) ? primaryRules : [])
      .filter((rule) => typeof rule === "string" || !rule?.supporting)
      .map((rule) => String(typeof rule === "string" ? rule : rule?.type || "").trim().toLowerCase())
      .filter(Boolean))]
      .sort();
    return `${normalizedSymbol}:${normalizedSignalType}:${ruleTypes.join("+") || "unknown"}`;
  }

  function buildRadarEventId(symbol, signalType, primaryRules, now, cooldownMinutes) {
    const timestamp = finiteOrNull(now) ?? Date.now();
    const cooldownMs = clampNumber(
      cooldownMinutes,
      1,
      240,
      DEFAULT_SETTINGS.cooldownMinutes
    ) * 60 * 1000;
    const cooldownBucket = Math.floor(timestamp / cooldownMs);
    return `radar:${buildRadarFingerprint(symbol, signalType, primaryRules)}:${cooldownBucket}`;
  }

  function createRadarController(options = {}) {
    const buffers = new Map();
    const cooldowns = new Map();
    const confirmations = new Map();
    let settings = normalizeSettings(options.settings);
    let timer = null;
    let sampling = false;

    function sampleSafely() {
      void controller.sampleNow().catch((error) => {
        try {
          void Promise.resolve(options.onError?.(error)).catch(() => {});
        } catch {
          // Error reporting must not create another unhandled rejection.
        }
      });
    }

    const controller = {
      start(nextSettings) {
        settings = normalizeSettings(nextSettings || settings);
        controller.stop();
        if (!settings.enabled) {
          return;
        }
        timer = setInterval(sampleSafely, settings.sampleIntervalMs);
        sampleSafely();
      },
      stop() {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
      },
      updateSettings(nextSettings) {
        controller.start(nextSettings);
      },
      async sampleNow() {
        if (sampling || !settings.enabled || options.isActive?.() === false) {
          return [];
        }
        sampling = true;
        try {
          const providedNow = Number(options.now?.());
          const now = Number.isFinite(providedNow) ? providedNow : Date.now();
          const rawItems = await options.readSnapshot?.();
          const alerts = [];
          for (const rawItem of Array.isArray(rawItems) ? rawItems : []) {
            const snapshot = normalizeSnapshot(rawItem, now);
            if (!snapshot) {
              continue;
            }
            await options.onSnapshot?.(snapshot);
            const buffer = appendSnapshot(buffers.get(snapshot.symbol), snapshot, now);
            buffers.set(snapshot.symbol, buffer);
            const chartContext = options.getChartContext?.(snapshot.symbol) || null;
            const triggered = evaluateSymbolBuffer(buffer, settings, chartContext);
            const primaryRules = triggered.filter((rule) => !rule.supporting);
            if (!primaryRules.length) {
              confirmations.delete(snapshot.symbol);
              continue;
            }
            const signal = classifyMarketSignal(primaryRules);
            const signature = `${signal.type}:${primaryRules.map((rule) => rule.type).sort().join("+")}`;
            const previousConfirmation = confirmations.get(snapshot.symbol);
            const confirmationCount = previousConfirmation?.signature === signature
              ? previousConfirmation.count + 1
              : 1;
            confirmations.set(snapshot.symbol, { signature, count: confirmationCount });
            if (confirmationCount < settings.signalConfirmSnapshots) {
              continue;
            }

            const cooldownKey = `${snapshot.symbol}:${signal.type}`;
            const lastTriggeredAt = cooldowns.get(cooldownKey);
            if (Number.isFinite(lastTriggeredAt)
              && now - lastTriggeredAt < settings.cooldownMinutes * 60 * 1000) {
              continue;
            }
            const hasVolume = primaryRules.some((rule) => rule.type === "volume_spike");
            const hasPrice = primaryRules.some((rule) => rule.type === "price_move");
            const alert = {
              event_id: buildRadarEventId(
                snapshot.symbol,
                signal.type,
                primaryRules,
                now,
                settings.cooldownMinutes
              ),
              symbol: snapshot.symbol,
              detected_at: new Date(now).toISOString(),
              severity: hasVolume && hasPrice ? "strong" : "attention",
              signal_type: signal.type,
              signal_label: signal.label,
              triggered_rules: triggered,
              market_snapshot: {
                price: snapshot.price,
                change_percent: snapshot.changePercent,
                volume: snapshot.volume,
                bid_volume: snapshot.bidVolume,
                ask_volume: snapshot.askVolume
              },
              source: "SSI DOM snapshot",
              snapshot_age_ms: Math.max(0, now - snapshot.capturedAt)
            };
            await options.onAlert?.(alert);
            cooldowns.set(cooldownKey, now);
            alerts.push(alert);
          }
          return alerts;
        } finally {
          sampling = false;
        }
      },
      getStatus() {
        return {
          running: Boolean(timer),
          trackedSymbols: buffers.size,
          settings: { ...settings }
        };
      },
      clear() {
        buffers.clear();
        cooldowns.clear();
        confirmations.clear();
      }
    };
    return controller;
  }

  function classifyMarketSignal(primaryRules) {
    const volumeRule = primaryRules.find((rule) => rule.type === "volume_spike");
    const priceRule = primaryRules.find((rule) => rule.type === "price_move");
    if (volumeRule && priceRule?.direction === "up") {
      return { type: "buying_pressure", label: "Dòng tiền mua tăng nhanh" };
    }
    if (volumeRule && priceRule?.direction === "down") {
      return { type: "selling_pressure", label: "Áp lực bán tăng nhanh" };
    }
    if (volumeRule) {
      return { type: "absorption", label: "Khối lượng tăng nhưng giá chưa đi xa" };
    }
    return {
      type: priceRule?.direction === "down" ? "fast_price_drop" : "fast_price_rise",
      label: priceRule?.direction === "down" ? "Giá giảm nhanh" : "Giá tăng nhanh"
    };
  }

  const api = {
    DEFAULT_SETTINGS,
    MAX_BUFFER_MS,
    PRICE_MOVE_WINDOW_MS,
    SAMPLE_TIME_TOLERANCE_MS,
    BUFFER_GAP_RESET_MS,
    normalizeSettings,
    normalizeWatchlist,
    normalizeSnapshot,
    appendSnapshot,
    evaluateSymbolBuffer,
    classifyMarketSignal,
    buildRadarFingerprint,
    buildRadarEventId,
    createRadarController
  };

  globalScope.FinPilotRadarEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
