(function (globalScope) {
  "use strict";

  const SCHEMA_VERSION = "finpilot-setup-review-v1";
  const REVIEW_STATUS = Object.freeze({
    TRACKING: "tracking",
    FOLLOW_THROUGH: "follow_through",
    FAILED: "failed",
    TIMED_OUT: "timed_out"
  });
  const METRIC_PROVENANCE_SCHEMA_VERSION = "finpilot-metric-provenance-v1";
  const DIRECTIONS = new Set(["buyers", "sellers"]);
  const TERMINAL_STATUSES = new Set([
    REVIEW_STATUS.FOLLOW_THROUGH,
    REVIEW_STATUS.FAILED,
    REVIEW_STATUS.TIMED_OUT
  ]);
  const MAX_STORED_REVIEWS = 200;
  const setupPlanEngine = resolveSetupPlanEngine();

  function createSetupReview(planInput, snapshotInput, now) {
    const plan = normalizeConfirmedPlan(planInput);
    if (!plan) {
      return null;
    }
    const createdAtMs = resolveNow(now);
    const confirmedAtMs = Date.parse(plan.transition.occurred_at);
    if (createdAtMs === null || createdAtMs < confirmedAtMs) {
      return null;
    }
    const snapshot = normalizeSnapshot(snapshotInput, createdAtMs);
    if (
      !snapshot
      || snapshot.symbol !== plan.symbol
      || snapshot.timeframe !== plan.timeframe
      || snapshot.capturedAtMs < confirmedAtMs
      || snapshot.capturedAtMs > createdAtMs
    ) {
      return null;
    }

    const direction = resolveDirection(plan);
    const referencePrice = strictPositiveNumber(plan.transition.price);
    const targetDistance = deriveTargetDistance(plan, direction, referencePrice);
    const observationTarget = buildObservationTarget(direction, referencePrice, targetDistance);
    const failureCondition = buildFailureCondition(plan, direction, referencePrice);
    const planDurationMs = Date.parse(plan.expires_at) - Date.parse(plan.created_at);
    if (
      !direction || referencePrice === null || !observationTarget || !failureCondition
      || !Number.isFinite(planDurationMs) || planDurationMs <= 0
    ) {
      return null;
    }

    const metrics = updateExcursions({
      direction,
      referencePrice,
      bestPrice: referencePrice,
      worstPrice: referencePrice
    }, snapshot.price);
    return normalizeSetupReview({
      schema_version: SCHEMA_VERSION,
      plan_id: plan.id,
      symbol: plan.symbol,
      timeframe: plan.timeframe,
      direction,
      status: REVIEW_STATUS.TRACKING,
      reference_price: referencePrice,
      observation_target: observationTarget,
      failure_condition: failureCondition,
      created_at: toIso(createdAtMs),
      updated_at: toIso(createdAtMs),
      expires_at: toIso(createdAtMs + planDurationMs),
      best_price: metrics.bestPrice,
      worst_price: metrics.worstPrice,
      mfe_percent: metrics.mfePercent,
      mae_percent: metrics.maePercent,
      metric_provenance: createMetricProvenance(snapshot),
      transition: null
    });
  }

  function normalizeSetupReview(value) {
    if (!isRecord(value) || value.schema_version !== SCHEMA_VERSION) {
      return null;
    }
    const planId = normalizeId(value.plan_id);
    const symbol = normalizeSymbol(value.symbol);
    const timeframe = normalizeTimeframe(value.timeframe);
    const direction = DIRECTIONS.has(value.direction) ? value.direction : null;
    const status = Object.values(REVIEW_STATUS).includes(value.status) ? value.status : null;
    const referencePrice = strictPositiveNumber(value.reference_price);
    const bestPrice = strictPositiveNumber(value.best_price);
    const worstPrice = strictPositiveNumber(value.worst_price);
    const mfePercent = strictNonNegativeNumber(value.mfe_percent);
    const maePercent = strictNonNegativeNumber(value.mae_percent);
    const createdAtMs = parseTimestampMs(value.created_at);
    const updatedAtMs = parseTimestampMs(value.updated_at);
    const expiresAtMs = parseTimestampMs(value.expires_at);
    if (
      !planId || !symbol || !timeframe || !direction || !status
      || referencePrice === null || bestPrice === null || worstPrice === null
      || mfePercent === null || maePercent === null
      || createdAtMs === null || updatedAtMs === null || expiresAtMs === null
      || updatedAtMs < createdAtMs || expiresAtMs <= createdAtMs
      || (status === REVIEW_STATUS.TRACKING && updatedAtMs >= expiresAtMs)
    ) {
      return null;
    }

    const observationTarget = normalizeDirectionalCondition(value.observation_target);
    const failureCondition = normalizeDirectionalCondition(value.failure_condition);
    if (
      !conditionsMatchDirection(direction, referencePrice, observationTarget, failureCondition)
      || !excursionsAreCoherent(direction, referencePrice, bestPrice, worstPrice, mfePercent, maePercent)
    ) {
      return null;
    }

    const transition = normalizeTransition({
      value: value.transition,
      planId,
      status,
      createdAtMs,
      updatedAtMs,
      expiresAtMs,
      observationTarget,
      failureCondition
    });
    if ((status === REVIEW_STATUS.TRACKING && transition !== null) || (status !== REVIEW_STATUS.TRACKING && !transition)) {
      return null;
    }
    const metricProvenance = value.metric_provenance === undefined
      ? null
      : normalizeMetricProvenance(value.metric_provenance, {
          direction,
          referencePrice,
          bestPrice,
          worstPrice,
          createdAtMs,
          updatedAtMs
        });
    if (value.metric_provenance !== undefined && !metricProvenance) {
      return null;
    }

    return {
      schema_version: SCHEMA_VERSION,
      plan_id: planId,
      symbol,
      timeframe,
      direction,
      status,
      reference_price: referencePrice,
      observation_target: observationTarget,
      failure_condition: failureCondition,
      created_at: toIso(createdAtMs),
      updated_at: toIso(updatedAtMs),
      expires_at: toIso(expiresAtMs),
      best_price: bestPrice,
      worst_price: worstPrice,
      mfe_percent: calculateMfe(direction, referencePrice, bestPrice),
      mae_percent: calculateMae(direction, referencePrice, worstPrice),
      metric_provenance: metricProvenance,
      transition
    };
  }

  function normalizeSetupReviews(values) {
    const reviews = (Array.isArray(values) ? values : [])
      .map(normalizeSetupReview)
      .filter(Boolean)
      .sort((left, right) => (
        Date.parse(right.updated_at) - Date.parse(left.updated_at)
        || Date.parse(right.created_at) - Date.parse(left.created_at)
        || right.plan_id.localeCompare(left.plan_id)
      ));
    const seenPlans = new Set();
    const unique = reviews.filter((review) => {
      if (seenPlans.has(review.plan_id)) {
        return false;
      }
      seenPlans.add(review.plan_id);
      return true;
    });
    return limitPreservingTracking(unique, MAX_STORED_REVIEWS);
  }

  function evaluateSetupReview(reviewInput, snapshotInput, now) {
    const review = normalizeSetupReview(reviewInput);
    if (!review) {
      return evaluationResult(null, null, false, "invalid_review");
    }
    if (review.status !== REVIEW_STATUS.TRACKING) {
      return evaluationResult(review, null, false, "not_tracking");
    }
    const evaluatedAtMs = resolveNow(now);
    const updatedAtMs = Date.parse(review.updated_at);
    if (evaluatedAtMs === null || evaluatedAtMs < updatedAtMs) {
      return evaluationResult(review, null, false, "invalid_now");
    }
    const snapshot = normalizeSnapshot(snapshotInput, evaluatedAtMs);
    if (!snapshot) {
      return evaluatedAtMs >= Date.parse(review.expires_at)
        ? expireSetupReview(review, evaluatedAtMs)
        : evaluationResult(review, null, false, "invalid_snapshot");
    }
    if (snapshot.symbol !== review.symbol) {
      return evaluationResult(review, null, false, "symbol_mismatch");
    }
    if (snapshot.timeframe !== review.timeframe) {
      return evaluationResult(review, null, false, "timeframe_mismatch");
    }
    if (snapshot.capturedAtMs < updatedAtMs) {
      return evaluationResult(review, null, false, "stale_snapshot");
    }
    if (snapshot.capturedAtMs > evaluatedAtMs) {
      return evaluationResult(review, null, false, "future_snapshot");
    }

    const expiresAtMs = Date.parse(review.expires_at);
    if (snapshot.capturedAtMs >= expiresAtMs) {
      return snapshot.capturedAtMs === expiresAtMs
        ? finishReview(review, REVIEW_STATUS.TIMED_OUT, snapshot, expiresAtMs, null)
        : expireSetupReview(review, evaluatedAtMs);
    }

    const metrics = updateExcursions({
      direction: review.direction,
      referencePrice: review.reference_price,
      bestPrice: review.best_price,
      worstPrice: review.worst_price
    }, snapshot.price);
    const reviewWithMetrics = applyMetrics(review, metrics, snapshot);
    if (failureConditionMatches(review.failure_condition, snapshot.price)) {
      return finishReview(
        reviewWithMetrics,
        REVIEW_STATUS.FAILED,
        snapshot,
        snapshot.capturedAtMs,
        review.failure_condition
      );
    }
    if (observationTargetReached(review.observation_target, snapshot.price)) {
      return finishReview(
        reviewWithMetrics,
        REVIEW_STATUS.FOLLOW_THROUGH,
        snapshot,
        snapshot.capturedAtMs,
        review.observation_target
      );
    }
    if (evaluatedAtMs >= expiresAtMs) {
      return finishReview(reviewWithMetrics, REVIEW_STATUS.TIMED_OUT, snapshot, expiresAtMs, null);
    }
    if (sameExcursions(review, reviewWithMetrics)) {
      return evaluationResult(review, null, false, "tracking");
    }
    return evaluationResult(reviewWithMetrics, null, true, "tracking_updated");
  }

  function expireSetupReview(reviewInput, now, lastKnownSnapshotInput) {
    const review = normalizeSetupReview(reviewInput);
    if (!review) {
      return evaluationResult(null, null, false, "invalid_review");
    }
    if (review.status !== REVIEW_STATUS.TRACKING) {
      return evaluationResult(review, null, false, "not_tracking");
    }
    const evaluatedAtMs = resolveNow(now);
    const expiresAtMs = Date.parse(review.expires_at);
    if (evaluatedAtMs === null || evaluatedAtMs < expiresAtMs) {
      return evaluationResult(review, null, false, "not_expired");
    }
    const candidate = normalizeSnapshot(lastKnownSnapshotInput, evaluatedAtMs);
    const lastKnownSnapshot = candidate
      && candidate.symbol === review.symbol
      && candidate.timeframe === review.timeframe
      && candidate.capturedAtMs >= Date.parse(review.updated_at)
      && candidate.capturedAtMs <= expiresAtMs
      ? candidate
      : null;
    const reviewWithMetrics = lastKnownSnapshot
      ? applyMetrics(review, updateExcursions({
        direction: review.direction,
        referencePrice: review.reference_price,
        bestPrice: review.best_price,
        worstPrice: review.worst_price
      }, lastKnownSnapshot.price), lastKnownSnapshot)
      : review;
    return finishReview(
      reviewWithMetrics,
      REVIEW_STATUS.TIMED_OUT,
      lastKnownSnapshot,
      expiresAtMs,
      null,
      evaluatedAtMs
    );
  }

  function buildSetupScorecard(plansInput, reviewsInput) {
    const plans = normalizePlans(plansInput);
    const reviews = normalizeSetupReviews(reviewsInput);
    const timeframes = new Set([
      ...plans.map((plan) => plan.timeframe),
      ...reviews.map((review) => review.timeframe)
    ]);
    const byTimeframe = {};
    [...timeframes].sort(compareTimeframes).forEach((timeframe) => {
      byTimeframe[timeframe] = buildScorecardSlice(
        plans.filter((plan) => plan.timeframe === timeframe),
        reviews.filter((review) => review.timeframe === timeframe)
      );
    });
    return {
      ...buildScorecardSlice(plans, reviews),
      by_timeframe: byTimeframe
    };
  }

  function finishReview(review, nextStatus, snapshot, occurredAtMs, condition, evaluatedAtMs) {
    const snapshotCapturedAtMs = snapshot?.capturedAtMs ?? null;
    const updatedAtMs = Math.max(
      Date.parse(review.updated_at),
      snapshotCapturedAtMs ?? 0,
      occurredAtMs,
      evaluatedAtMs ?? 0
    );
    const transition = {
      event_id: buildEventId(review.plan_id, nextStatus, occurredAtMs),
      from_status: REVIEW_STATUS.TRACKING,
      to_status: nextStatus,
      occurred_at: toIso(occurredAtMs),
      captured_at: snapshotCapturedAtMs === null ? null : toIso(snapshotCapturedAtMs),
      price: snapshot?.price ?? null,
      snapshot_source: snapshot ? (nextStatus === REVIEW_STATUS.TIMED_OUT ? "last_known" : "spot") : "none",
      condition: condition ? { ...condition } : null
    };
    const nextReview = normalizeSetupReview({
      ...review,
      status: nextStatus,
      updated_at: toIso(updatedAtMs),
      transition
    });
    return nextReview
      ? evaluationResult(nextReview, nextReview.transition, true, nextStatus)
      : evaluationResult(review, null, false, "invalid_transition");
  }

  function applyMetrics(review, metrics, snapshot) {
    const metricProvenance = advanceMetricProvenance(review, metrics, snapshot);
    if (
      review.best_price === metrics.bestPrice
      && review.worst_price === metrics.worstPrice
      && nearlyEqual(review.mfe_percent, metrics.mfePercent)
      && nearlyEqual(review.mae_percent, metrics.maePercent)
      && sameMetricProvenance(review.metric_provenance, metricProvenance)
    ) {
      return review;
    }
    return normalizeSetupReview({
      ...review,
      updated_at: toIso(Math.max(Date.parse(review.updated_at), snapshot.capturedAtMs)),
      best_price: metrics.bestPrice,
      worst_price: metrics.worstPrice,
      mfe_percent: metrics.mfePercent,
      mae_percent: metrics.maePercent,
      metric_provenance: metricProvenance
    }) || review;
  }

  function buildScorecardSlice(plans, reviews) {
    const totalMfe = reviews.reduce((sum, review) => sum + review.mfe_percent, 0);
    const totalMae = reviews.reduce((sum, review) => sum + review.mae_percent, 0);
    const outcomes = buildSetupOutcomeMetrics(reviews);
    return {
      total: plans.length,
      watching_plans: plans.filter((plan) => plan.status === "watching").length,
      resolved_plans: plans.filter((plan) => ["confirmed", "invalidated", "expired"].includes(plan.status)).length,
      review_count: reviews.length,
      tracking_reviews: reviews.filter((review) => review.status === REVIEW_STATUS.TRACKING).length,
      follow_through: outcomes.follow_through,
      failed: outcomes.failed,
      timed_out: outcomes.timed_out,
      resolved_reviews: outcomes.resolved_reviews,
      follow_through_rate: outcomes.follow_through_rate,
      average_mfe: reviews.length ? roundMetric(totalMfe / reviews.length) : 0,
      average_mae: reviews.length ? roundMetric(totalMae / reviews.length) : 0
    };
  }

  function buildSetupOutcomeMetrics(values) {
    const statuses = (Array.isArray(values) ? values : [])
      .map((value) => typeof value === "string" ? value : value?.status)
      .filter((status) => Object.values(REVIEW_STATUS).includes(status));
    const followThrough = statuses.filter((status) => status === REVIEW_STATUS.FOLLOW_THROUGH).length;
    const failed = statuses.filter((status) => status === REVIEW_STATUS.FAILED).length;
    const timedOut = statuses.filter((status) => status === REVIEW_STATUS.TIMED_OUT).length;
    const resolvedReviews = followThrough + failed + timedOut;
    return {
      follow_through: followThrough,
      failed,
      timed_out: timedOut,
      resolved_reviews: resolvedReviews,
      follow_through_rate: resolvedReviews ? roundMetric(followThrough / resolvedReviews) : null
    };
  }

  function normalizeTransition(input) {
    const {
      value,
      planId,
      status,
      createdAtMs,
      updatedAtMs,
      expiresAtMs,
      observationTarget,
      failureCondition
    } = input;
    if (status === REVIEW_STATUS.TRACKING) {
      return value === null || value === undefined ? null : false;
    }
    if (
      !TERMINAL_STATUSES.has(status)
      || !isRecord(value)
      || value.from_status !== REVIEW_STATUS.TRACKING
      || value.to_status !== status
    ) {
      return null;
    }
    const rawOccurredAtMs = parseTimestampMs(value.occurred_at);
    const occurredAtMs = status === REVIEW_STATUS.TIMED_OUT ? expiresAtMs : rawOccurredAtMs;
    const parsedCapturedAtMs = value.captured_at === null || value.captured_at === undefined
      ? null
      : parseTimestampMs(value.captured_at);
    const parsedPrice = value.price === null || value.price === undefined ? null : strictPositiveNumber(value.price);
    const discardPostExpirySnapshot = status === REVIEW_STATUS.TIMED_OUT
      && parsedCapturedAtMs !== null && parsedCapturedAtMs > expiresAtMs;
    const capturedAtMs = discardPostExpirySnapshot ? null : parsedCapturedAtMs;
    const price = discardPostExpirySnapshot ? null : parsedPrice;
    const snapshotSourceInput = discardPostExpirySnapshot ? undefined : value.snapshot_source;
    const snapshotSource = snapshotSourceInput === undefined
      ? status === REVIEW_STATUS.TIMED_OUT ? (capturedAtMs === null ? "none" : "last_known") : "spot"
      : ["spot", "last_known", "none"].includes(snapshotSourceInput) ? snapshotSourceInput : null;
    const hasSnapshot = capturedAtMs !== null && price !== null;
    const expectedEventId = buildEventId(planId, status, occurredAtMs);
    const legacyEventId = rawOccurredAtMs === null ? null : buildEventId(planId, status, rawOccurredAtMs);
    if (
      occurredAtMs === null || rawOccurredAtMs === null || occurredAtMs < createdAtMs
      || updatedAtMs < occurredAtMs || !snapshotSource
      || (capturedAtMs === null) !== (price === null)
      || (hasSnapshot && (capturedAtMs < createdAtMs || updatedAtMs < capturedAtMs))
      || (status === REVIEW_STATUS.TIMED_OUT && rawOccurredAtMs < expiresAtMs)
      || (status === REVIEW_STATUS.TIMED_OUT && hasSnapshot && capturedAtMs > occurredAtMs)
      || (status === REVIEW_STATUS.TIMED_OUT && !hasSnapshot && snapshotSource !== "none")
      || (status === REVIEW_STATUS.TIMED_OUT && hasSnapshot && snapshotSource !== "last_known")
      || (status !== REVIEW_STATUS.TIMED_OUT && (
        !hasSnapshot || occurredAtMs !== capturedAtMs || capturedAtMs >= expiresAtMs || snapshotSource !== "spot"
      ))
      || ![expectedEventId, legacyEventId].includes(value.event_id)
    ) {
      return null;
    }
    const expectedCondition = status === REVIEW_STATUS.FOLLOW_THROUGH
      ? observationTarget
      : status === REVIEW_STATUS.FAILED ? failureCondition : null;
    const condition = value.condition === null || value.condition === undefined
      ? null
      : normalizeDirectionalCondition(value.condition);
    const priceMatchesStatus = status === REVIEW_STATUS.FOLLOW_THROUGH
      ? observationTargetReached(observationTarget, price)
      : status === REVIEW_STATUS.FAILED ? failureConditionMatches(failureCondition, price) : true;
    if (!sameCondition(condition, expectedCondition) || !priceMatchesStatus) {
      return null;
    }
    return {
      event_id: expectedEventId,
      from_status: REVIEW_STATUS.TRACKING,
      to_status: status,
      occurred_at: toIso(occurredAtMs),
      captured_at: capturedAtMs === null ? null : toIso(capturedAtMs),
      price,
      snapshot_source: snapshotSource,
      condition
    };
  }

  function normalizeConfirmedPlan(value) {
    if (!setupPlanEngine || typeof setupPlanEngine.normalizeSetupPlan !== "function") {
      return null;
    }
    const plan = setupPlanEngine.normalizeSetupPlan(value);
    return plan?.status === "confirmed" && plan.transition ? plan : null;
  }

  function normalizePlans(values) {
    if (!setupPlanEngine || typeof setupPlanEngine.normalizeSetupPlans !== "function") {
      return [];
    }
    return setupPlanEngine.normalizeSetupPlans(values)
      .filter((plan) => plan.status !== "cancelled" && !plan.archived_at);
  }

  function resolveDirection(plan) {
    if (plan.thesis.side === "buyers" || plan.thesis.side === "sellers") {
      return plan.thesis.side;
    }
    const condition = plan.conditions.confirmation;
    const price = plan.transition.price;
    if (condition.type === "price_outside") {
      if (price > condition.upper) return "buyers";
      if (price < condition.lower) return "sellers";
    }
    if (condition.type === "price_above" && price > condition.price) {
      return "buyers";
    }
    if (condition.type === "price_below" && price < condition.price) {
      return "sellers";
    }
    return null;
  }

  function deriveTargetDistance(plan, direction, referencePrice) {
    const invalidation = plan.conditions.invalidation;
    if (
      direction === "buyers"
      && invalidation?.type === "price_below"
      && invalidation.price < referencePrice
    ) {
      return referencePrice - invalidation.price;
    }
    if (
      direction === "sellers"
      && invalidation?.type === "price_above"
      && invalidation.price > referencePrice
      && invalidation.price - referencePrice < referencePrice
    ) {
      return invalidation.price - referencePrice;
    }
    const halfAnchorRange = (plan.anchor.high - plan.anchor.low) / 2;
    return Number.isFinite(halfAnchorRange) && halfAnchorRange > 0 ? halfAnchorRange : null;
  }

  function buildObservationTarget(direction, referencePrice, distance) {
    if (!direction || referencePrice === null || !Number.isFinite(distance) || distance <= 0) {
      return null;
    }
    const price = direction === "buyers" ? referencePrice + distance : referencePrice - distance;
    return strictPositiveNumber(price) === null
      ? null
      : { type: direction === "buyers" ? "price_above" : "price_below", price };
  }

  function buildFailureCondition(plan, direction, referencePrice) {
    const invalidation = plan.conditions.invalidation;
    if (
      direction === "buyers"
      && invalidation?.type === "price_below"
      && invalidation.price < referencePrice
    ) {
      return { type: "price_below", price: invalidation.price };
    }
    if (
      direction === "sellers"
      && invalidation?.type === "price_above"
      && invalidation.price > referencePrice
    ) {
      return { type: "price_above", price: invalidation.price };
    }
    const confirmation = plan.conditions.confirmation;
    if (confirmation.type === "price_outside") {
      const boundary = direction === "buyers" ? confirmation.upper : confirmation.lower;
      if ((direction === "buyers" && boundary < referencePrice) || (direction === "sellers" && boundary > referencePrice)) {
        return { type: direction === "buyers" ? "price_below" : "price_above", price: boundary };
      }
    }
    const halfAnchorRange = (plan.anchor.high - plan.anchor.low) / 2;
    const fallbackPrice = direction === "buyers"
      ? referencePrice - halfAnchorRange
      : referencePrice + halfAnchorRange;
    return strictPositiveNumber(fallbackPrice) === null
      ? null
      : { type: direction === "buyers" ? "price_below" : "price_above", price: fallbackPrice };
  }

  function updateExcursions(input, price) {
    const bestPrice = input.direction === "buyers"
      ? Math.max(input.bestPrice, price)
      : Math.min(input.bestPrice, price);
    const worstPrice = input.direction === "buyers"
      ? Math.min(input.worstPrice, price)
      : Math.max(input.worstPrice, price);
    return {
      bestPrice,
      worstPrice,
      mfePercent: calculateMfe(input.direction, input.referencePrice, bestPrice),
      maePercent: calculateMae(input.direction, input.referencePrice, worstPrice)
    };
  }

  function calculateMfe(direction, referencePrice, bestPrice) {
    const move = direction === "buyers"
      ? (bestPrice - referencePrice) / referencePrice
      : (referencePrice - bestPrice) / referencePrice;
    return roundMetric(Math.max(0, move * 100));
  }

  function calculateMae(direction, referencePrice, worstPrice) {
    const move = direction === "buyers"
      ? (referencePrice - worstPrice) / referencePrice
      : (worstPrice - referencePrice) / referencePrice;
    return roundMetric(Math.max(0, move * 100));
  }

  function excursionsAreCoherent(direction, referencePrice, bestPrice, worstPrice, mfePercent, maePercent) {
    const pricesAreCoherent = direction === "buyers"
      ? bestPrice >= referencePrice && worstPrice <= referencePrice
      : bestPrice <= referencePrice && worstPrice >= referencePrice;
    return pricesAreCoherent
      && nearlyEqual(mfePercent, calculateMfe(direction, referencePrice, bestPrice))
      && nearlyEqual(maePercent, calculateMae(direction, referencePrice, worstPrice));
  }

  function sameExcursions(left, right) {
    return left.best_price === right.best_price
      && left.worst_price === right.worst_price
      && nearlyEqual(left.mfe_percent, right.mfe_percent)
      && nearlyEqual(left.mae_percent, right.mae_percent)
      && sameMetricProvenance(left.metric_provenance, right.metric_provenance);
  }

  function createMetricProvenance(snapshot) {
    const checkpoint = toMetricCheckpoint(snapshot);
    if (!checkpoint) {
      return null;
    }
    return {
      schema_version: METRIC_PROVENANCE_SCHEMA_VERSION,
      checkpoint_count: 1,
      first_snapshot: checkpoint,
      best_snapshot: checkpoint,
      worst_snapshot: checkpoint,
      last_snapshot: checkpoint
    };
  }

  function advanceMetricProvenance(review, metrics, snapshot) {
    const current = review.metric_provenance;
    if (!current) {
      return null;
    }
    const checkpoint = toMetricCheckpoint(snapshot);
    if (!checkpoint || Date.parse(checkpoint.captured_at) <= Date.parse(current.last_snapshot.captured_at)) {
      return current;
    }
    const bestChanged = review.best_price !== metrics.bestPrice;
    const worstChanged = review.worst_price !== metrics.worstPrice;
    if (!bestChanged && !worstChanged) {
      return current;
    }
    return {
      ...current,
      checkpoint_count: current.checkpoint_count + 1,
      best_snapshot: bestChanged ? checkpoint : current.best_snapshot,
      worst_snapshot: worstChanged ? checkpoint : current.worst_snapshot,
      last_snapshot: checkpoint
    };
  }

  function normalizeMetricProvenance(value, context) {
    if (!isRecord(value) || value.schema_version !== METRIC_PROVENANCE_SCHEMA_VERSION) {
      return null;
    }
    const checkpointCount = Number.isSafeInteger(value.checkpoint_count) && value.checkpoint_count > 0
      ? value.checkpoint_count
      : null;
    const firstSnapshot = normalizeMetricCheckpoint(value.first_snapshot, context.updatedAtMs);
    const bestSnapshot = normalizeMetricCheckpoint(value.best_snapshot, context.updatedAtMs);
    const worstSnapshot = normalizeMetricCheckpoint(value.worst_snapshot, context.updatedAtMs);
    const lastSnapshot = normalizeMetricCheckpoint(value.last_snapshot, context.updatedAtMs);
    if (!checkpointCount || !firstSnapshot || !bestSnapshot || !worstSnapshot || !lastSnapshot) {
      return null;
    }
    const firstAt = Date.parse(firstSnapshot.captured_at);
    const bestAt = Date.parse(bestSnapshot.captured_at);
    const worstAt = Date.parse(worstSnapshot.captured_at);
    const lastAt = Date.parse(lastSnapshot.captured_at);
    if (
      firstSnapshot.price !== context.referencePrice
      || bestSnapshot.price !== context.bestPrice
      || worstSnapshot.price !== context.worstPrice
      || firstAt > context.createdAtMs
      || firstAt > bestAt || firstAt > worstAt
      || lastAt < bestAt || lastAt < worstAt
      || (context.direction === "buyers" && bestSnapshot.price < worstSnapshot.price)
      || (context.direction === "sellers" && bestSnapshot.price > worstSnapshot.price)
    ) {
      return null;
    }
    return {
      schema_version: METRIC_PROVENANCE_SCHEMA_VERSION,
      checkpoint_count: checkpointCount,
      first_snapshot: firstSnapshot,
      best_snapshot: bestSnapshot,
      worst_snapshot: worstSnapshot,
      last_snapshot: lastSnapshot
    };
  }

  function normalizeMetricCheckpoint(value, updatedAtMs) {
    if (!isRecord(value)) {
      return null;
    }
    const price = strictPositiveNumber(value.price);
    const capturedAtMs = parseTimestampMs(value.captured_at);
    if (price === null || capturedAtMs === null || capturedAtMs > updatedAtMs) {
      return null;
    }
    return { captured_at: toIso(capturedAtMs), price };
  }

  function toMetricCheckpoint(snapshot) {
    if (!snapshot || !Number.isFinite(snapshot.capturedAtMs) || strictPositiveNumber(snapshot.price) === null) {
      return null;
    }
    return { captured_at: toIso(snapshot.capturedAtMs), price: snapshot.price };
  }

  function sameMetricProvenance(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
  }

  function normalizeDirectionalCondition(value) {
    if (!isRecord(value) || (value.type !== "price_above" && value.type !== "price_below")) {
      return null;
    }
    const price = strictPositiveNumber(value.price);
    return price === null ? null : { type: value.type, price };
  }

  function conditionsMatchDirection(direction, referencePrice, target, failure) {
    if (!target || !failure) {
      return false;
    }
    if (direction === "buyers") {
      return target.type === "price_above" && target.price > referencePrice
        && failure.type === "price_below" && failure.price < referencePrice;
    }
    return target.type === "price_below" && target.price < referencePrice
      && failure.type === "price_above" && failure.price > referencePrice;
  }

  function observationTargetReached(condition, price) {
    if (condition.type === "price_above") {
      return price >= condition.price;
    }
    return price <= condition.price;
  }

  function failureConditionMatches(condition, price) {
    if (condition.type === "price_above") {
      return price > condition.price;
    }
    return price < condition.price;
  }

  function sameCondition(left, right) {
    if (left === null || right === null) {
      return left === right;
    }
    return Boolean(left && right) && left.type === right.type && left.price === right.price;
  }

  function normalizeSnapshot(value, fallbackCapturedAtMs) {
    if (!isRecord(value)) {
      return null;
    }
    const symbol = normalizeSymbol(value.symbol);
    const timeframe = normalizeTimeframe(value.timeframe);
    const price = strictPositiveNumber(value.price ?? value.matched_price);
    const capturedInput = value.capturedAt ?? value.captured_at_ms ?? value.captured_at;
    const capturedAtMs = capturedInput === undefined ? fallbackCapturedAtMs : parseTimestampMs(capturedInput);
    return symbol && timeframe && price !== null && Number.isFinite(capturedAtMs)
      ? { symbol, timeframe, price, capturedAtMs }
      : null;
  }

  function buildEventId(planId, status, occurredAtMs) {
    return `${planId}-${status}-${occurredAtMs}`;
  }

  function limitPreservingTracking(values, limit) {
    const tracking = values.filter((review) => review.status === REVIEW_STATUS.TRACKING);
    if (tracking.length >= limit) {
      return tracking;
    }
    const retainedTerminalIds = new Set(
      values
        .filter((review) => review.status !== REVIEW_STATUS.TRACKING)
        .slice(0, limit - tracking.length)
        .map((review) => review.plan_id)
    );
    return values.filter((review) => (
      review.status === REVIEW_STATUS.TRACKING || retainedTerminalIds.has(review.plan_id)
    ));
  }

  function evaluationResult(review, transition, changed, reason) {
    return { review, transition, changed, reason };
  }

  function normalizeSymbol(value) {
    const symbol = String(value || "").replace(/^[A-Z]+:/i, "").trim().toUpperCase();
    return /^[A-Z0-9._-]{2,16}$/.test(symbol) ? symbol : null;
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

  function normalizeId(value) {
    const id = String(value || "").trim();
    return id && id.length <= 128 && /^[A-Za-z0-9._:-]+$/.test(id) ? id : null;
  }

  function strictPositiveNumber(value) {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  }

  function strictNonNegativeNumber(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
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

  function roundMetric(value) {
    return Math.round((value + Number.EPSILON) * 10000) / 10000;
  }

  function nearlyEqual(left, right) {
    return Math.abs(left - right) <= 0.00005;
  }

  function compareTimeframes(left, right) {
    const leftMinutes = timeframeMinutes(left);
    const rightMinutes = timeframeMinutes(right);
    return leftMinutes - rightMinutes || left.localeCompare(right);
  }

  function timeframeMinutes(timeframe) {
    if (/^\d+$/.test(timeframe)) return Number(timeframe);
    if (timeframe === "1D") return 24 * 60;
    if (timeframe === "1W") return 7 * 24 * 60;
    return 30 * 24 * 60;
  }

  function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function resolveSetupPlanEngine() {
    if (globalScope.FinPilotSetupPlanEngine) {
      return globalScope.FinPilotSetupPlanEngine;
    }
    if (typeof module !== "undefined" && module.exports && typeof require === "function") {
      return require("./setup-plan-engine.js");
    }
    return null;
  }

  const api = {
    SCHEMA_VERSION,
    METRIC_PROVENANCE_SCHEMA_VERSION,
    REVIEW_STATUS,
    MAX_STORED_REVIEWS,
    createSetupReview,
    normalizeSetupReview,
    normalizeSetupReviews,
    evaluateSetupReview,
    expireSetupReview,
    buildSetupOutcomeMetrics,
    buildSetupScorecard
  };

  globalScope.FinPilotSetupReviewEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
