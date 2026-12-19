(function (globalScope) {
  "use strict";

  const STATE = Object.freeze({
    BUYER_DOMINANT: "buyer_dominant",
    SELLER_DOMINANT: "seller_dominant",
    SELLER_ATTACK_ABSORBED: "seller_attack_absorbed",
    BUYER_ATTACK_REJECTED: "buyer_attack_rejected",
    CONTESTED: "contested",
    MOMENTUM_WEAKENING: "momentum_weakening",
    BREAKOUT_CONFIRMED: "breakout_confirmed",
    BREAKDOWN_CONFIRMED: "breakdown_confirmed"
  });

  const DEFAULT_OPTIONS = Object.freeze({
    baselineBars: 20,
    levelTolerancePercent: 1,
    breakoutBufferPercent: 0.05
  });
  const MAX_LEVEL_TOLERANCE_PERCENT = 10;
  const MAX_BREAKOUT_BUFFER_PERCENT = 10;
  const VOLUME_PROVIDED_FLAG = Symbol.for("finpilot.battle.volumeProvided");

  function analyzeCandle(selectedInput, historyInput, options = {}) {
    const inputOptions = options && typeof options === "object" ? options : {};
    const settings = {
      ...DEFAULT_OPTIONS,
      ...inputOptions,
      levelTolerancePercent: normalizePercentOption(
        inputOptions.levelTolerancePercent,
        DEFAULT_OPTIONS.levelTolerancePercent,
        MAX_LEVEL_TOLERANCE_PERCENT
      ),
      breakoutBufferPercent: normalizePercentOption(
        inputOptions.breakoutBufferPercent,
        DEFAULT_OPTIONS.breakoutBufferPercent,
        MAX_BREAKOUT_BUFFER_PERCENT
      )
    };
    const selected = normalizeBar(selectedInput);
    if (!selected) {
      return {
        ...createUnavailableResult(),
        battle_shift: createBattleShiftResult()
      };
    }

    const fullHistory = normalizeBars(historyInput)
      .filter((bar) => isBefore(bar, selected));
    const history = fullHistory.slice(-Math.max(50, settings.baselineBars));
    const result = analyzeCandleBase(selected, history, settings, inputOptions.marketContext || {});
    const volumeAvailability = buildVolumeAvailability(historyInput);
    return {
      ...result,
      battle_shift: buildBattleShift(selected, fullHistory, result, settings, {
        selected: hasBarProvidedVolume(selectedInput),
        history: volumeAvailability
      })
    };
  }

  function analyzeCandleBase(selected, history, settings, market) {
    const baseline = history.slice(-settings.baselineBars);
    const metrics = buildMetrics(selected, baseline, history, market, settings);
    const classification = classifyBattle(metrics);
    const evidence = buildEvidence(classification, metrics);
    const confidence = classifyConfidence(history.length, classification, evidence, metrics);
    const intensity = classifyIntensity(metrics);
    const levels = buildDecisionLevels(classification, selected, metrics);

    return {
      available: true,
      state: classification.state,
      side: classification.side,
      signal_tone: classification.signalTone,
      label: classification.label,
      intensity,
      intensity_label: intensityLabel(intensity),
      confidence,
      confidence_label: confidenceLabel(confidence),
      observation: buildObservation(selected, metrics),
      interpretation: buildInterpretation(classification, metrics, intensity),
      evidence: evidence.slice(0, 4),
      confirmation: levels.confirmation,
      invalidation: levels.invalidation,
      alternative: buildAlternative(classification, metrics),
      data_limit: "Đây là suy luận từ OHLCV và bối cảnh trước nến; dữ liệu không xác định danh tính người mua, người bán hay ý đồ thao túng.",
      metrics,
      selected_bar: selected
    };
  }

  function buildBattleShift(selected, history, currentResult, settings, volumeAvailability) {
    const priorBars = history.slice(-2);
    const currentSide = currentResult?.side || null;
    if (priorBars.length < 2) {
      return createBattleShiftResult({
        current_side: currentSide,
        lookback_bars: priorBars.length + 1,
        current_streak: isDirectionalSide(currentSide) ? 1 : 0
      });
    }

    const priorResults = priorBars.map((priorBar) => {
      const priorHistory = history
        .filter((bar) => isBefore(bar, priorBar))
        .slice(-Math.max(50, settings.baselineBars));
      return analyzeCandleBase(priorBar, priorHistory, settings, {});
    });
    const priorStable = priorResults.every((result) => (
      isDirectionalSide(result.side)
      && result.side === priorResults[0].side
      && result.confidence !== "low"
    ));
    const priorSide = priorStable ? priorResults[0].side : "mixed";
    const priorStreak = countTrailingSide(priorResults, priorResults[priorResults.length - 1]?.side);
    const currentStreak = countTrailingSide([...priorResults, currentResult], currentSide);
    const hasCompleteVolume = Boolean(volumeAvailability?.selected)
      && priorBars.every((bar) => volumeAvailability?.history?.get(bar.timestamp) === true);
    const shiftConfidence = resolveBattleShiftConfidence(
      [...priorResults, currentResult],
      hasCompleteVolume
    );
    const common = {
      available: true,
      actionable: false,
      prior_side: priorSide,
      current_side: currentSide,
      lookback_bars: 3,
      prior_streak: priorStreak,
      current_streak: currentStreak,
      confidence: shiftConfidence
    };

    if (currentResult.confidence === "low" || priorResults.some((result) => result.confidence === "low")) {
      return createBattleShiftResult({
        prior_side: priorSide,
        current_side: currentSide,
        lookback_bars: 3,
        prior_streak: priorStreak,
        current_streak: currentStreak,
        interpretation: "Ba nến đã có nhưng nền so sánh chưa đủ; tiếp tục dùng kết quả của nến hiện tại."
      });
    }

    if (!priorStable) {
      return {
        ...common,
        status: "mixed",
        label: "Hai nến trước chưa cùng một phía",
        interpretation: "Hai nến liền trước không tạo lợi thế ổn định cho cùng một phía, nên chưa có Battle Shift để hành động."
      };
    }

    const priorSideLabel = priorSide === "buyers" ? "Bên mua" : "Bên bán";
    const currentSideLabel = currentSide === "buyers" ? "bên mua" : "bên bán";
    if (currentSide === priorSide) {
      return {
        ...common,
        actionable: true,
        status: "holding",
        label: `${priorSideLabel} đang giữ lợi thế`,
        interpretation: `Hai nến trước và nến hiện tại cùng nghiêng về ${currentSideLabel}; lợi thế đang được duy trì nhưng vẫn cần điều kiện xác nhận của nến hiện tại.`
      };
    }

    if (currentSide === "balanced" || currentResult.state === STATE.MOMENTUM_WEAKENING) {
      const opposingSideLabel = priorSide === "buyers" ? "bên bán" : "bên mua";
      return {
        ...common,
        actionable: true,
        status: "losing_grip",
        label: `${priorSideLabel} đang mất dần lợi thế`,
        interpretation: `Sau hai nến nghiêng về ${priorSideLabel.toLowerCase()}, nến hiện tại chuyển sang giằng co hoặc hụt lực. Điều này chưa đồng nghĩa ${opposingSideLabel} đã thắng.`
      };
    }

    if (
      isDirectionalSide(currentSide)
      && currentSide !== priorSide
      && ["moderate", "strong"].includes(currentResult.intensity)
    ) {
      return {
        ...common,
        actionable: true,
        status: "counterattack",
        label: `${currentSide === "buyers" ? "Bên mua" : "Bên bán"} đang phản công`,
        interpretation: `Sau hai nến nghiêng về ${priorSideLabel.toLowerCase()}, nến hiện tại chuyển sang ${currentSideLabel} với cường độ ${currentResult.intensity_label.toLowerCase()}. Nhịp phản công vẫn cần điều kiện xác nhận của nến hiện tại.`
      };
    }

    return {
      ...common,
      status: "mixed",
      label: "Chuyển dịch ba nến chưa đủ rõ",
      interpretation: "Nến hiện tại chưa tạo thế giữ nhịp, phản công hoặc hụt lợi thế đủ rõ; tiếp tục dùng kết quả phân tích nến hiện tại."
    };
  }

  function createBattleShiftResult(overrides = {}) {
    return {
      available: false,
      actionable: false,
      status: "unavailable",
      prior_side: null,
      current_side: null,
      lookback_bars: 0,
      prior_streak: 0,
      current_streak: 0,
      confidence: "low",
      label: "Chưa đủ dữ liệu để đọc Battle Shift",
      interpretation: "Cần nến hiện tại, hai nến liền trước và nền OHLCV hợp lệ.",
      ...overrides
    };
  }

  function resolveBattleShiftConfidence(results, hasCompleteVolume) {
    const confidence = results.every((result) => result?.confidence === "high")
      ? "high"
      : results.some((result) => result?.confidence === "low")
        ? "low"
        : "medium";
    return !hasCompleteVolume && confidence === "high" ? "medium" : confidence;
  }

  function countTrailingSide(results, side) {
    if (!isDirectionalSide(side)) {
      return 0;
    }
    let streak = 0;
    for (let index = results.length - 1; index >= 0; index -= 1) {
      if (results[index]?.side !== side || results[index]?.confidence === "low") {
        break;
      }
      streak += 1;
    }
    return streak;
  }

  function isDirectionalSide(side) {
    return side === "buyers" || side === "sellers";
  }

  function buildVolumeAvailability(historyInput) {
    const availability = new Map();
    for (const bar of Array.isArray(historyInput) ? historyInput : []) {
      const timestamp = String(bar?.timestamp || "").trim();
      if (timestamp && !availability.has(timestamp)) {
        availability.set(timestamp, hasBarProvidedVolume(bar));
      }
    }
    return availability;
  }

  function hasBarProvidedVolume(bar) {
    if (typeof bar?.[VOLUME_PROVIDED_FLAG] === "boolean") {
      return bar[VOLUME_PROVIDED_FLAG];
    }
    return hasProvidedVolume(bar?.volume);
  }

  function hasProvidedVolume(value) {
    return value !== null
      && value !== undefined
      && String(value).trim() !== ""
      && Number.isFinite(Number(value));
  }

  function analyzeCluster(clusterInput, historyInput, options = {}) {
    const clusterBars = normalizeBars(clusterInput);
    if (clusterBars.length < 2) {
      return {
        ...createUnavailableResult(),
        label: "Chưa đủ nến để đọc thế trận cụm",
        bar_count: clusterBars.length,
        sequence: []
      };
    }

    const history = normalizeBars(historyInput);
    const sequence = [];
    for (const bar of clusterBars) {
      const priorBars = mergePriorBars(history, clusterBars, bar);
      sequence.push(analyzeCandle(bar, priorBars, options));
    }

    const buyerStates = new Set([STATE.BUYER_DOMINANT, STATE.SELLER_ATTACK_ABSORBED, STATE.BREAKOUT_CONFIRMED]);
    const sellerStates = new Set([STATE.SELLER_DOMINANT, STATE.BUYER_ATTACK_REJECTED, STATE.BREAKDOWN_CONFIRMED]);
    const weightedSide = sequence.reduce((totals, result) => {
      const weight = result.intensity === "strong" ? 2 : result.intensity === "moderate" ? 1.4 : 1;
      if (buyerStates.has(result.state)) totals.buyers += weight;
      if (sellerStates.has(result.state)) totals.sellers += weight;
      if (result.state === STATE.CONTESTED || result.state === STATE.MOMENTUM_WEAKENING) totals.balanced += weight;
      return totals;
    }, { buyers: 0, sellers: 0, balanced: 0 });

    const first = sequence[0];
    const last = sequence[sequence.length - 1];
    const transition = describeTransition(first, last, weightedSide);
    const dominantSide = weightedSide.buyers > weightedSide.sellers * 1.2
      ? "buyers"
      : weightedSide.sellers > weightedSide.buyers * 1.2
        ? "sellers"
        : "balanced";
    const signalTone = dominantSide === "buyers" ? "support" : dominantSide === "sellers" ? "pressure" : "contested";
    const firstBar = clusterBars[0];
    const lastBar = clusterBars[clusterBars.length - 1];
    const changePercent = percentChange(lastBar.close, firstBar.open);
    const totalVolume = sum(clusterBars.map((bar) => bar.volume).filter(Number.isFinite));
    const strongBars = sequence.filter((result) => result.intensity === "strong").length;
    const confidence = classifyClusterConfidence(clusterBars.length, sequence, dominantSide);
    const evidence = buildClusterEvidence(clusterBars, sequence, weightedSide, changePercent);

    return {
      available: true,
      state: last.state,
      side: dominantSide,
      signal_tone: signalTone,
      label: transition.label,
      intensity: strongBars >= Math.max(2, Math.ceil(clusterBars.length / 3)) ? "strong" : "moderate",
      intensity_label: strongBars >= Math.max(2, Math.ceil(clusterBars.length / 3)) ? "Mạnh" : "Vừa",
      confidence,
      confidence_label: confidenceLabel(confidence),
      observation: `Cụm ${clusterBars.length} nến thay đổi ${formatSignedPercent(changePercent)}, có ${strongBars} nến thể hiện tranh chấp mạnh.`,
      interpretation: transition.interpretation,
      evidence,
      confirmation: last.confirmation,
      invalidation: last.invalidation,
      alternative: last.alternative,
      data_limit: "Thế trận cụm được tổng hợp từ OHLCV theo thứ tự thời gian; không suy ra danh tính tổ chức hay ý đồ thao túng.",
      bar_count: clusterBars.length,
      sequence: sequence.map((result, index) => ({
        timestamp: clusterBars[index].timestamp,
        state: result.state,
        side: result.side,
        label: result.label,
        intensity: result.intensity
      })),
      metrics: {
        change_percent: round(changePercent),
        total_volume: round(totalVolume),
        buyer_weight: round(weightedSide.buyers),
        seller_weight: round(weightedSide.sellers),
        balanced_weight: round(weightedSide.balanced),
        strong_bar_count: strongBars
      }
    };
  }

  function buildMetrics(selected, baseline, history, market, settings) {
    const range = Math.max(selected.high - selected.low, Math.abs(selected.close) * 0.000001, 1e-8);
    const body = selected.close - selected.open;
    const bodyAbs = Math.abs(body);
    const upperWick = Math.max(0, selected.high - Math.max(selected.open, selected.close));
    const lowerWick = Math.max(0, Math.min(selected.open, selected.close) - selected.low);
    const averageVolume = mean(baseline.map((bar) => bar.volume).filter(Number.isFinite));
    const averageRange = mean(baseline.map((bar) => bar.high - bar.low).filter((value) => value > 0));
    const priorHigh = maxOrNull(baseline.map((bar) => bar.high));
    const priorLow = minOrNull(baseline.map((bar) => bar.low));
    const recent = history.slice(-3);
    const recentChange = recent.length >= 2 ? percentChange(recent[recent.length - 1].close, recent[0].open) : 0;
    const previousDirection = recentChange > 0.35 ? "buyers" : recentChange < -0.35 ? "sellers" : "balanced";
    const support = finiteOrNull(market.nearest_support) ?? priorLow;
    const resistance = finiteOrNull(market.nearest_resistance) ?? priorHigh;
    const levelTolerance = Math.abs(selected.close) * settings.levelTolerancePercent / 100;
    const breakoutBuffer = settings.breakoutBufferPercent / 100;

    return {
      body_percent: round(percentChange(selected.close, selected.open)),
      range_percent: round(selected.open ? (range / Math.abs(selected.open)) * 100 : 0),
      body_ratio: round(bodyAbs / range),
      upper_wick_ratio: round(upperWick / range),
      lower_wick_ratio: round(lowerWick / range),
      close_location: round((selected.close - selected.low) / range),
      volume_ratio20: averageVolume > 0 && Number.isFinite(selected.volume) ? round(selected.volume / averageVolume) : null,
      range_ratio20: averageRange > 0 ? round(range / averageRange) : null,
      prior_high20: round(priorHigh),
      prior_low20: round(priorLow),
      support: round(support),
      resistance: round(resistance),
      near_support: support !== null && selected.low <= support + levelTolerance,
      near_resistance: resistance !== null && selected.high >= resistance - levelTolerance,
      breakout: priorHigh !== null && selected.close > priorHigh * (1 + breakoutBuffer),
      breakdown: priorLow !== null && selected.close < priorLow * (1 - breakoutBuffer),
      previous_direction: previousDirection,
      previous_change_percent: round(recentChange),
      baseline_bar_count: baseline.length
    };
  }

  function classifyBattle(metrics) {
    const bullishBody = metrics.body_percent > 0.05;
    const bearishBody = metrics.body_percent < -0.05;
    const expansion = (metrics.range_ratio20 ?? 1) >= 1.2;
    const activeVolume = (metrics.volume_ratio20 ?? 1) >= 1.15;
    const firmBody = metrics.body_ratio >= 0.45;

    if (metrics.breakout && bullishBody && metrics.close_location >= 0.7 && firmBody && (expansion || activeVolume)) {
      return stateResult(STATE.BREAKOUT_CONFIRMED, "buyers", "support", "Bên mua phá cản được xác nhận");
    }
    if (metrics.breakdown && bearishBody && metrics.close_location <= 0.3 && firmBody && (expansion || activeVolume)) {
      return stateResult(STATE.BREAKDOWN_CONFIRMED, "sellers", "pressure", "Bên bán phá hỗ trợ được xác nhận");
    }
    if (metrics.lower_wick_ratio >= 0.38 && metrics.close_location >= 0.57 && (metrics.near_support || activeVolume || expansion)) {
      return stateResult(STATE.SELLER_ATTACK_ABSORBED, "buyers", "support", "Lực bán bị hấp thụ");
    }
    if (metrics.upper_wick_ratio >= 0.38 && metrics.close_location <= 0.43 && (metrics.near_resistance || activeVolume || expansion)) {
      return stateResult(STATE.BUYER_ATTACK_REJECTED, "sellers", "pressure", "Lực mua bị từ chối");
    }
    if (
      metrics.previous_direction !== "balanced"
      && metrics.body_ratio <= 0.3
      && ((metrics.volume_ratio20 ?? 1) <= 0.9 || Math.max(metrics.upper_wick_ratio, metrics.lower_wick_ratio) >= 0.35)
    ) {
      const label = metrics.previous_direction === "buyers" ? "Lực mua đang hụt hơi" : "Lực bán đang hụt hơi";
      const tone = metrics.previous_direction === "buyers" ? "pressure" : "support";
      return stateResult(STATE.MOMENTUM_WEAKENING, "balanced", tone, label);
    }
    if (bullishBody && firmBody && metrics.close_location >= 0.66) {
      return stateResult(STATE.BUYER_DOMINANT, "buyers", "support", "Bên mua tạm chiếm ưu thế");
    }
    if (bearishBody && firmBody && metrics.close_location <= 0.34) {
      return stateResult(STATE.SELLER_DOMINANT, "sellers", "pressure", "Bên bán tạm chiếm ưu thế");
    }
    return stateResult(STATE.CONTESTED, "balanced", "contested", "Hai bên đang giằng co");
  }

  function stateResult(state, side, signalTone, label) {
    return { state, side, signalTone, label };
  }

  function buildEvidence(classification, metrics) {
    const evidence = [];
    if (metrics.body_ratio >= 0.55) {
      evidence.push(evidenceItem("wide_body", `Thân nến chiếm ${formatPercent(metrics.body_ratio * 100)} biên độ`, classification.side));
    } else if (metrics.body_ratio <= 0.25) {
      evidence.push(evidenceItem("small_body", "Thân nến nhỏ, chưa bên nào kiểm soát rõ", "balanced"));
    }
    if (metrics.close_location >= 0.75) {
      evidence.push(evidenceItem("close_high", "Đóng cửa sát đỉnh nến", "buyers"));
    }
    if (metrics.close_location <= 0.25) {
      evidence.push(evidenceItem("close_low", "Đóng cửa sát đáy nến", "sellers"));
    }
    if (metrics.lower_wick_ratio >= 0.35) {
      evidence.push(evidenceItem("lower_rejection", "Giá bị kéo ngược lên sau khi chạm thấp", "buyers"));
    }
    if (metrics.upper_wick_ratio >= 0.35) {
      evidence.push(evidenceItem("upper_rejection", "Giá bị đẩy xuống sau khi chạm cao", "sellers"));
    }
    if (metrics.volume_ratio20 !== null && metrics.volume_ratio20 >= 1.3) {
      evidence.push(evidenceItem("high_volume", `Khối lượng gấp ${metrics.volume_ratio20.toFixed(1)} lần nền`, "active"));
    }
    if (metrics.volume_ratio20 !== null && metrics.volume_ratio20 <= 0.7) {
      evidence.push(evidenceItem("low_volume", "Khối lượng thấp, mức tham gia còn yếu", "balanced"));
    }
    if (metrics.breakout) {
      evidence.push(evidenceItem("breakout", "Đóng cửa vượt đỉnh 20 nến trước", "buyers"));
    }
    if (metrics.breakdown) {
      evidence.push(evidenceItem("breakdown", "Đóng cửa thủng đáy 20 nến trước", "sellers"));
    }
    if (metrics.near_support && !metrics.breakdown) {
      evidence.push(evidenceItem("support_test", "Đang phản ứng tại vùng hỗ trợ", "buyers"));
    }
    if (metrics.near_resistance && !metrics.breakout) {
      evidence.push(evidenceItem("resistance_test", "Đang phản ứng tại vùng kháng cự", "sellers"));
    }
    return dedupeEvidence(evidence);
  }

  function evidenceItem(code, label, direction) {
    return { code, label, direction };
  }

  function buildObservation(selected, metrics) {
    const direction = metrics.body_percent > 0.05 ? "tăng" : metrics.body_percent < -0.05 ? "giảm" : "gần như đứng giá";
    const closeArea = metrics.close_location >= 0.72 ? "sát đỉnh" : metrics.close_location <= 0.28 ? "sát đáy" : "giữa biên";
    const volume = metrics.volume_ratio20 === null
      ? "chưa đủ nền khối lượng"
      : `khối lượng ${metrics.volume_ratio20.toFixed(1)} lần trung bình 20 nến`;
    return `Giá ${direction} ${formatPercent(Math.abs(metrics.body_percent))}, đóng ở ${closeArea}; ${volume}.`;
  }

  function buildInterpretation(classification, metrics, intensity) {
    const intensityText = intensity === "strong" ? "khá quyết liệt" : intensity === "moderate" ? "ở mức vừa" : "chưa quyết liệt";
    switch (classification.state) {
      case STATE.BREAKOUT_CONFIRMED:
        return `Bên mua không chỉ đẩy giá lên mà còn giữ được giá đóng cửa phía trên vùng cản cũ. Cuộc tấn công ${intensityText}, nhưng vẫn cần nến sau giữ được vùng vừa vượt.`;
      case STATE.BREAKDOWN_CONFIRMED:
        return `Bên bán ép giá xuyên vùng đỡ cũ và giữ giá đóng cửa bên dưới. Áp lực ${intensityText}; nến sau cần tiếp tục nằm dưới vùng vừa thủng để xác nhận.`;
      case STATE.SELLER_ATTACK_ABSORBED:
        return `Bên bán từng ép giá xuống thấp nhưng không giữ được lợi thế, giá bị kéo ngược lên. Đây là dấu hiệu có lực hấp thụ, chưa phải bằng chứng chắc chắn rằng giá sẽ đảo chiều.`;
      case STATE.BUYER_ATTACK_REJECTED:
        return `Bên mua từng đẩy giá lên cao nhưng không giữ được thành quả, giá bị bán ngược xuống. Lực mua đang bị thử thách và cần một lần vượt cản rõ hơn.`;
      case STATE.BUYER_DOMINANT:
        return `Bên mua tạm thắng trong nến này vì giá đi lên và đóng gần vùng cao. Mức chủ động ${intensityText}, nhưng kết luận chỉ có giá trị cho đến khi đáy nến bị xuyên thủng.`;
      case STATE.SELLER_DOMINANT:
        return `Bên bán tạm thắng trong nến này vì giá đi xuống và đóng gần vùng thấp. Mức chủ động ${intensityText}, nhưng cần theo dõi nến sau có tiếp tục phá đáy hay không.`;
      case STATE.MOMENTUM_WEAKENING:
        return metrics.previous_direction === "buyers"
          ? "Đà tăng trước đó đang mất lực: thân nến co lại hoặc bị bán ngược. Bên mua chưa thua hẳn, nhưng lợi thế không còn rõ như trước."
          : "Đà giảm trước đó đang mất lực: thân nến co lại hoặc giá được kéo khỏi đáy. Bên bán chưa thua hẳn, nhưng sức ép đang yếu đi.";
      default:
        return "Giá đi qua lại nhưng không bên nào giữ được lợi thế rõ đến lúc đóng cửa. Đây là vùng chờ xác nhận, không nên gán chiến thắng cho một phía chỉ từ một nến.";
    }
  }

  function buildDecisionLevels(classification, selected, metrics) {
    const midpoint = (selected.high + selected.low) / 2;
    const resistance = metrics.resistance ?? selected.high;
    const support = metrics.support ?? selected.low;
    switch (classification.state) {
      case STATE.BREAKOUT_CONFIRMED:
        return decision(
          `Giữ trên vùng vừa vượt ${formatPrice(resistance)}`,
          `Đóng lại dưới ${formatPrice(resistance)}`,
          { type: "price_above", price: resistance },
          { type: "price_below", price: resistance }
        );
      case STATE.BREAKDOWN_CONFIRMED:
        return decision(
          `Tiếp tục giữ dưới vùng vừa thủng ${formatPrice(support)}`,
          `Đóng trở lại trên ${formatPrice(support)}`,
          { type: "price_below", price: support },
          { type: "price_above", price: support }
        );
      case STATE.SELLER_ATTACK_ABSORBED:
        return decision(
          `Vượt đỉnh nến ${formatPrice(selected.high)}`,
          `Thủng lại đáy nến ${formatPrice(selected.low)}`,
          { type: "price_above", price: selected.high },
          { type: "price_below", price: selected.low }
        );
      case STATE.BUYER_ATTACK_REJECTED:
        return decision(
          `Thủng đáy nến ${formatPrice(selected.low)}`,
          `Vượt lại đỉnh nến ${formatPrice(selected.high)}`,
          { type: "price_below", price: selected.low },
          { type: "price_above", price: selected.high }
        );
      case STATE.BUYER_DOMINANT:
        return decision(
          `Vượt đỉnh nến ${formatPrice(selected.high)}`,
          `Đóng dưới nửa thân nến ${formatPrice(midpoint)}`,
          { type: "price_above", price: selected.high },
          { type: "price_below", price: midpoint }
        );
      case STATE.SELLER_DOMINANT:
        return decision(
          `Thủng đáy nến ${formatPrice(selected.low)}`,
          `Đóng trên nửa thân nến ${formatPrice(midpoint)}`,
          { type: "price_below", price: selected.low },
          { type: "price_above", price: midpoint }
        );
      case STATE.MOMENTUM_WEAKENING:
        return metrics.previous_direction === "buyers"
          ? decision(
              `Lấy lại đỉnh nến ${formatPrice(selected.high)}`,
              `Thủng đáy nến ${formatPrice(selected.low)}`,
              { type: "price_above", price: selected.high },
              { type: "price_below", price: selected.low }
            )
          : decision(
              `Giữ trên đỉnh nến ${formatPrice(selected.high)}`,
              `Thủng lại đáy nến ${formatPrice(selected.low)}`,
              { type: "price_above", price: selected.high },
              { type: "price_below", price: selected.low }
            );
      default:
        return decision(
          `Thoát khỏi biên ${formatPrice(selected.low)} - ${formatPrice(selected.high)}`,
          "Còn nằm trong biên: chưa có phe thắng",
          { type: "price_outside", lower: selected.low, upper: selected.high },
          { type: "none" }
        );
    }
  }

  function decision(confirmationLabel, invalidationLabel, confirmationCondition, invalidationCondition) {
    return {
      confirmation: { ...confirmationCondition, label: confirmationLabel },
      invalidation: { ...invalidationCondition, label: invalidationLabel }
    };
  }

  function buildAlternative(classification, metrics) {
    if (classification.side === "buyers") {
      return metrics.volume_ratio20 !== null && metrics.volume_ratio20 < 0.8
        ? "Kịch bản khác: giá tăng do bên bán tạm rút lui, chưa chắc có lực mua mới mạnh."
        : "Kịch bản khác: lực mua chỉ là phản ứng ngắn nếu nến sau không giữ được vùng cao.";
    }
    if (classification.side === "sellers") {
      return metrics.volume_ratio20 !== null && metrics.volume_ratio20 < 0.8
        ? "Kịch bản khác: giá giảm do thiếu cầu hơn là bên bán chủ động mạnh."
        : "Kịch bản khác: áp lực bán có thể được hấp thụ nếu nến sau kéo giá trở lại nhanh.";
    }
    return "Kịch bản thay thế chỉ rõ hơn khi giá thoát khỏi biên nến cùng sự tham gia của khối lượng.";
  }

  function buildClusterEvidence(clusterBars, sequence, weightedSide, changePercent) {
    const evidence = [
      evidenceItem("cluster_change", `Toàn cụm ${formatSignedPercent(changePercent)}`, changePercent >= 0 ? "buyers" : "sellers"),
      evidenceItem("state_count", `${sequence.filter((item) => item.side === "buyers").length} nến nghiêng mua · ${sequence.filter((item) => item.side === "sellers").length} nến nghiêng bán`, "balanced")
    ];
    const last = sequence[sequence.length - 1];
    if (last?.label) evidence.push(evidenceItem("last_state", `Nến cuối: ${last.label}`, last.side));
    const volumes = clusterBars.map((bar) => bar.volume).filter(Number.isFinite);
    if (volumes.length) evidence.push(evidenceItem("cluster_volume", `Tổng khối lượng ${formatCompact(sum(volumes))}`, "active"));
    return evidence;
  }

  function describeTransition(first, last, weightedSide) {
    if (first.side === "sellers" && last.side === "buyers") {
      return {
        label: "Bên mua giành lại thế chủ động",
        interpretation: `Cụm bắt đầu với lợi thế của bên bán nhưng kết thúc bằng ${last.label.toLowerCase()}. Lợi thế đã đổi bên, cần xác nhận bằng việc giữ được vùng cao của nến cuối.`
      };
    }
    if (first.side === "buyers" && last.side === "sellers") {
      return {
        label: "Bên bán giành lại thế chủ động",
        interpretation: `Cụm bắt đầu với lợi thế của bên mua nhưng kết thúc bằng ${last.label.toLowerCase()}. Lực mua đã bị phản công, cần theo dõi đáy nến cuối.`
      };
    }
    if (weightedSide.buyers > weightedSide.sellers * 1.2) {
      return {
        label: "Bên mua giữ lợi thế trong cụm",
        interpretation: "Phần lớn nến cho thấy giá được chấp nhận ở vùng cao hoặc lực bán bị hấp thụ. Đây là lợi thế tạm thời, không phải bảo đảm giá tiếp tục tăng."
      };
    }
    if (weightedSide.sellers > weightedSide.buyers * 1.2) {
      return {
        label: "Bên bán giữ lợi thế trong cụm",
        interpretation: "Phần lớn nến cho thấy giá bị ép về vùng thấp hoặc các lần kéo lên bị từ chối. Cần nến sau phá đáy để xác nhận bên bán còn kiểm soát."
      };
    }
    return {
      label: "Thế trận cụm vẫn giằng co",
      interpretation: "Lợi thế đổi qua lại và chưa bên nào giữ được thành quả đủ lâu. Hãy chờ giá thoát khỏi biên cụm thay vì đoán trước phe thắng."
    };
  }

  function classifyIntensity(metrics) {
    let score = 0;
    if (metrics.body_ratio >= 0.55) score += 1;
    if ((metrics.range_ratio20 ?? 1) >= 1.35) score += 1;
    if ((metrics.volume_ratio20 ?? 1) >= 1.4) score += 1;
    if (metrics.breakout || metrics.breakdown) score += 1;
    return score >= 3 ? "strong" : score >= 1 ? "moderate" : "weak";
  }

  function classifyConfidence(historyLength, classification, evidence, metrics) {
    if (historyLength < 8) return "low";
    const directionalEvidence = evidence.filter((item) => item.direction === classification.side).length;
    const hasVolume = metrics.volume_ratio20 !== null;
    if (historyLength >= 20 && directionalEvidence >= 2 && hasVolume) return "high";
    return "medium";
  }

  function classifyClusterConfidence(barCount, sequence, dominantSide) {
    if (barCount < 4) return "low";
    const matching = sequence.filter((item) => item.side === dominantSide).length;
    if (barCount >= 8 && dominantSide !== "balanced" && matching / barCount >= 0.6) return "high";
    return "medium";
  }

  function createUnavailableResult() {
    return {
      available: false,
      state: STATE.CONTESTED,
      side: "balanced",
      signal_tone: "contested",
      label: "Chưa đủ dữ liệu OHLCV",
      intensity: "weak",
      intensity_label: "Yếu",
      confidence: "low",
      confidence_label: "Ít bằng chứng",
      observation: "Chưa đọc đủ Open, High, Low, Close và thời gian của nến.",
      interpretation: "FinPilot chưa đủ dữ liệu để kết luận bên mua hay bên bán chiếm ưu thế.",
      evidence: [],
      confirmation: { label: "Cần OHLCV hợp lệ" },
      invalidation: { label: "Không áp dụng" },
      alternative: "",
      data_limit: "Không suy luận khi dữ liệu đầu vào thiếu hoặc sai định dạng.",
      metrics: {}
    };
  }

  function normalizeBars(input) {
    const seen = new Set();
    return (Array.isArray(input) ? input : [])
      .map(normalizeBar)
      .filter(Boolean)
      .sort((left, right) => left.timeMs - right.timeMs)
      .filter((bar) => {
        const key = bar.timestamp;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  function normalizeBar(input) {
    const timestamp = String(input?.timestamp || "").trim();
    const timeMs = Date.parse(timestamp);
    const open = finiteOrNull(input?.open);
    const high = finiteOrNull(input?.high);
    const low = finiteOrNull(input?.low);
    const close = finiteOrNull(input?.close);
    const volume = finiteOrNull(input?.volume);
    if (!timestamp || !Number.isFinite(timeMs) || [open, high, low, close].some((value) => value === null)) return null;
    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) return null;
    const normalized = { ...input, timestamp, timeMs, open, high, low, close, volume };
    Object.defineProperty(normalized, VOLUME_PROVIDED_FLAG, {
      value: hasBarProvidedVolume(input),
      enumerable: false
    });
    return normalized;
  }

  function mergePriorBars(history, cluster, selected) {
    const selectedTime = selected.timeMs;
    return normalizeBars([...history, ...cluster]).filter((bar) => bar.timeMs < selectedTime);
  }

  function isBefore(left, right) {
    return left.timeMs < right.timeMs;
  }

  function dedupeEvidence(items) {
    const seen = new Set();
    return items.filter((item) => {
      if (seen.has(item.code)) return false;
      seen.add(item.code);
      return true;
    });
  }

  function intensityLabel(value) {
    return value === "strong" ? "Mạnh" : value === "moderate" ? "Vừa" : "Nhẹ";
  }

  function confidenceLabel(value) {
    return value === "high" ? "Bằng chứng đồng thuận" : value === "medium" ? "Có bằng chứng" : "Ít bằng chứng";
  }

  function finiteOrNull(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function normalizePercentOption(value, fallback, maximum) {
    if (value === null || value === undefined || String(value).trim() === "") {
      return fallback;
    }
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(maximum, Math.max(0, number)) : fallback;
  }

  function mean(values) {
    return values.length ? sum(values) / values.length : null;
  }

  function sum(values) {
    return values.reduce((total, value) => total + value, 0);
  }

  function maxOrNull(values) {
    const finite = values.filter(Number.isFinite);
    return finite.length ? Math.max(...finite) : null;
  }

  function minOrNull(values) {
    const finite = values.filter(Number.isFinite);
    return finite.length ? Math.min(...finite) : null;
  }

  function percentChange(current, previous) {
    return Number.isFinite(current) && Number.isFinite(previous) && previous !== 0
      ? ((current - previous) / Math.abs(previous)) * 100
      : 0;
  }

  function round(value, digits = 3) {
    return Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
  }

  function formatPrice(value) {
    if (!Number.isFinite(value)) return "--";
    return Number(value).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
  }

  function formatPercent(value) {
    return Number.isFinite(value) ? `${Number(value).toFixed(1)}%` : "--";
  }

  function formatSignedPercent(value) {
    if (!Number.isFinite(value)) return "--";
    return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
  }

  function formatCompact(value) {
    if (!Number.isFinite(value)) return "--";
    if (Math.abs(value) >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
    if (Math.abs(value) >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
    return String(Math.round(value));
  }

  const api = {
    STATE,
    DEFAULT_OPTIONS,
    normalizeBar,
    normalizeBars,
    analyzeCandle,
    analyzeCluster
  };

  globalScope.FinPilotCandleBattleEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
