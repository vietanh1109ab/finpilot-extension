(function (globalScope) {
  "use strict";

  const SCHEMA_VERSION = "finpilot-setup-plan-v2";
  const SCHEMA_MIGRATION_REGISTRY = Object.freeze({
    "finpilot-setup-plan-v1": Object.freeze({
      to: SCHEMA_VERSION,
      migrate: migrateSetupPlanV1ToV2
    })
  });
  const STATUS = Object.freeze({
    WATCHING: "watching",
    CONFIRMED: "confirmed",
    INVALIDATED: "invalidated",
    EXPIRED: "expired",
    CANCELLED: "cancelled"
  });
  const EVALUATION_MODE = Object.freeze({
    SPOT: "spot",
    BAR_CLOSE: "bar_close"
  });
  const STRATEGY_VERSION = "setup-coach-v2";
  const SOURCES = new Set(["widget", "battle_beacon"]);
  const SIDES = new Set(["buyers", "sellers", "balanced"]);
  const CONFIDENCE = new Set(["low", "medium", "high"]);
  const TERMINAL_STATUSES = new Set([STATUS.CONFIRMED, STATUS.INVALIDATED, STATUS.EXPIRED]);
  const MAX_STORED_PLANS = 200;
  const MAX_ACTIVE_PLANS = 200;
  const HOUR_MS = 60 * 60 * 1000;
  const DAY_MS = 24 * HOUR_MS;

  function createSetupPlan(input, now) {
    if (!isRecord(input)) {
      return null;
    }
    const createdAtMs = resolveNow(now);
    if (createdAtMs === null) {
      return null;
    }
    const battle = isRecord(input.battle) ? input.battle : input;
    const selectedInput = input.selected || battle.selected_bar;
    const anchor = normalizeAnchor(selectedInput);
    const thesis = normalizeThesis({
      battle_state: battle.state,
      side: battle.side,
      label: battle.label,
      observation: battle.observation,
      interpretation: battle.interpretation,
      confidence: battle.confidence
    });
    const inputSymbol = input.symbol === undefined ? null : normalizeSymbol(input.symbol);
    const selectedSymbol = selectedInput?.symbol === undefined ? null : normalizeSymbol(selectedInput.symbol);
    const inputTimeframe = input.timeframe === undefined ? null : normalizeTimeframe(input.timeframe);
    const selectedTimeframe = selectedInput?.timeframe === undefined ? null : normalizeTimeframe(selectedInput.timeframe);
    const symbol = inputSymbol || selectedSymbol;
    const timeframe = inputTimeframe || selectedTimeframe;
    const source = input.source === undefined
      ? "widget"
      : SOURCES.has(input.source) ? input.source : null;
    const requestedId = input.id === undefined ? null : normalizeId(input.id);
    if (
      !anchor || !thesis || !symbol || !timeframe || !source
      || (input.id !== undefined && !requestedId)
      || (input.symbol !== undefined && !inputSymbol)
      || (selectedInput?.symbol !== undefined && !selectedSymbol)
      || (input.timeframe !== undefined && !inputTimeframe)
      || (selectedInput?.timeframe !== undefined && !selectedTimeframe)
      || (inputSymbol && selectedSymbol && inputSymbol !== selectedSymbol)
      || (inputTimeframe && selectedTimeframe && inputTimeframe !== selectedTimeframe)
    ) {
      return null;
    }

    const explicitExpiry = input.expiresAt ?? input.expires_at;
    const expiresAtMs = explicitExpiry === undefined
      ? createdAtMs + expiryDurationForTimeframe(timeframe)
      : parseTimestampMs(explicitExpiry);
    const activationInput = input.activationAt ?? input.activation_at;
    const activationAtMs = activationInput === undefined ? createdAtMs : parseTimestampMs(activationInput);
    const evaluationModeInput = input.evaluationMode ?? input.evaluation_mode;
    const evaluationMode = evaluationModeInput === undefined
      ? EVALUATION_MODE.SPOT
      : normalizeEvaluationMode(evaluationModeInput);
    const strategyVersion = normalizeStrategyVersion(
      input.strategyVersion ?? input.strategy_version ?? battle.strategy_version ?? STRATEGY_VERSION
    );
    const conditions = buildConditions(battle, thesis.side, anchor);
    if (
      expiresAtMs === null || activationAtMs === null || expiresAtMs <= createdAtMs
      || activationAtMs < createdAtMs || activationAtMs >= expiresAtMs
      || !evaluationMode || !strategyVersion || !conditions
    ) {
      return null;
    }

    const id = requestedId || createPlanId(symbol, timeframe, anchor.timestamp, createdAtMs);
    return normalizeSetupPlan({
      id,
      schema_version: SCHEMA_VERSION,
      symbol,
      timeframe,
      status: STATUS.WATCHING,
      created_at: toIso(createdAtMs),
      updated_at: toIso(createdAtMs),
      activation_at: toIso(activationAtMs),
      expires_at: toIso(expiresAtMs),
      evaluation_mode: evaluationMode,
      strategy_version: strategyVersion,
      source,
      anchor,
      thesis,
      conditions,
      journal: normalizeJournal(input.journal, thesis, conditions),
      archived_at: null,
      transition: null
    });
  }

  function normalizeSetupPlan(value) {
    if (!isRecord(value)) {
      return null;
    }
    const candidate = migrateSetupPlan(value);
    if (!candidate || candidate.schema_version !== SCHEMA_VERSION) {
      return null;
    }
    const id = normalizeId(candidate.id);
    const symbol = normalizeSymbol(candidate.symbol);
    const timeframe = normalizeTimeframe(candidate.timeframe);
    const status = Object.values(STATUS).includes(candidate.status) ? candidate.status : null;
    const createdAtMs = parseTimestampMs(candidate.created_at);
    const updatedAtMs = parseTimestampMs(candidate.updated_at);
    const activationAtMs = candidate.activation_at === undefined
      ? createdAtMs
      : parseTimestampMs(candidate.activation_at);
    const expiresAtMs = parseTimestampMs(candidate.expires_at);
    const evaluationMode = candidate.evaluation_mode === undefined
      ? EVALUATION_MODE.SPOT
      : normalizeEvaluationMode(candidate.evaluation_mode);
    const strategyVersion = candidate.strategy_version === undefined
      ? STRATEGY_VERSION
      : normalizeStrategyVersion(candidate.strategy_version);
    const source = SOURCES.has(candidate.source) ? candidate.source : null;
    const anchor = normalizeAnchor(candidate.anchor);
    const thesis = normalizeThesis(candidate.thesis);
    if (
      !id || !symbol || !timeframe || !status || !source || !anchor || !thesis
      || createdAtMs === null || updatedAtMs === null || activationAtMs === null || expiresAtMs === null
      || updatedAtMs < createdAtMs || activationAtMs < createdAtMs || activationAtMs >= expiresAtMs
      || expiresAtMs <= createdAtMs || !evaluationMode || !strategyVersion
    ) {
      return null;
    }
    const conditions = normalizeConditions(candidate.conditions);
    if (!conditions) {
      return null;
    }
    const expectedInputDigest = buildInputDigest({
      symbol,
      timeframe,
      source,
      activationAtMs,
      evaluationMode,
      strategyVersion,
      anchor,
      thesis,
      conditions
    });
    const inputDigest = candidate.input_digest === undefined
      ? expectedInputDigest
      : normalizeInputDigest(candidate.input_digest);
    if (!inputDigest || inputDigest !== expectedInputDigest) {
      return null;
    }
    const transition = normalizeTransition(
      candidate.transition,
      status,
      createdAtMs,
      updatedAtMs,
      expiresAtMs,
      activationAtMs,
      evaluationMode
    );
    if ((status === STATUS.WATCHING && transition !== null) || (status !== STATUS.WATCHING && !transition)) {
      return null;
    }
    const expectedTransitionCondition = status === STATUS.CONFIRMED
      ? conditions.confirmation
      : status === STATUS.INVALIDATED ? conditions.invalidation : null;
    if (transition && !sameCondition(transition.condition, expectedTransitionCondition)) {
      return null;
    }
    const journal = normalizeJournal(candidate.journal, thesis, conditions);
    const archivedAtMs = candidate.archived_at === null || candidate.archived_at === undefined
      ? null
      : parseTimestampMs(candidate.archived_at);
    if (!journal || (archivedAtMs !== null && (status === STATUS.WATCHING || archivedAtMs < createdAtMs))) {
      return null;
    }

    return {
      id,
      schema_version: SCHEMA_VERSION,
      symbol,
      timeframe,
      status,
      created_at: toIso(createdAtMs),
      updated_at: toIso(updatedAtMs),
      activation_at: toIso(activationAtMs),
      expires_at: toIso(expiresAtMs),
      evaluation_mode: evaluationMode,
      strategy_version: strategyVersion,
      input_digest: inputDigest,
      source,
      anchor,
      thesis,
      conditions,
      journal,
      archived_at: archivedAtMs === null ? null : toIso(archivedAtMs),
      transition
    };
  }

  function normalizeSetupPlans(values) {
    const normalized = (Array.isArray(values) ? values : [])
      .map(normalizeSetupPlan)
      .filter(Boolean)
      .sort((left, right) => (
        Date.parse(right.updated_at) - Date.parse(left.updated_at)
        || Date.parse(right.created_at) - Date.parse(left.created_at)
        || right.id.localeCompare(left.id)
      ));
    const seen = new Set();
    const watchedAnchors = new Set();
    const unique = normalized.filter((plan) => {
      if (seen.has(plan.id)) {
        return false;
      }
      seen.add(plan.id);
      if (plan.status === STATUS.WATCHING) {
        const anchorKey = `${plan.symbol}|${plan.timeframe}|${plan.anchor.timestamp}`;
        if (watchedAnchors.has(anchorKey)) {
          return false;
        }
        watchedAnchors.add(anchorKey);
      }
      return true;
    });
    return limitPreservingActive(unique, (plan) => plan.status === STATUS.WATCHING, MAX_STORED_PLANS);
  }

  function assessSetupPlanQuota(values) {
    const input = Array.isArray(values) ? values : [];
    const normalized = input.map(normalizeSetupPlan).filter(Boolean);
    const unique = deduplicateSetupPlans(normalized);
    const activePlans = unique.filter((plan) => plan.status === STATUS.WATCHING);
    const terminalPlans = unique.filter((plan) => plan.status !== STATUS.WATCHING);
    const remainingActiveSlots = Math.max(0, MAX_ACTIVE_PLANS - activePlans.length);
    return {
      limit: MAX_ACTIVE_PLANS,
      input_count: input.length,
      valid_count: normalized.length,
      unique_count: unique.length,
      invalid_count: input.length - normalized.length,
      active_count: activePlans.length,
      terminal_count: terminalPlans.length,
      remaining_active_slots: remainingActiveSlots,
      can_create: remainingActiveSlots > 0,
      status: activePlans.length > MAX_ACTIVE_PLANS
        ? "quota_exceeded"
        : activePlans.length === MAX_ACTIVE_PLANS ? "quota_full" : "quota_available"
    };
  }

  function evaluateSetupPlan(planInput, snapshotInput, now) {
    const plan = normalizeSetupPlan(planInput);
    if (!plan) {
      return evaluationResult(null, null, false, "invalid_plan");
    }
    if (plan.status !== STATUS.WATCHING) {
      return evaluationResult(plan, null, false, "not_watching");
    }
    const evaluatedAtMs = resolveNow(now);
    if (evaluatedAtMs === null || evaluatedAtMs < Date.parse(plan.created_at)) {
      return evaluationResult(plan, null, false, "invalid_now");
    }
    const expiresAtMs = Date.parse(plan.expires_at);
    if (evaluatedAtMs >= expiresAtMs) {
      return expireSetupPlan(plan, evaluatedAtMs, snapshotInput);
    }
    const snapshot = normalizeSnapshot(snapshotInput, evaluatedAtMs);
    if (!snapshot) {
      return evaluationResult(plan, null, false, "invalid_snapshot");
    }
    if (snapshot.symbol !== plan.symbol) {
      return evaluationResult(plan, null, false, "symbol_mismatch");
    }
    if (snapshot.timeframe !== plan.timeframe) {
      return evaluationResult(plan, null, false, "timeframe_mismatch");
    }
    const createdAtMs = Date.parse(plan.created_at);
    if (snapshot.capturedAtMs < createdAtMs) {
      return evaluationResult(plan, null, false, "stale_snapshot");
    }
    if (snapshot.capturedAtMs > evaluatedAtMs) {
      return evaluationResult(plan, null, false, "future_snapshot");
    }

    const eligibilityReason = snapshotEligibilityReason(plan, snapshot, evaluatedAtMs);
    if (eligibilityReason) {
      return evaluationResult(plan, null, false, eligibilityReason);
    }

    let nextStatus = null;
    let matchedCondition = null;
    if (conditionMatches(plan.conditions.invalidation, snapshot.price)) {
      nextStatus = STATUS.INVALIDATED;
      matchedCondition = plan.conditions.invalidation;
    } else if (conditionMatches(plan.conditions.confirmation, snapshot.price)) {
      nextStatus = STATUS.CONFIRMED;
      matchedCondition = plan.conditions.confirmation;
    }
    if (!nextStatus) {
      return evaluationResult(plan, null, false, "watching");
    }

    const transition = {
      from_status: STATUS.WATCHING,
      to_status: nextStatus,
      occurred_at: toIso(snapshot.capturedAtMs),
      captured_at: toIso(snapshot.capturedAtMs),
      price: snapshot.price,
      snapshot_source: plan.evaluation_mode,
      bar_timestamp: snapshot.barTimestampMs === null ? null : toIso(snapshot.barTimestampMs),
      condition: matchedCondition ? { ...matchedCondition } : null
    };
    const nextPlan = normalizeSetupPlan({
      ...plan,
      status: nextStatus,
      updated_at: toIso(evaluatedAtMs),
      transition
    });
    return nextPlan
      ? evaluationResult(nextPlan, nextPlan.transition, true, nextStatus)
      : evaluationResult(plan, null, false, "invalid_transition");
  }

  function expireSetupPlan(planInput, now, lastKnownSnapshotInput) {
    const plan = normalizeSetupPlan(planInput);
    if (!plan) {
      return evaluationResult(null, null, false, "invalid_plan");
    }
    if (plan.status !== STATUS.WATCHING) {
      return evaluationResult(plan, null, false, "not_watching");
    }
    const evaluatedAtMs = resolveNow(now);
    const expiresAtMs = Date.parse(plan.expires_at);
    if (evaluatedAtMs === null || evaluatedAtMs < expiresAtMs) {
      return evaluationResult(plan, null, false, "not_expired");
    }
    const candidate = normalizeSnapshot(lastKnownSnapshotInput, evaluatedAtMs);
    const lastKnownSnapshot = candidate
      && candidate.symbol === plan.symbol
      && candidate.timeframe === plan.timeframe
      && candidate.capturedAtMs >= Date.parse(plan.created_at)
      && candidate.capturedAtMs <= expiresAtMs
      ? candidate
      : null;
    const transition = {
      from_status: STATUS.WATCHING,
      to_status: STATUS.EXPIRED,
      occurred_at: toIso(expiresAtMs),
      captured_at: lastKnownSnapshot ? toIso(lastKnownSnapshot.capturedAtMs) : null,
      price: lastKnownSnapshot ? lastKnownSnapshot.price : null,
      snapshot_source: lastKnownSnapshot ? "last_known" : "none",
      bar_timestamp: lastKnownSnapshot?.barTimestampMs === null || lastKnownSnapshot?.barTimestampMs === undefined
        ? null
        : toIso(lastKnownSnapshot.barTimestampMs),
      condition: null
    };
    const nextPlan = normalizeSetupPlan({
      ...plan,
      status: STATUS.EXPIRED,
      updated_at: toIso(evaluatedAtMs),
      transition
    });
    return nextPlan
      ? evaluationResult(nextPlan, nextPlan.transition, true, STATUS.EXPIRED)
      : evaluationResult(plan, null, false, "invalid_transition");
  }

  function cancelSetupPlan(planInput, now) {
    const plan = normalizeSetupPlan(planInput);
    const cancelledAtMs = resolveNow(now);
    if (!plan || plan.status !== STATUS.WATCHING || cancelledAtMs === null || cancelledAtMs < Date.parse(plan.created_at)) {
      return evaluationResult(plan, null, false, !plan ? "invalid_plan" : "not_watching");
    }
    const transition = {
      from_status: STATUS.WATCHING,
      to_status: STATUS.CANCELLED,
      occurred_at: toIso(cancelledAtMs),
      captured_at: null,
      price: null,
      snapshot_source: "user_action",
      bar_timestamp: null,
      condition: null
    };
    const nextPlan = normalizeSetupPlan({
      ...plan,
      status: STATUS.CANCELLED,
      updated_at: toIso(cancelledAtMs),
      transition
    });
    return nextPlan
      ? evaluationResult(nextPlan, nextPlan.transition, true, STATUS.CANCELLED)
      : evaluationResult(plan, null, false, "invalid_transition");
  }

  function archiveSetupPlan(planInput, now) {
    const plan = normalizeSetupPlan(planInput);
    const archivedAtMs = resolveNow(now);
    if (!plan || plan.status === STATUS.WATCHING || archivedAtMs === null || archivedAtMs < Date.parse(plan.updated_at)) {
      return evaluationResult(plan, null, false, !plan ? "invalid_plan" : "not_archivable");
    }
    const nextPlan = normalizeSetupPlan({
      ...plan,
      archived_at: toIso(archivedAtMs)
    });
    return nextPlan
      ? evaluationResult(nextPlan, nextPlan.transition, true, "archived")
      : evaluationResult(plan, null, false, "invalid_archive");
  }

  function updateSetupJournal(planInput, patch, now) {
    const plan = normalizeSetupPlan(planInput);
    const updatedAtMs = resolveNow(now);
    if (!plan || !isRecord(patch) || updatedAtMs === null || updatedAtMs < Date.parse(plan.updated_at)) {
      return evaluationResult(plan, null, false, !plan ? "invalid_plan" : "invalid_journal_update");
    }
    const journal = normalizeJournal({ ...plan.journal, ...patch }, plan.thesis, plan.conditions);
    if (!journal) {
      return evaluationResult(plan, null, false, "invalid_journal");
    }
    const nextPlan = normalizeSetupPlan({
      ...plan,
      journal,
      updated_at: toIso(updatedAtMs)
    });
    return nextPlan
      ? evaluationResult(nextPlan, nextPlan.transition, true, "journal_updated")
      : evaluationResult(plan, null, false, "invalid_journal");
  }

  function buildSetupAlert(planInput, transitionInput, snapshotInput) {
    const plan = normalizeSetupPlan(planInput);
    if (!plan || !TERMINAL_STATUSES.has(plan.status)) {
      return null;
    }
    const transition = normalizeTransition(
      transitionInput,
      plan.status,
      Date.parse(plan.created_at),
      Date.parse(plan.updated_at),
      Date.parse(plan.expires_at),
      Date.parse(plan.activation_at),
      plan.evaluation_mode
    );
    if (
      !transition
      || transition.to_status !== plan.status
      || !sameTransition(transition, plan.transition)
    ) {
      return null;
    }
    const snapshot = normalizeSnapshot(snapshotInput, Date.parse(plan.updated_at));
    const transitionHasSnapshot = transition.price !== null && transition.captured_at !== null;
    if (transitionHasSnapshot) {
      if (
        !snapshot || snapshot.symbol !== plan.symbol || snapshot.timeframe !== plan.timeframe
        || snapshot.price !== transition.price
        || snapshot.capturedAtMs !== Date.parse(transition.captured_at)
      ) {
        return null;
      }
    } else if (plan.status !== STATUS.EXPIRED) {
      return null;
    } else if (snapshot && (
      snapshot.symbol !== plan.symbol || snapshot.timeframe !== plan.timeframe
      || snapshot.capturedAtMs > Date.parse(plan.updated_at)
    )) {
      return null;
    }
    const rule = buildTransitionRule(plan, transition);
    return {
      event_id: `${plan.id}-${plan.status}-${Date.parse(transition.occurred_at)}`,
      symbol: plan.symbol,
      detected_at: transition.occurred_at,
      severity: plan.status === STATUS.CONFIRMED ? "strong" : "attention",
      signal_type: `setup_${plan.status}`,
      signal_label: buildSignalLabel(plan),
      triggered_rules: rule ? [rule] : [],
      market_snapshot: {
        price: snapshot?.price ?? null,
        captured_at_ms: snapshot?.capturedAtMs ?? null,
        timeframe: plan.timeframe,
        anchor_timestamp: plan.anchor.timestamp,
        activation_at: plan.activation_at,
        evaluation_mode: plan.evaluation_mode,
        snapshot_source: transitionHasSnapshot ? transition.snapshot_source : snapshot ? "detection" : "none"
      },
      source: "Setup Plan",
      setup_plan_id: plan.id,
      setup_plan_status: plan.status
    };
  }

  function buildConditions(battle, side, anchor) {
    const explicitConfirmation = normalizeAnyCondition(battle?.confirmation);
    const explicitInvalidation = battle?.invalidation?.type === "none"
      ? null
      : normalizeAnyCondition(battle?.invalidation);
    if (explicitConfirmation && (explicitInvalidation || battle?.invalidation?.type === "none")) {
      return { confirmation: explicitConfirmation, invalidation: explicitInvalidation };
    }

    const midpoint = (anchor.high + anchor.low) / 2;
    if (side === "buyers") {
      return {
        confirmation: {
          type: "price_above",
          price: anchor.high,
          label: `Giá vượt ${formatNumber(anchor.high)}`
        },
        invalidation: {
          type: "price_below",
          price: midpoint,
          label: `Giá xuống dưới ${formatNumber(midpoint)}`
        }
      };
    }
    if (side === "sellers") {
      return {
        confirmation: {
          type: "price_below",
          price: anchor.low,
          label: `Giá xuống dưới ${formatNumber(anchor.low)}`
        },
        invalidation: {
          type: "price_above",
          price: midpoint,
          label: `Giá vượt ${formatNumber(midpoint)}`
        }
      };
    }
    return {
      confirmation: {
        type: "price_outside",
        lower: anchor.low,
        upper: anchor.high,
        label: `Giá thoát khỏi biên ${formatNumber(anchor.low)}-${formatNumber(anchor.high)}`
      },
      invalidation: null
    };
  }

  function normalizeConditions(value) {
    if (!isRecord(value)) {
      return null;
    }
    const confirmation = normalizeAnyCondition(value.confirmation);
    const invalidation = value.invalidation === null || value.invalidation === undefined
      ? null
      : normalizeAnyCondition(value.invalidation);
    return confirmation
      && (invalidation || value.invalidation === null || value.invalidation === undefined)
      && conditionsAreCoherent(confirmation, invalidation)
      ? { confirmation, invalidation }
      : null;
  }

  function conditionsAreCoherent(confirmation, invalidation) {
    if (confirmation.type === "price_outside") {
      return invalidation === null;
    }
    if (invalidation === null) {
      return true;
    }
    if (confirmation.type === "price_above" && invalidation.type === "price_below") {
      return invalidation.price <= confirmation.price;
    }
    if (confirmation.type === "price_below" && invalidation.type === "price_above") {
      return confirmation.price <= invalidation.price;
    }
    return false;
  }

  function normalizeAnyCondition(value) {
    if (value?.type === "price_outside") {
      return normalizeOutsideCondition(value);
    }
    if (value?.type === "price_above" || value?.type === "price_below") {
      return normalizePriceCondition(value, value.type);
    }
    return null;
  }

  function normalizePriceCondition(value, expectedType) {
    const price = strictPositiveNumber(value?.price);
    if (!isRecord(value) || value.type !== expectedType || price === null) {
      return null;
    }
    const sourceLabel = normalizeText(value.source_label || value.label, 240);
    const label = buildConditionLabel({ type: expectedType, price });
    return {
      type: expectedType,
      price,
      label,
      ...(sourceLabel && sourceLabel !== label ? { source_label: sourceLabel } : {})
    };
  }

  function normalizeOutsideCondition(value) {
    const lower = strictPositiveNumber(value?.lower);
    const upper = strictPositiveNumber(value?.upper);
    if (!isRecord(value) || value.type !== "price_outside" || lower === null || upper === null || lower >= upper) {
      return null;
    }
    const sourceLabel = normalizeText(value.source_label || value.label, 240);
    const label = buildConditionLabel({ type: "price_outside", lower, upper });
    return {
      type: "price_outside",
      lower,
      upper,
      label,
      ...(sourceLabel && sourceLabel !== label ? { source_label: sourceLabel } : {})
    };
  }

  function normalizeTransition(value, status, createdAtMs, updatedAtMs, expiresAtMs, activationAtMs, evaluationMode) {
    if (status === STATUS.WATCHING) {
      return value === null || value === undefined ? null : false;
    }
    if (status === STATUS.CANCELLED) {
      const occurredAtMs = parseTimestampMs(value?.occurred_at);
      if (
        !isRecord(value)
        || value.from_status !== STATUS.WATCHING
        || value.to_status !== STATUS.CANCELLED
        || occurredAtMs === null
        || occurredAtMs < createdAtMs
        || updatedAtMs < occurredAtMs
        || value.captured_at !== null
        || value.price !== null
        || value.snapshot_source !== "user_action"
        || value.bar_timestamp !== null
        || value.condition !== null
      ) {
        return null;
      }
      return {
        from_status: STATUS.WATCHING,
        to_status: STATUS.CANCELLED,
        occurred_at: toIso(occurredAtMs),
        captured_at: null,
        price: null,
        snapshot_source: "user_action",
        bar_timestamp: null,
        condition: null
      };
    }
    if (!isRecord(value) || value.from_status !== STATUS.WATCHING || value.to_status !== status) {
      return null;
    }
    const rawOccurredAtMs = parseTimestampMs(value.occurred_at);
    const occurredAtMs = status === STATUS.EXPIRED ? expiresAtMs : rawOccurredAtMs;
    const parsedCapturedAtMs = value.captured_at === null || value.captured_at === undefined
      ? null
      : parseTimestampMs(value.captured_at);
    const parsedPrice = value.price === null || value.price === undefined ? null : strictPositiveNumber(value.price);
    const discardPostExpirySnapshot = status === STATUS.EXPIRED
      && parsedCapturedAtMs !== null && parsedCapturedAtMs > expiresAtMs;
    const capturedAtMs = discardPostExpirySnapshot ? null : parsedCapturedAtMs;
    const price = discardPostExpirySnapshot ? null : parsedPrice;
    const snapshotSource = normalizeSnapshotSource(
      discardPostExpirySnapshot ? undefined : value.snapshot_source,
      status,
      evaluationMode,
      capturedAtMs,
      price
    );
    const parsedBarTimestampMs = value.bar_timestamp === null || value.bar_timestamp === undefined
      ? null
      : parseTimestampMs(value.bar_timestamp);
    const barTimestampMs = discardPostExpirySnapshot ? null : parsedBarTimestampMs;
    const hasSnapshot = capturedAtMs !== null && price !== null;
    if (
      occurredAtMs === null || rawOccurredAtMs === null || updatedAtMs < occurredAtMs
      || (capturedAtMs === null) !== (price === null)
      || (hasSnapshot && (capturedAtMs < createdAtMs || updatedAtMs < capturedAtMs))
      || !snapshotSource
      || (status === STATUS.EXPIRED && rawOccurredAtMs < expiresAtMs)
      || (status !== STATUS.EXPIRED && (
        !hasSnapshot || occurredAtMs !== capturedAtMs || capturedAtMs < activationAtMs
        || snapshotSource !== evaluationMode
      ))
      || (status === STATUS.EXPIRED && !hasSnapshot && snapshotSource !== "none")
      || (status === STATUS.EXPIRED && hasSnapshot && snapshotSource !== "last_known")
      || (evaluationMode === EVALUATION_MODE.BAR_CLOSE && status !== STATUS.EXPIRED && (
        barTimestampMs === null || barTimestampMs <= activationAtMs || barTimestampMs > capturedAtMs
      ))
      || (evaluationMode === EVALUATION_MODE.SPOT && status !== STATUS.EXPIRED && barTimestampMs !== null)
    ) {
      return null;
    }
    let condition = null;
    if (status !== STATUS.EXPIRED) {
      condition = value.condition?.type === "price_outside"
        ? normalizeOutsideCondition(value.condition)
        : normalizePriceCondition(value.condition, value.condition?.type);
      if (!condition || !["price_above", "price_below", "price_outside"].includes(condition.type)) {
        return null;
      }
    } else if (value.condition !== null && value.condition !== undefined) {
      return null;
    }
    return {
      from_status: STATUS.WATCHING,
      to_status: status,
      occurred_at: toIso(occurredAtMs),
      captured_at: capturedAtMs === null ? null : toIso(capturedAtMs),
      price,
      snapshot_source: snapshotSource,
      bar_timestamp: barTimestampMs === null ? null : toIso(barTimestampMs),
      condition
    };
  }

  function conditionMatches(condition, price) {
    if (!condition) {
      return false;
    }
    if (condition.type === "price_above") {
      return price > condition.price;
    }
    if (condition.type === "price_below") {
      return price < condition.price;
    }
    return condition.type === "price_outside" && (price < condition.lower || price > condition.upper);
  }

  function sameCondition(left, right) {
    if (left === null || right === null) {
      return left === right;
    }
    if (!left || !right || left.type !== right.type) {
      return false;
    }
    return left.type === "price_outside"
      ? left.lower === right.lower && left.upper === right.upper
      : left.price === right.price;
  }

  function sameTransition(left, right) {
    return Boolean(left && right)
      && left.from_status === right.from_status
      && left.to_status === right.to_status
      && left.occurred_at === right.occurred_at
      && left.captured_at === right.captured_at
      && left.price === right.price
      && left.snapshot_source === right.snapshot_source
      && left.bar_timestamp === right.bar_timestamp
      && sameCondition(left.condition, right.condition);
  }

  function migrateSetupPlan(value) {
    if (!isRecord(value)) {
      return null;
    }
    let candidate = value;
    const visited = new Set();
    while (candidate.schema_version !== SCHEMA_VERSION) {
      if (visited.has(candidate.schema_version)) {
        return null;
      }
      visited.add(candidate.schema_version);
      const migration = SCHEMA_MIGRATION_REGISTRY[candidate.schema_version];
      if (!migration || migration.to === candidate.schema_version) {
        return null;
      }
      candidate = migration.migrate(candidate);
      if (!isRecord(candidate) || candidate.schema_version !== migration.to) {
        return null;
      }
    }
    return candidate;
  }

  function migrateSetupPlanV1ToV2(value) {
    if (!isRecord(value) || value.schema_version !== "finpilot-setup-plan-v1") {
      return null;
    }
    return {
      ...value,
      schema_version: SCHEMA_VERSION,
      strategy_version: value.strategy_version || "setup-coach-v1",
      journal: value.journal || null,
      archived_at: null
    };
  }

  function deduplicateSetupPlans(values) {
    const seen = new Set();
    const watchedAnchors = new Set();
    return values.filter((plan) => {
      if (seen.has(plan.id)) {
        return false;
      }
      seen.add(plan.id);
      if (plan.status === STATUS.WATCHING) {
        const anchorKey = `${plan.symbol}|${plan.timeframe}|${plan.anchor.timestamp}`;
        if (watchedAnchors.has(anchorKey)) {
          return false;
        }
        watchedAnchors.add(anchorKey);
      }
      return true;
    });
  }

  function normalizeJournal(value, thesis, conditions) {
    const input = isRecord(value) ? value : {};
    const intendedAction = ["observe", "long", "short", "skip"].includes(input.intended_action)
      ? input.intended_action
      : thesis?.side === "buyers" ? "long" : thesis?.side === "sellers" ? "short" : "observe";
    const entryZone = normalizeEntryZone(input.entry_zone);
    if (input.entry_zone !== undefined && input.entry_zone !== null && !entryZone) {
      return null;
    }
    const stopPrice = optionalPositiveNumber(
      input.stop_price === undefined ? conditions?.invalidation?.price : input.stop_price
    );
    const targetPrice = optionalPositiveNumber(input.target_price);
    const positionSize = optionalPositiveNumber(input.position_size);
    const riskPercent = optionalBoundedNumber(input.risk_percent, 0, 100);
    if (
      (input.stop_price !== undefined && input.stop_price !== null && stopPrice === null)
      || (input.target_price !== undefined && input.target_price !== null && targetPrice === null)
      || (input.position_size !== undefined && input.position_size !== null && positionSize === null)
      || (input.risk_percent !== undefined && input.risk_percent !== null && riskPercent === null)
    ) {
      return null;
    }
    const tags = Array.isArray(input.tags)
      ? [...new Set(input.tags.map((tag) => normalizeOptionalText(tag, 40)).filter(Boolean))].slice(0, 10)
      : [];
    if (input.tags !== undefined && !Array.isArray(input.tags)) {
      return null;
    }
    const note = normalizeOptionalText(input.note, 2000);
    const skipReason = normalizeOptionalText(input.skip_reason, 500);
    return {
      intended_action: intendedAction,
      entry_zone: entryZone,
      stop_price: stopPrice,
      target_price: targetPrice,
      position_size: positionSize,
      risk_percent: riskPercent,
      tags,
      note,
      skip_reason: skipReason
    };
  }

  function normalizeEntryZone(value) {
    if (value === null || value === undefined) {
      return null;
    }
    if (!isRecord(value)) {
      return null;
    }
    const lower = strictPositiveNumber(value.lower);
    const upper = strictPositiveNumber(value.upper);
    return lower !== null && upper !== null && lower <= upper ? { lower, upper } : null;
  }

  function normalizeAnchor(value) {
    if (!isRecord(value)) {
      return null;
    }
    const timestampMs = parseTimestampMs(value.timestamp);
    const open = strictPositiveNumber(value.open);
    const high = strictPositiveNumber(value.high);
    const low = strictPositiveNumber(value.low);
    const close = strictPositiveNumber(value.close);
    if (
      timestampMs === null || open === null || high === null || low === null || close === null
      || high < Math.max(open, close) || low > Math.min(open, close) || high < low
    ) {
      return null;
    }
    return { timestamp: toIso(timestampMs), open, high, low, close };
  }

  function normalizeThesis(value) {
    if (!isRecord(value)) {
      return null;
    }
    const battleState = normalizeText(value.battle_state, 80);
    const side = SIDES.has(value.side) ? value.side : null;
    const label = normalizeText(value.label, 240);
    const observation = normalizeText(value.observation, 2000);
    const interpretation = normalizeText(value.interpretation, 3000);
    const confidence = CONFIDENCE.has(value.confidence) ? value.confidence : null;
    return battleState && side && label && observation && interpretation && confidence
      ? { battle_state: battleState, side, label, observation, interpretation, confidence }
      : null;
  }

  function normalizeSnapshot(value, fallbackCapturedAtMs) {
    if (!isRecord(value)) {
      return null;
    }
    const symbol = normalizeSymbol(value.symbol);
    const timeframe = normalizeTimeframe(value.timeframe);
    const price = strictPositiveNumber(value.price ?? value.matched_price);
    const capturedInput = value.capturedAt ?? value.captured_at_ms ?? value.captured_at;
    const capturedAtMs = capturedInput === undefined
      ? fallbackCapturedAtMs
      : parseTimestampMs(capturedInput);
    const isBarClosedInput = value.isBarClosed ?? value.is_bar_closed;
    const isBarClosed = isBarClosedInput === undefined
      ? null
      : typeof isBarClosedInput === "boolean" ? isBarClosedInput : false;
    const barTimestampInput = value.barTimestamp ?? value.bar_timestamp;
    const barTimestampMs = barTimestampInput === undefined || barTimestampInput === null
      ? null
      : parseTimestampMs(barTimestampInput);
    if (
      isBarClosedInput !== undefined && typeof isBarClosedInput !== "boolean"
      || barTimestampInput !== undefined && barTimestampInput !== null && barTimestampMs === null
    ) {
      return null;
    }
    return symbol && timeframe && price !== null && Number.isFinite(capturedAtMs)
      ? { symbol, timeframe, price, capturedAtMs, isBarClosed, barTimestampMs }
      : null;
  }

  function snapshotEligibilityReason(plan, snapshot, evaluatedAtMs) {
    const activationAtMs = Date.parse(plan.activation_at);
    if (snapshot.capturedAtMs < activationAtMs) {
      return "pre_activation_snapshot";
    }
    if (plan.evaluation_mode === EVALUATION_MODE.SPOT) {
      return null;
    }
    if (snapshot.isBarClosed !== true) {
      return "bar_not_closed";
    }
    if (snapshot.barTimestampMs === null) {
      return "invalid_bar_timestamp";
    }
    if (snapshot.barTimestampMs <= activationAtMs) {
      return "pre_activation_bar";
    }
    if (snapshot.barTimestampMs > snapshot.capturedAtMs || snapshot.barTimestampMs > evaluatedAtMs) {
      return "future_bar";
    }
    return null;
  }

  function buildTransitionRule(plan, transition) {
    if (transition.to_status === STATUS.EXPIRED) {
      return { type: "setup_expired", label: "Setup đã hết hạn trước khi có xác nhận" };
    }
    const condition = transition.condition;
    if (condition.type === "price_outside") {
      return {
        type: "setup_price_outside",
        label: condition.label || `Price moved outside ${formatNumber(condition.lower)}-${formatNumber(condition.upper)}`,
        lower: condition.lower,
        upper: condition.upper,
        value: transition.price
      };
    }
    return {
      type: `setup_${condition.type}`,
      label: condition.label || (condition.type === "price_above"
        ? `Price moved above ${formatNumber(condition.price)}`
        : `Price moved below ${formatNumber(condition.price)}`),
      threshold: condition.price,
      value: transition.price
    };
  }

  function buildConditionLabel(condition) {
    if (condition.type === "price_above") {
      return `Giá vượt ${formatNumber(condition.price)}`;
    }
    if (condition.type === "price_below") {
      return `Giá xuống dưới ${formatNumber(condition.price)}`;
    }
    return `Giá thoát khỏi biên ${formatNumber(condition.lower)}-${formatNumber(condition.upper)}`;
  }

  function buildSignalLabel(plan) {
    const prefix = plan.status === STATUS.CONFIRMED
      ? "Setup được xác nhận"
      : plan.status === STATUS.INVALIDATED
        ? "Setup bị bác bỏ"
        : "Setup hết hạn";
    return `${prefix}: ${plan.thesis.label}`;
  }

  function expiryDurationForTimeframe(timeframe) {
    if (/^\d+$/.test(timeframe)) {
      const minutes = Number(timeframe);
      if (minutes <= 15) return 6 * HOUR_MS;
      if (minutes <= 60) return DAY_MS;
      if (minutes <= 240) return 3 * DAY_MS;
      return 7 * DAY_MS;
    }
    if (timeframe === "1D") return 14 * DAY_MS;
    if (timeframe === "1W") return 90 * DAY_MS;
    return 365 * DAY_MS;
  }

  function normalizeTimeframe(value) {
    const raw = String(value || "").trim();
    if (/^\d{1,4}$/.test(raw) && Number(raw) > 0) {
      return String(Number(raw));
    }
    const minuteMatch = raw.match(/^(\d{1,4})\s*(?:min|mins|minute|minutes)$/i)
      || raw.match(/^(\d{1,4})m$/);
    if (minuteMatch && Number(minuteMatch[1]) > 0) {
      return String(Number(minuteMatch[1]));
    }
    const upper = raw.toUpperCase();
    if (upper === "D" || upper === "1D") return "1D";
    if (upper === "W" || upper === "1W") return "1W";
    if (upper === "M" || upper === "1M") return "1M";
    return null;
  }

  function normalizeEvaluationMode(value) {
    return Object.values(EVALUATION_MODE).includes(value) ? value : null;
  }

  function normalizeStrategyVersion(value) {
    const version = String(value || "").trim();
    return version && version.length <= 80 && /^[A-Za-z0-9._:-]+$/.test(version) ? version : null;
  }

  function normalizeInputDigest(value) {
    const digest = String(value || "").trim();
    return /^fnv1a32:[a-z0-9]+$/.test(digest) ? digest : null;
  }

  function normalizeSnapshotSource(value, status, evaluationMode, capturedAtMs, price) {
    if (value === undefined) {
      if (status === STATUS.EXPIRED) {
        return capturedAtMs !== null && price !== null ? "last_known" : "none";
      }
      return evaluationMode;
    }
    return [EVALUATION_MODE.SPOT, EVALUATION_MODE.BAR_CLOSE, "last_known", "none"].includes(value)
      ? value
      : null;
  }

  function normalizeSymbol(value) {
    const symbol = String(value || "").replace(/^[A-Z]+:/i, "").trim().toUpperCase();
    return /^[A-Z0-9._-]{2,16}$/.test(symbol) ? symbol : null;
  }

  function normalizeId(value) {
    const id = String(value || "").trim();
    return id && id.length <= 128 && /^[A-Za-z0-9._:-]+$/.test(id) ? id : null;
  }

  function createPlanId(symbol, timeframe, anchorTimestamp, createdAtMs) {
    const seed = `${symbol}|${timeframe}|${anchorTimestamp}|${createdAtMs}`;
    let hash = 2166136261;
    for (let index = 0; index < seed.length; index += 1) {
      hash ^= seed.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return `setup-${symbol}-${createdAtMs}-${(hash >>> 0).toString(36)}`;
  }

  function buildInputDigest(input) {
    const confirmation = input.conditions.confirmation.type === "price_outside"
      ? [
        "price_outside",
        input.conditions.confirmation.lower,
        input.conditions.confirmation.upper,
        input.conditions.confirmation.source_label || null
      ]
      : [
        input.conditions.confirmation.type,
        input.conditions.confirmation.price,
        input.conditions.confirmation.source_label || null
      ];
    const invalidation = input.conditions.invalidation === null
      ? null
      : [
        input.conditions.invalidation.type,
        input.conditions.invalidation.price,
        input.conditions.invalidation.source_label || null
      ];
    const canonical = JSON.stringify([
      input.symbol,
      input.timeframe,
      input.source,
      toIso(input.activationAtMs),
      input.evaluationMode,
      input.strategyVersion,
      input.anchor.timestamp,
      input.anchor.open,
      input.anchor.high,
      input.anchor.low,
      input.anchor.close,
      input.thesis.battle_state,
      input.thesis.side,
      input.thesis.label,
      input.thesis.observation,
      input.thesis.interpretation,
      input.thesis.confidence,
      confirmation,
      invalidation
    ]);
    return `fnv1a32:${hashText(canonical)}`;
  }

  function limitPreservingActive(values, isActive, limit) {
    const active = values.filter(isActive);
    if (active.length >= limit) {
      return active;
    }
    const retainedTerminalIds = new Set(
      values.filter((value) => !isActive(value)).slice(0, limit - active.length).map((value) => value.id)
    );
    return values.filter((value) => isActive(value) || retainedTerminalIds.has(value.id));
  }

  function hashText(value) {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function evaluationResult(plan, transition, changed, reason) {
    return { plan, transition, changed, reason };
  }

  function normalizeText(value, maxLength) {
    const text = String(value || "").trim();
    return text && text.length <= maxLength ? text : null;
  }

  function normalizeOptionalText(value, maxLength) {
    const text = String(value ?? "").trim();
    return text.length <= maxLength ? text : null;
  }

  function strictPositiveNumber(value) {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  }

  function optionalPositiveNumber(value) {
    return value === null || value === undefined || value === "" ? null : strictPositiveNumber(value);
  }

  function optionalBoundedNumber(value, min, max) {
    if (value === null || value === undefined || value === "") {
      return null;
    }
    return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max
      ? value
      : null;
  }

  function parseTimestampMs(value) {
    if (value instanceof Date) {
      const time = value.getTime();
      return Number.isFinite(time) ? time : null;
    }
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }
    if (typeof value !== "string" || !value.trim()) {
      return null;
    }
    const time = Date.parse(value);
    return Number.isFinite(time) ? time : null;
  }

  function resolveNow(value) {
    return value === undefined ? Date.now() : parseTimestampMs(value);
  }

  function toIso(value) {
    return new Date(value).toISOString();
  }

  function formatNumber(value) {
    return Number(value).toLocaleString("vi-VN", { maximumFractionDigits: 2 });
  }

  function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  const api = {
    SCHEMA_VERSION,
    STATUS,
    EVALUATION_MODE,
    STRATEGY_VERSION,
    MAX_STORED_PLANS,
    MAX_ACTIVE_PLANS,
    SCHEMA_MIGRATION_REGISTRY,
    createSetupPlan,
    normalizeSetupPlan,
    normalizeSetupPlans,
    migrateSetupPlan,
    assessSetupPlanQuota,
    evaluateSetupPlan,
    expireSetupPlan,
    cancelSetupPlan,
    archiveSetupPlan,
    updateSetupJournal,
    buildSetupAlert
  };

  globalScope.FinPilotSetupPlanEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
