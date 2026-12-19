(function (globalScope) {
  "use strict";

  // Pure replay state machine shared by the browser extension and Node tests.
  const ENGINE_VERSION = "2.0.0";
  const SESSION_SCHEMA_VERSION = "finpilot-replay-arena-v2";
  const RECORD_SCHEMA_VERSION = "finpilot-replay-record-v2";

  const STATUS = Object.freeze({
    AWAITING_DECISION: "awaiting_decision",
    IN_TRADE: "in_trade",
    RESOLVED: "resolved"
  });

  const OUTCOME = Object.freeze({
    TARGET_HIT: "target_hit",
    STOP_HIT: "stop_hit",
    TIMED_OUT: "timed_out",
    MANUAL_EXIT: "manual_exit",
    SKIPPED: "skipped"
  });

  const DIRECTION = Object.freeze({
    LONG: "long",
    SHORT: "short",
    SKIP: "skip"
  });

  const ENTRY_MODE = Object.freeze({
    NEXT_OPEN: "next_open",
    DECISION_CLOSE: "decision_close"
  });

  const BOTH_HIT_POLICY = Object.freeze({
    CONSERVATIVE: "conservative",
    OPTIMISTIC: "optimistic"
  });

  const MIN_VISIBLE_BARS = 8;
  const MIN_FUTURE_BARS = 5;
  const DEFAULT_MAX_HOLD_BARS = 20;
  const MAX_HOLD_BARS_CAP = 60;
  const MAX_COST_BPS_PER_SIDE = 500;

  function normalizeBar(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    const timestamp = typeof raw.timestamp === "string" ? raw.timestamp : null;
    const open = toFiniteNumber(raw.open);
    const high = toFiniteNumber(raw.high);
    const low = toFiniteNumber(raw.low);
    const close = toFiniteNumber(raw.close);
    if (
      !timestamp
      || !Number.isFinite(Date.parse(timestamp))
      || open === null
      || high === null
      || low === null
      || close === null
    ) {
      return null;
    }
    if (open <= 0 || close <= 0 || high <= 0 || low <= 0) {
      return null;
    }
    if (high < Math.max(open, close) || low > Math.min(open, close) || low > high) {
      return null;
    }
    return {
      timestamp,
      open,
      high,
      low,
      close,
      volume: toFiniteNumber(raw.volume)
    };
  }

  function normalizeBars(rawBars) {
    if (!Array.isArray(rawBars)) {
      return [];
    }
    const bars = rawBars.map(normalizeBar).filter(Boolean);
    bars.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    const seen = new Set();
    return bars.filter((bar) => {
      const instant = Date.parse(bar.timestamp);
      if (seen.has(instant)) {
        return false;
      }
      seen.add(instant);
      return true;
    });
  }

  // Seeded selection keeps scenarios and audit records reproducible.
  function pickStartIndex(totalBars, seed) {
    const minStart = MIN_VISIBLE_BARS;
    const maxStart = totalBars - MIN_FUTURE_BARS;
    if (maxStart <= minStart) {
      return minStart;
    }
    const span = maxStart - minStart;
    const normalizedSeed = Math.abs(Math.floor(toFiniteNumber(seed) ?? 0));
    return minStart + (normalizedSeed % span);
  }

  function createReplaySession(options = {}) {
    const bars = normalizeBars(options.bars);
    if (bars.length < MIN_VISIBLE_BARS + MIN_FUTURE_BARS) {
      throw new Error("Chuỗi nến lịch sử quá ngắn để tạo phiên luyện tập.");
    }
    const symbol = normalizeSymbol(options.symbol);
    if (!symbol) {
      throw new Error("Cần mã cổ phiếu hợp lệ gồm ba chữ cái để tạo phiên luyện tập.");
    }
    const seed = toFiniteNumber(options.seed);
    const requestedStart = Number.isInteger(options.visibleCount)
      ? clampInteger(options.visibleCount, MIN_VISIBLE_BARS, bars.length - MIN_FUTURE_BARS)
      : pickStartIndex(bars.length, seed ?? 0);
    const maxHoldBars = clampInteger(
      options.maxHoldBars ?? DEFAULT_MAX_HOLD_BARS,
      MIN_FUTURE_BARS,
      Math.min(MAX_HOLD_BARS_CAP, bars.length - requestedStart)
    );
    const provenance = sanitizeSerializable(options.provenance) || null;

    return {
      schema_version: SESSION_SCHEMA_VERSION,
      engine_version: ENGINE_VERSION,
      symbol,
      timeframe: normalizeTimeframe(options.timeframe),
      seed: seed ?? null,
      source: normalizeSource(options.source, provenance),
      provenance,
      bars,
      visible_count: requestedStart,
      max_hold_bars: maxHoldBars,
      entry_mode: normalizeEntryMode(options.entryMode ?? options.entry_mode),
      both_hit_policy: normalizeBothHitPolicy(options.bothHitPolicy ?? options.both_hit_policy),
      transaction_costs: normalizeTransactionCosts(options.transactionCosts || options.transaction_costs || options),
      status: STATUS.AWAITING_DECISION,
      decision: null,
      trade: null,
      revealed_after_entry: 0,
      score: null,
      replay_record: null
    };
  }

  function getVisibleBars(session) {
    if (!session || !Array.isArray(session.bars)) {
      return [];
    }
    return session.bars.slice(0, session.visible_count);
  }

  function getDecisionBar(session) {
    if (!session || !Array.isArray(session.bars)) {
      return null;
    }
    if (session.decision && Number.isInteger(session.decision.decided_at_bar)) {
      return session.bars[session.decision.decided_at_bar] || null;
    }
    return session.bars[session.visible_count - 1] || null;
  }

  function submitDecision(session, decisionInput = {}) {
    if (!session || session.status !== STATUS.AWAITING_DECISION) {
      throw new Error("Phiên luyện tập không ở trạng thái chờ quyết định.");
    }
    const direction = normalizeDirection(decisionInput.direction);
    const decisionBar = getDecisionBar(session);
    if (!decisionBar) {
      throw new Error("Không xác định được nến quyết định.");
    }
    const entryMode = normalizeEntryMode(
      decisionInput.entryMode ?? decisionInput.entry_mode ?? session.entry_mode
    );
    const bothHitPolicy = normalizeBothHitPolicy(
      decisionInput.bothHitPolicy ?? decisionInput.both_hit_policy ?? session.both_hit_policy
    );
    const transactionCosts = hasTransactionCostInput(decisionInput)
      ? normalizeTransactionCosts(decisionInput.transactionCosts || decisionInput.transaction_costs || decisionInput)
      : session.transaction_costs;

    if (direction === DIRECTION.SKIP) {
      session.decision = {
        direction: DIRECTION.SKIP,
        entry_mode: entryMode,
        entry_price: null,
        entry_timestamp: decisionBar.timestamp,
        invalidation_set: false,
        invalidation_price: null,
        target_price: null,
        decided_at_bar: session.visible_count - 1,
        decision_timestamp: decisionBar.timestamp
      };
      session.status = STATUS.RESOLVED;
      session.trade = null;
      session.score = buildScore(session);
      session.replay_record = buildReplayRecord(session);
      return session;
    }

    const invalidationPrice = parseOptionalPositivePrice(
      decisionInput.invalidationPrice ?? decisionInput.invalidation_price,
      "invalidationPrice"
    );
    const targetPrice = parseOptionalPositivePrice(
      decisionInput.targetPrice ?? decisionInput.target_price,
      "targetPrice"
    );
    validateTradeLevels(direction, decisionBar.close, invalidationPrice, targetPrice);

    const invalidationSet = invalidationPrice !== null || Boolean(decisionInput.invalidationSet);
    session.entry_mode = entryMode;
    session.both_hit_policy = bothHitPolicy;
    session.transaction_costs = transactionCosts;
    session.decision = {
      direction,
      entry_mode: entryMode,
      entry_price: entryMode === ENTRY_MODE.DECISION_CLOSE ? decisionBar.close : null,
      entry_timestamp: entryMode === ENTRY_MODE.DECISION_CLOSE ? decisionBar.timestamp : null,
      invalidation_set: invalidationSet,
      invalidation_price: invalidationPrice,
      target_price: targetPrice,
      decided_at_bar: session.visible_count - 1,
      decision_timestamp: decisionBar.timestamp
    };
    session.trade = createTrade(direction, entryMode, invalidationPrice, targetPrice, transactionCosts);
    if (entryMode === ENTRY_MODE.DECISION_CLOSE) {
      fillEntry(session, decisionBar, session.visible_count - 1, decisionBar.close);
    }
    session.status = STATUS.IN_TRADE;
    session.revealed_after_entry = 0;
    return session;
  }

  // Reveals exactly one previously hidden bar and resolves any triggered order.
  function advanceReplay(session) {
    if (!session || session.status !== STATUS.IN_TRADE) {
      return null;
    }
    if (session.visible_count >= session.bars.length) {
      resolveTrade(session, OUTCOME.TIMED_OUT);
      return null;
    }

    const barIndex = session.visible_count;
    const nextBar = session.bars[barIndex];
    session.visible_count += 1;

    if (session.trade.entry_pending) {
      fillEntry(session, nextBar, barIndex, nextBar.open);
    }

    session.revealed_after_entry += 1;
    session.trade.bars_held = session.revealed_after_entry;
    const gapOutcome = getGapTriggeredOutcome(session, nextBar);
    if (gapOutcome) {
      updateExcursionAtPrice(session.trade, nextBar.open);
      const exitPrice = getTriggeredExitPrice(session, nextBar, gapOutcome, barIndex);
      finalizeTrade(session, gapOutcome, exitPrice, nextBar.timestamp, barIndex);
      return nextBar;
    }

    updateExcursions(session.trade, nextBar);
    const triggeredOutcome = getIntrabarTriggeredOutcome(session, nextBar);
    if (triggeredOutcome) {
      const exitPrice = getTriggeredExitPrice(session, nextBar, triggeredOutcome, barIndex);
      finalizeTrade(session, triggeredOutcome, exitPrice, nextBar.timestamp, barIndex);
    } else if (session.revealed_after_entry >= session.max_hold_bars) {
      finalizeTrade(session, OUTCOME.TIMED_OUT, nextBar.close, nextBar.timestamp, barIndex);
    }
    return nextBar;
  }

  function exitTrade(session, exitInput = {}) {
    if (!session || session.status !== STATUS.IN_TRADE || !session.trade) {
      throw new Error("Không có lệnh luyện tập đang hoạt động để thoát.");
    }
    if (session.trade.entry_pending) {
      throw new Error("Lệnh chờ khớp ở giá mở cửa nến kế tiếp chưa được thực hiện.");
    }
    const currentBarIndex = session.visible_count - 1;
    const currentBar = session.bars[currentBarIndex] || null;
    const requestedExitPrice = parseOptionalPositivePrice(
      exitInput.price ?? exitInput.exitPrice ?? exitInput.exit_price,
      "exitPrice"
    );
    const exitPrice = requestedExitPrice ?? currentBar?.close ?? session.trade.entry_price;
    if (
      session.trade.bars_held === 0
      && requestedExitPrice !== null
      && requestedExitPrice !== session.trade.entry_price
    ) {
      throw new Error("Thoát ngay sau khi quyết định phải dùng đúng giá đóng cửa đã khớp.");
    }
    if (currentBar && (exitPrice < currentBar.low || exitPrice > currentBar.high)) {
      throw new Error("Giá thoát thủ công phải nằm trong biên độ của nến mới nhất đã hiển thị.");
    }
    const exitTimestamp = currentBar?.timestamp || session.trade.entry_timestamp;
    return finalizeTrade(session, OUTCOME.MANUAL_EXIT, exitPrice, exitTimestamp, currentBarIndex);
  }

  // Backward-compatible resolver retained for callers of the v1 engine.
  function resolveTrade(session, outcome, exitBar = null) {
    if (!session?.trade || session.status === STATUS.RESOLVED) {
      return session;
    }
    if (!Object.values(OUTCOME).includes(outcome) || outcome === OUTCOME.SKIPPED) {
      throw new Error(`Kết quả lệnh không được hỗ trợ: ${outcome}`);
    }
    if (session.trade.entry_pending) {
      const decisionBar = getDecisionBar(session);
      fillEntry(session, decisionBar, session.decision.decided_at_bar, decisionBar.close);
    }
    const lastVisible = normalizeBar(exitBar) || session.bars[session.visible_count - 1] || null;
    const exitPrice = outcome === OUTCOME.STOP_HIT && session.trade.invalidation_price !== null
      ? session.trade.invalidation_price
      : outcome === OUTCOME.TARGET_HIT && session.trade.target_price !== null
        ? session.trade.target_price
        : lastVisible?.close ?? session.trade.entry_price;
    const exitTimestamp = lastVisible?.timestamp || session.trade.entry_timestamp;
    const exitBarIndex = lastVisible
      ? Math.max(0, session.bars.findIndex((bar) => bar.timestamp === lastVisible.timestamp))
      : session.trade.entry_bar_index;
    return finalizeTrade(session, outcome, exitPrice, exitTimestamp, exitBarIndex);
  }

  function createTrade(direction, entryMode, invalidationPrice, targetPrice, transactionCosts) {
    return {
      direction,
      entry_mode: entryMode,
      entry_pending: entryMode === ENTRY_MODE.NEXT_OPEN,
      entry_price: null,
      effective_entry_price: null,
      entry_timestamp: null,
      entry_bar_index: null,
      invalidation_price: invalidationPrice,
      target_price: targetPrice,
      transaction_costs: transactionCosts,
      mfe_pct: 0,
      mae_pct: 0,
      outcome: null,
      exit_price: null,
      effective_exit_price: null,
      exit_timestamp: null,
      exit_bar_index: null,
      bars_held: 0,
      gross_return_pct: null,
      transaction_cost_pct: null,
      net_return_pct: null
    };
  }

  function fillEntry(session, bar, barIndex, rawPrice) {
    const trade = session.trade;
    const entryPrice = toFiniteNumber(rawPrice);
    if (!trade || !bar || entryPrice === null || entryPrice <= 0) {
      throw new Error("Không thể khớp lệnh luyện tập từ dữ liệu nến đã cung cấp.");
    }
    trade.entry_pending = false;
    trade.entry_price = entryPrice;
    trade.effective_entry_price = applyEntrySlippage(entryPrice, trade.direction, trade.transaction_costs);
    trade.entry_timestamp = bar.timestamp;
    trade.entry_bar_index = barIndex;
    session.decision.entry_price = entryPrice;
    session.decision.entry_timestamp = bar.timestamp;
  }

  function updateExcursions(trade, bar) {
    const longward = trade.direction === DIRECTION.LONG;
    const favorableExtreme = longward ? bar.high : bar.low;
    const adverseExtreme = longward ? bar.low : bar.high;
    trade.mfe_pct = Math.max(trade.mfe_pct, signedReturnPct(trade.entry_price, favorableExtreme, longward));
    trade.mae_pct = Math.min(trade.mae_pct, signedReturnPct(trade.entry_price, adverseExtreme, longward));
  }

  function updateExcursionAtPrice(trade, price) {
    const returnPct = signedReturnPct(
      trade.entry_price,
      price,
      trade.direction === DIRECTION.LONG
    );
    trade.mfe_pct = Math.max(trade.mfe_pct, returnPct);
    trade.mae_pct = Math.min(trade.mae_pct, returnPct);
  }

  // The open is chronologically known before the bar's unknown intraday path.
  // A stop gap always wins, even under optimistic policy, to avoid fake profit.
  function getGapTriggeredOutcome(session, bar) {
    const trade = session.trade;
    const isLong = trade.direction === DIRECTION.LONG;
    const stopGap = trade.invalidation_price !== null && (
      isLong ? bar.open <= trade.invalidation_price : bar.open >= trade.invalidation_price
    );
    if (stopGap) {
      return OUTCOME.STOP_HIT;
    }
    const targetGap = trade.target_price !== null && (
      isLong ? bar.open >= trade.target_price : bar.open <= trade.target_price
    );
    return targetGap ? OUTCOME.TARGET_HIT : null;
  }

  function getIntrabarTriggeredOutcome(session, bar) {
    const trade = session.trade;
    const isLong = trade.direction === DIRECTION.LONG;
    const stopHit = trade.invalidation_price !== null && (
      isLong ? bar.low <= trade.invalidation_price : bar.high >= trade.invalidation_price
    );
    const targetHit = trade.target_price !== null && (
      isLong ? bar.high >= trade.target_price : bar.low <= trade.target_price
    );
    if (stopHit && targetHit) {
      return session.both_hit_policy === BOTH_HIT_POLICY.OPTIMISTIC
        ? OUTCOME.TARGET_HIT
        : OUTCOME.STOP_HIT;
    }
    if (stopHit) {
      return OUTCOME.STOP_HIT;
    }
    return targetHit ? OUTCOME.TARGET_HIT : null;
  }

  function getTriggeredExitPrice(session, bar, outcome, barIndex) {
    const trade = session.trade;
    if (outcome === OUTCOME.TARGET_HIT) {
      const targetGapOnEntry = trade.entry_bar_index === barIndex && (
        trade.direction === DIRECTION.LONG
          ? bar.open >= trade.target_price
          : bar.open <= trade.target_price
      );
      // A target already crossed before a next-open fill cannot create profit.
      if (targetGapOnEntry) {
        return bar.open;
      }
      return trade.target_price;
    }
    const stop = trade.invalidation_price;
    if (trade.direction === DIRECTION.LONG && bar.open < stop) {
      return bar.open;
    }
    if (trade.direction === DIRECTION.SHORT && bar.open > stop) {
      return bar.open;
    }
    return stop;
  }

  function finalizeTrade(session, outcome, exitPrice, exitTimestamp, exitBarIndex) {
    const trade = session.trade;
    if (!trade || session.status === STATUS.RESOLVED) {
      return session;
    }
    const normalizedExit = toFiniteNumber(exitPrice);
    if (normalizedExit === null || normalizedExit <= 0) {
      throw new Error("Giá thoát lệnh luyện tập phải là số dương hợp lệ.");
    }
    trade.outcome = outcome;
    trade.exit_price = normalizedExit;
    trade.effective_exit_price = applyExitSlippage(normalizedExit, trade.direction, trade.transaction_costs);
    trade.exit_timestamp = exitTimestamp || trade.entry_timestamp;
    trade.exit_bar_index = Number.isInteger(exitBarIndex) ? exitBarIndex : session.visible_count - 1;
    const longward = trade.direction === DIRECTION.LONG;
    trade.gross_return_pct = signedReturnPct(trade.entry_price, trade.exit_price, longward);
    const afterSlippage = signedReturnPct(
      trade.effective_entry_price,
      trade.effective_exit_price,
      longward
    );
    const feePct = (trade.transaction_costs.fee_bps_per_side * 2) / 100;
    trade.net_return_pct = afterSlippage - feePct;
    trade.transaction_cost_pct = Math.max(0, trade.gross_return_pct - trade.net_return_pct);
    session.status = STATUS.RESOLVED;
    session.score = buildScore(session);
    session.replay_record = buildReplayRecord(session);
    return session;
  }

  // Calibration emphasizes explicit risk and rule-following without masking losses.
  function buildScore(session) {
    const decision = session?.decision;
    if (!decision) {
      return null;
    }
    if (decision.direction === DIRECTION.SKIP) {
      return {
        total: 35,
        outcome: OUTCOME.SKIPPED,
        result_return_pct: 0,
        gross_return_pct: 0,
        transaction_cost_pct: 0,
        mfe_pct: 0,
        mae_pct: 0,
        breakdown: {
          base: 35,
          took_stance: 0,
          set_invalidation: 0,
          planned_target: 0,
          outcome_discipline: 0,
          excursion: 0
        }
      };
    }

    const trade = session.trade || {};
    const netReturn = toFiniteNumber(trade.net_return_pct) ?? 0;
    const grossReturn = toFiniteNumber(trade.gross_return_pct) ?? netReturn;
    const mfe = toFiniteNumber(trade.mfe_pct) ?? 0;
    const mae = toFiniteNumber(trade.mae_pct) ?? 0;
    const base = 35;
    const tookStance = 10;
    const setInvalidation = decision.invalidation_set ? 15 : 0;
    const plannedTarget = decision.target_price !== null ? 5 : 0;
    const outcomeDiscipline = {
      [OUTCOME.TARGET_HIT]: 15,
      [OUTCOME.STOP_HIT]: 12,
      [OUTCOME.MANUAL_EXIT]: 5,
      [OUTCOME.TIMED_OUT]: 0
    }[trade.outcome] ?? 0;
    const excursion = Math.round(clampNumber((netReturn * 4) + (mae * 1.5), -20, 18));
    const total = clampInteger(
      base + tookStance + setInvalidation + plannedTarget + outcomeDiscipline + excursion,
      0,
      100
    );

    return {
      total,
      outcome: trade.outcome || OUTCOME.TIMED_OUT,
      result_return_pct: round2(netReturn),
      gross_return_pct: round2(grossReturn),
      transaction_cost_pct: round2(trade.transaction_cost_pct ?? 0),
      mfe_pct: round2(mfe),
      mae_pct: round2(mae),
      breakdown: {
        base,
        took_stance: tookStance,
        set_invalidation: setInvalidation,
        planned_target: plannedTarget,
        outcome_discipline: outcomeDiscipline,
        excursion
      }
    };
  }

  function buildReplayRecord(session) {
    if (!session?.decision || session.status !== STATUS.RESOLVED) {
      return null;
    }
    const trade = session.trade;
    return {
      schema_version: RECORD_SCHEMA_VERSION,
      engine_version: ENGINE_VERSION,
      symbol: session.symbol,
      timeframe: session.timeframe,
      seed: session.seed,
      decision_date: session.decision.decision_timestamp,
      decision_bar_index: session.decision.decided_at_bar,
      direction: session.decision.direction,
      entry_mode: session.decision.entry_mode,
      entry_price: trade?.entry_price ?? null,
      effective_entry_price: trade?.effective_entry_price ?? null,
      entry_timestamp: trade?.entry_timestamp ?? null,
      entry_bar_index: trade?.entry_bar_index ?? null,
      invalidation_price: session.decision.invalidation_price,
      target_price: session.decision.target_price,
      exit_price: trade?.exit_price ?? null,
      effective_exit_price: trade?.effective_exit_price ?? null,
      exit_timestamp: trade?.exit_timestamp ?? null,
      exit_bar_index: trade?.exit_bar_index ?? null,
      bars_held: trade?.bars_held ?? 0,
      mfe_pct: round2(trade?.mfe_pct ?? 0),
      mae_pct: round2(trade?.mae_pct ?? 0),
      gross_return_pct: round2(trade?.gross_return_pct ?? 0),
      transaction_cost_pct: round2(trade?.transaction_cost_pct ?? 0),
      net_return_pct: round2(trade?.net_return_pct ?? 0),
      outcome: trade?.outcome || OUTCOME.SKIPPED,
      both_hit_policy: session.both_hit_policy,
      transaction_costs: sanitizeSerializable(session.transaction_costs),
      source: session.source,
      provenance: sanitizeSerializable(session.provenance),
      score: sanitizeSerializable(session.score)
    };
  }

  function getReplayRecord(session) {
    const record = session?.replay_record || buildReplayRecord(session);
    return sanitizeSerializable(record);
  }

  function validateTradeLevels(direction, referencePrice, invalidationPrice, targetPrice) {
    if (direction === DIRECTION.LONG) {
      if (invalidationPrice !== null && invalidationPrice >= referencePrice) {
        throw new Error("Giá bác bỏ lệnh Long phải thấp hơn giá đóng cửa nến quyết định.");
      }
      if (targetPrice !== null && targetPrice <= referencePrice) {
        throw new Error("Giá mục tiêu lệnh Long phải cao hơn giá đóng cửa nến quyết định.");
      }
      return;
    }
    if (invalidationPrice !== null && invalidationPrice <= referencePrice) {
      throw new Error("Giá bác bỏ lệnh Short phải cao hơn giá đóng cửa nến quyết định.");
    }
    if (targetPrice !== null && targetPrice >= referencePrice) {
      throw new Error("Giá mục tiêu lệnh Short phải thấp hơn giá đóng cửa nến quyết định.");
    }
  }

  function normalizeTransactionCosts(raw = {}) {
    const feeBps = readCostBps(raw, ["feeBpsPerSide", "fee_bps_per_side", "feeBps", "fee_bps"], ["feePct", "fee_pct"]);
    const slippageBps = readCostBps(
      raw,
      ["slippageBpsPerSide", "slippage_bps_per_side", "slippageBps", "slippage_bps"],
      ["slippagePct", "slippage_pct"]
    );
    return {
      fee_bps_per_side: clampNumber(feeBps ?? 0, 0, MAX_COST_BPS_PER_SIDE),
      slippage_bps_per_side: clampNumber(slippageBps ?? 0, 0, MAX_COST_BPS_PER_SIDE)
    };
  }

  function readCostBps(raw, bpsKeys, pctKeys) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    for (const key of bpsKeys) {
      if (raw[key] !== undefined && raw[key] !== null && raw[key] !== "") {
        return toFiniteNumber(raw[key]);
      }
    }
    for (const key of pctKeys) {
      if (raw[key] !== undefined && raw[key] !== null && raw[key] !== "") {
        const pct = toFiniteNumber(raw[key]);
        return pct === null ? null : pct * 100;
      }
    }
    return null;
  }

  function hasTransactionCostInput(input) {
    if (!input || typeof input !== "object") {
      return false;
    }
    if (input.transactionCosts || input.transaction_costs) {
      return true;
    }
    return Object.keys(input).some((key) => /^(fee|slippage)(Bps|Pct|_bps|_pct)/.test(key));
  }

  function applyEntrySlippage(price, direction, costs) {
    const rate = costs.slippage_bps_per_side / 10000;
    return direction === DIRECTION.LONG ? price * (1 + rate) : price * (1 - rate);
  }

  function applyExitSlippage(price, direction, costs) {
    const rate = costs.slippage_bps_per_side / 10000;
    return direction === DIRECTION.LONG ? price * (1 - rate) : price * (1 + rate);
  }

  function signedReturnPct(entry, price, longward) {
    const entryNumber = toFiniteNumber(entry);
    const priceNumber = toFiniteNumber(price);
    if (entryNumber === null || priceNumber === null || entryNumber <= 0) {
      return 0;
    }
    const rawPct = ((priceNumber - entryNumber) / entryNumber) * 100;
    return longward ? rawPct : -rawPct;
  }

  function normalizeDirection(value) {
    const direction = String(value || "").trim().toLowerCase();
    if (Object.values(DIRECTION).includes(direction)) {
      return direction;
    }
    throw new Error(`Hướng quyết định không hợp lệ: ${value}`);
  }

  function normalizeEntryMode(value) {
    const mode = String(value || ENTRY_MODE.NEXT_OPEN).trim().toLowerCase();
    if (mode === ENTRY_MODE.NEXT_OPEN || mode === ENTRY_MODE.DECISION_CLOSE) {
      return mode;
    }
    throw new Error(`Chế độ khớp lệnh luyện tập không hợp lệ: ${value}`);
  }

  function normalizeBothHitPolicy(value) {
    const policy = String(value || BOTH_HIT_POLICY.CONSERVATIVE).trim().toLowerCase();
    if (policy === BOTH_HIT_POLICY.CONSERVATIVE || policy === "stop_first") {
      return BOTH_HIT_POLICY.CONSERVATIVE;
    }
    if (policy === BOTH_HIT_POLICY.OPTIMISTIC || policy === "target_first") {
      return BOTH_HIT_POLICY.OPTIMISTIC;
    }
    throw new Error(`Chính sách xử lý nến chạm cả stop và target không hợp lệ: ${value}`);
  }

  function normalizeSymbol(value) {
    if (value === null || value === undefined) {
      return null;
    }
    const symbol = String(value).replace(/^HOSE:/i, "").trim().toUpperCase();
    return /^[A-Z]{3}$/.test(symbol) ? symbol : null;
  }

  function normalizeTimeframe(value) {
    const timeframe = String(value || "1D").trim().toUpperCase();
    return timeframe || "1D";
  }

  function normalizeSource(value, provenance) {
    const explicit = typeof value === "string" ? value.trim() : "";
    const fromProvenance = provenance && typeof provenance.provider === "string"
      ? provenance.provider.trim()
      : "";
    return (explicit || fromProvenance || "unknown").slice(0, 120);
  }

  function parseOptionalPositivePrice(value, label) {
    if (value === null || value === undefined || value === "") {
      return null;
    }
    const number = toFiniteNumber(value);
    if (number === null || number <= 0) {
      throw new Error(`${label} phải là số dương hợp lệ.`);
    }
    return number;
  }

  function sanitizeSerializable(value, depth = 0) {
    if (value === null || value === undefined) {
      return value === null ? null : undefined;
    }
    if (depth > 8) {
      return null;
    }
    if (typeof value === "string" || typeof value === "boolean") {
      return value;
    }
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeSerializable(item, depth + 1));
    }
    if (typeof value === "object") {
      const clean = {};
      Object.keys(value).sort().forEach((key) => {
        const item = sanitizeSerializable(value[key], depth + 1);
        if (item !== undefined) {
          clean[key] = item;
        }
      });
      return clean;
    }
    return undefined;
  }

  function toFiniteNumber(value) {
    if (value === null || value === undefined || value === "") {
      return null;
    }
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function clampNumber(value, min, max) {
    const number = toFiniteNumber(value) ?? 0;
    return Math.max(min, Math.min(max, number));
  }

  function clampInteger(value, min, max) {
    return Math.round(clampNumber(value, min, max));
  }

  function round2(value) {
    const number = toFiniteNumber(value);
    return number === null ? null : Math.round(number * 100) / 100;
  }

  const api = {
    ENGINE_VERSION,
    SESSION_SCHEMA_VERSION,
    RECORD_SCHEMA_VERSION,
    STATUS,
    OUTCOME,
    DIRECTION,
    ENTRY_MODE,
    BOTH_HIT_POLICY,
    MIN_VISIBLE_BARS,
    MIN_FUTURE_BARS,
    normalizeBar,
    normalizeBars,
    pickStartIndex,
    createReplaySession,
    getVisibleBars,
    getDecisionBar,
    submitDecision,
    advanceReplay,
    exitTrade,
    resolveTrade,
    buildScore,
    buildReplayRecord,
    getReplayRecord
  };

  globalScope.FinPilotReplayArenaEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
