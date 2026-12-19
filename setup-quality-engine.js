(function (globalScope) {
  "use strict";

  const SCHEMA_VERSION = "finpilot-setup-quality-v1";
  const EXPORT_FORMAT = "finpilot_setup_quality";
  const REPLAY_SCOPE = "transition_status_v1";
  const DATASET_ASSESSMENT_SCOPE = "dataset_readiness_v1";
  const DATASET_STATUS = Object.freeze({
    INTEGRITY_FAILED: "integrity_failed",
    INSUFFICIENT_DATA: "insufficient_data",
    DATA_QUALITY_READY: "data_quality_ready"
  });
  const PROVENANCE_ORIGIN = Object.freeze({
    EXPLICIT: "explicit",
    LEGACY_DERIVED: "legacy_derived"
  });
  const DEFAULT_DATASET_THRESHOLDS = Object.freeze({
    min_records: 100,
    min_resolved_plans: 60,
    min_resolved_reviews: 20,
    min_unique_input_rate: 0.8,
    min_lifecycle_evidence_rate: 0.95,
    min_explicit_provenance_rate: 1,
    min_metric_replay_rate: 0.9,
    min_outcome_coverage_rate: 0.8,
    min_unique_symbols: 3,
    min_unique_timeframes: 2,
    max_largest_bucket_share: 0.8
  });
  const FEEDBACK = Object.freeze({
    USEFUL: "useful",
    NOISY: "noisy",
    WRONG_CONTEXT: "wrong_context"
  });
  const EVIDENCE_STAGE = Object.freeze({
    WATCHING: "watching",
    PLAN_TRANSITION: "plan_transition",
    REVIEW_CREATED: "review_created",
    REVIEW_TRANSITION: "review_transition"
  });
  const PLAN_STATUSES = new Set(["watching", "confirmed", "invalidated", "expired"]);
  const REVIEW_STATUSES = new Set(["tracking", "follow_through", "failed", "timed_out"]);
  const FEEDBACK_VALUES = new Set(Object.values(FEEDBACK));
  const EVIDENCE_STAGES = new Set(Object.values(EVIDENCE_STAGE));
  const MAX_RECORDS = 200;
  const MAX_EVIDENCE_PER_RECORD = 32;
  const setupPlanEngine = resolveSetupPlanEngine();
  const setupReviewEngine = resolveSetupReviewEngine();

  function createSetupQualityRecord(planInput, snapshotInput, now) {
    const plan = normalizePlan(planInput);
    const createdAtMs = resolveNow(now);
    if (!plan || createdAtMs === null || createdAtMs < Date.parse(plan.updated_at)) {
      return null;
    }
    const initialPlan = toInitialWatchingPlan(plan);
    if (!initialPlan) {
      return null;
    }
    let record = normalizeSetupQualityRecord({
      schema_version: SCHEMA_VERSION,
      id: buildQualityRecordId(plan.id),
      plan_id: plan.id,
      symbol: plan.symbol,
      timeframe: plan.timeframe,
      strategy_version: plan.strategy_version,
      input_digest: plan.input_digest,
      provenance_origin: PROVENANCE_ORIGIN.EXPLICIT,
      created_at: toIso(createdAtMs),
      updated_at: toIso(createdAtMs),
      initial_plan: initialPlan,
      latest_plan_status: plan.status,
      latest_plan_updated_at: plan.updated_at,
      latest_review_status: null,
      latest_review_updated_at: null,
      evidence: [],
      feedback: null,
      feedback_updated_at: null
    });
    if (!record || snapshotInput === undefined) {
      return record;
    }
    const stage = plan.status === "watching" ? EVIDENCE_STAGE.WATCHING : EVIDENCE_STAGE.PLAN_TRANSITION;
    const nextRecords = appendSetupEvidence([record], {
      plan,
      snapshot: snapshotInput,
      transition: plan.transition,
      stage
    }, createdAtMs);
    record = nextRecords.find((candidate) => candidate.plan_id === plan.id) || null;
    return record?.evidence.length === 1 ? record : null;
  }

  function normalizeSetupQualityRecord(value) {
    if (!isRecord(value) || value.schema_version !== SCHEMA_VERSION) {
      return null;
    }
    const planId = normalizeId(value.plan_id);
    const id = normalizeQualityId(value.id);
    const symbol = normalizeSymbol(value.symbol);
    const timeframe = normalizeTimeframe(value.timeframe);
    const initialPlan = normalizePlan(value.initial_plan);
    const strategyVersion = value.strategy_version === undefined
      ? initialPlan?.strategy_version || null
      : normalizeStrategyVersion(value.strategy_version);
    const inputDigest = value.input_digest === undefined
      ? initialPlan?.input_digest || null
      : normalizeInputDigest(value.input_digest);
    const provenanceOrigin = value.provenance_origin === undefined
      ? PROVENANCE_ORIGIN.LEGACY_DERIVED
      : Object.values(PROVENANCE_ORIGIN).includes(value.provenance_origin)
        ? value.provenance_origin
        : null;
    const latestPlanStatus = PLAN_STATUSES.has(value.latest_plan_status)
      ? value.latest_plan_status
      : null;
    const latestReviewStatus = value.latest_review_status === null || value.latest_review_status === undefined
      ? null
      : REVIEW_STATUSES.has(value.latest_review_status) ? value.latest_review_status : false;
    const createdAtMs = parseTimestampMs(value.created_at);
    const updatedAtMs = parseTimestampMs(value.updated_at);
    const latestPlanUpdatedAtMs = parseTimestampMs(value.latest_plan_updated_at);
    const latestReviewUpdatedAtMs = latestReviewStatus === null
      ? null
      : parseTimestampMs(value.latest_review_updated_at);
    if (
      !planId || id !== buildQualityRecordId(planId) || !symbol || !timeframe
      || !initialPlan || initialPlan.id !== planId || initialPlan.symbol !== symbol
      || initialPlan.timeframe !== timeframe || initialPlan.status !== "watching"
      || initialPlan.transition !== null || !latestPlanStatus || latestReviewStatus === false
      || !strategyVersion || strategyVersion !== initialPlan.strategy_version
      || !inputDigest || inputDigest !== initialPlan.input_digest || !provenanceOrigin
      || createdAtMs === null || updatedAtMs === null || latestPlanUpdatedAtMs === null
      || updatedAtMs < createdAtMs || createdAtMs < Date.parse(initialPlan.updated_at)
      || latestPlanUpdatedAtMs < Date.parse(initialPlan.updated_at) || updatedAtMs < latestPlanUpdatedAtMs
      || (latestReviewStatus === null && value.latest_review_updated_at !== null && value.latest_review_updated_at !== undefined)
      || (latestReviewStatus !== null && (latestPlanStatus !== "confirmed" || latestReviewUpdatedAtMs === null))
      || (latestReviewUpdatedAtMs !== null && updatedAtMs < latestReviewUpdatedAtMs)
    ) {
      return null;
    }

    const feedback = value.feedback === null || value.feedback === undefined
      ? null
      : FEEDBACK_VALUES.has(value.feedback) ? value.feedback : false;
    const feedbackUpdatedAtMs = value.feedback_updated_at === null || value.feedback_updated_at === undefined
      ? null
      : parseTimestampMs(value.feedback_updated_at);
    if (
      feedback === false
      || (feedback !== null && feedbackUpdatedAtMs === null)
      || (feedbackUpdatedAtMs !== null && (feedbackUpdatedAtMs < createdAtMs || feedbackUpdatedAtMs > updatedAtMs))
    ) {
      return null;
    }

    const evidenceInput = value.evidence === undefined ? [] : value.evidence;
    if (!Array.isArray(evidenceInput)) {
      return null;
    }
    const normalizedEvidence = evidenceInput.map((item) => normalizeEvidence(item, {
      planId,
      symbol,
      timeframe,
      initialPlanCreatedAtMs: Date.parse(initialPlan.created_at),
      latestPlanUpdatedAtMs,
      latestReviewUpdatedAtMs,
      recordUpdatedAtMs: updatedAtMs
    }));
    if (normalizedEvidence.some((item) => item === null)) {
      return null;
    }
    const evidence = dedupeAndLimitEvidence(normalizedEvidence);
    if (
      evidence.length !== normalizedEvidence.length
      || !recordEvidenceIsCoherent(evidence, latestPlanStatus, latestReviewStatus)
    ) {
      return null;
    }

    return {
      schema_version: SCHEMA_VERSION,
      id,
      plan_id: planId,
      symbol,
      timeframe,
      strategy_version: strategyVersion,
      input_digest: inputDigest,
      provenance_origin: provenanceOrigin,
      created_at: toIso(createdAtMs),
      updated_at: toIso(updatedAtMs),
      initial_plan: initialPlan,
      latest_plan_status: latestPlanStatus,
      latest_plan_updated_at: toIso(latestPlanUpdatedAtMs),
      latest_review_status: latestReviewStatus,
      latest_review_updated_at: latestReviewUpdatedAtMs === null ? null : toIso(latestReviewUpdatedAtMs),
      evidence,
      feedback,
      feedback_updated_at: feedbackUpdatedAtMs === null ? null : toIso(feedbackUpdatedAtMs)
    };
  }

  function normalizeSetupQualityRecords(values) {
    const records = (Array.isArray(values) ? values : [])
      .map(normalizeSetupQualityRecord)
      .filter(Boolean)
      .sort(compareRecordsNewestFirst);
    const seen = new Set();
    const unique = records.filter((record) => {
      if (seen.has(record.plan_id)) {
        return false;
      }
      seen.add(record.plan_id);
      return true;
    });
    return limitPreservingActiveRecords(unique, MAX_RECORDS);
  }

  function upsertSetupQualityRecord(recordsInput, planInput, reviewInput, now) {
    const records = normalizeSetupQualityRecords(recordsInput);
    const plan = normalizePlan(planInput);
    const review = reviewInput === null || reviewInput === undefined ? null : normalizeReview(reviewInput);
    const updatedAtMs = resolveNow(now);
    if (
      !plan || updatedAtMs === null || updatedAtMs < Date.parse(plan.updated_at)
      || (reviewInput !== null && reviewInput !== undefined && !review)
      || (review && (
        review.plan_id !== plan.id || review.symbol !== plan.symbol || review.timeframe !== plan.timeframe
        || plan.status !== "confirmed" || updatedAtMs < Date.parse(review.updated_at)
      ))
    ) {
      return records;
    }
    const index = records.findIndex((record) => record.plan_id === plan.id);
    const current = index >= 0 ? records[index] : createSetupQualityRecord(plan, undefined, updatedAtMs);
    if (
      !current || !recordMatchesPlanProvenance(current, plan)
      || !canAdvancePlanState(current, plan) || !canAdvanceReviewState(current, review)
    ) {
      return records;
    }
    const planIsNewer = Date.parse(plan.updated_at) >= Date.parse(current.latest_plan_updated_at);
    const reviewIsNewer = review && (
      current.latest_review_updated_at === null
      || Date.parse(review.updated_at) >= Date.parse(current.latest_review_updated_at)
    );
    const next = normalizeSetupQualityRecord({
      ...current,
      updated_at: toIso(Math.max(
        Date.parse(current.updated_at),
        updatedAtMs,
        Date.parse(plan.updated_at),
        review ? Date.parse(review.updated_at) : 0
      )),
      latest_plan_status: planIsNewer ? plan.status : current.latest_plan_status,
      latest_plan_updated_at: planIsNewer ? plan.updated_at : current.latest_plan_updated_at,
      latest_review_status: reviewIsNewer ? review.status : current.latest_review_status,
      latest_review_updated_at: reviewIsNewer ? review.updated_at : current.latest_review_updated_at
    });
    if (!next) {
      return records;
    }
    const output = index >= 0
      ? records.map((record, recordIndex) => recordIndex === index ? next : record)
      : [...records, next];
    return normalizeSetupQualityRecords(output);
  }

  function appendSetupEvidence(recordsInput, input, now) {
    const records = normalizeSetupQualityRecords(recordsInput);
    if (!isRecord(input) || !EVIDENCE_STAGES.has(input.stage)) {
      return records;
    }
    const plan = normalizePlan(input.plan);
    const review = input.review === null || input.review === undefined ? null : normalizeReview(input.review);
    const recordedAtMs = resolveNow(now);
    if (
      !plan || recordedAtMs === null || recordedAtMs < Date.parse(plan.updated_at)
      || (input.review !== null && input.review !== undefined && !review)
      || (review && (review.plan_id !== plan.id || review.symbol !== plan.symbol || review.timeframe !== plan.timeframe))
    ) {
      return records;
    }
    const transition = resolveEvidenceTransition(input.stage, input.transition, plan, review);
    const transitionHasSnapshot = Boolean(transition?.captured_at && transition?.price !== null);
    const snapshot = transition && !transitionHasSnapshot
      ? null
      : normalizeSnapshot(input.snapshot, recordedAtMs);
    if (
      (!snapshot && !(transition && !transitionHasSnapshot))
      || (snapshot && (
        snapshot.symbol !== plan.symbol || snapshot.timeframe !== plan.timeframe || snapshot.capturedAtMs > recordedAtMs
        || snapshot.capturedAtMs < Date.parse(plan.created_at)
      ))
    ) {
      return records;
    }
    const existingRecord = records.find((record) => record.plan_id === plan.id);
    if (existingRecord && !recordMatchesPlanProvenance(existingRecord, plan)) {
      return records;
    }
    const stageCheck = validateEvidenceStage(input.stage, plan, review, transition, snapshot);
    if (!stageCheck) {
      return records;
    }

    let nextRecords = upsertSetupQualityRecord(records, plan, review, recordedAtMs);
    const index = nextRecords.findIndex((record) => record.plan_id === plan.id);
    if (index < 0) {
      return records;
    }
    const evidence = buildEvidence({
      plan,
      review,
      snapshot,
      transition,
      stage: input.stage,
      recordedAtMs
    });
    if (!evidence) {
      return records;
    }
    const current = nextRecords[index];
    if (current.evidence.some((item) => item.id === evidence.id)) {
      return nextRecords;
    }
    const next = normalizeSetupQualityRecord({
      ...current,
      updated_at: toIso(Math.max(Date.parse(current.updated_at), recordedAtMs)),
      evidence: dedupeAndLimitEvidence([...current.evidence, evidence])
    });
    if (!next) {
      return records;
    }
    nextRecords = nextRecords.map((record, recordIndex) => recordIndex === index ? next : record);
    return normalizeSetupQualityRecords(nextRecords);
  }

  function setSetupFeedback(recordsInput, planIdInput, feedbackInput, now) {
    const records = normalizeSetupQualityRecords(recordsInput);
    const planId = normalizeId(planIdInput);
    const feedback = feedbackInput === null || feedbackInput === undefined || feedbackInput === ""
      ? null
      : FEEDBACK_VALUES.has(feedbackInput) ? feedbackInput : false;
    const updatedAtMs = resolveNow(now);
    const index = records.findIndex((record) => record.plan_id === planId);
    if (!planId || feedback === false || updatedAtMs === null || index < 0 || updatedAtMs < Date.parse(records[index].created_at)) {
      return records;
    }
    const current = records[index];
    if (current.feedback_updated_at && updatedAtMs < Date.parse(current.feedback_updated_at)) {
      return records;
    }
    if (current.feedback === feedback) {
      return records;
    }
    const next = normalizeSetupQualityRecord({
      ...current,
      updated_at: toIso(Math.max(Date.parse(current.updated_at), updatedAtMs)),
      feedback,
      feedback_updated_at: toIso(updatedAtMs)
    });
    if (!next) {
      return records;
    }
    return normalizeSetupQualityRecords(records.map((record, recordIndex) => recordIndex === index ? next : record));
  }

  function buildSetupQualitySummary(plansInput, reviewsInput, recordsInput) {
    const entries = buildSummaryEntries(plansInput, reviewsInput, recordsInput);
    const bySymbolKeys = [...new Set(entries.map((entry) => entry.symbol))].sort();
    const byTimeframeKeys = [...new Set(entries.map((entry) => entry.timeframe))].sort(compareTimeframes);
    const bySourceKeys = [...new Set(entries.map((entry) => entry.source))].sort();
    const byStrategyKeys = [...new Set(entries.map((entry) => entry.strategy_version))].sort();
    return {
      ...buildSummarySlice(entries),
      by_symbol: bySymbolKeys.map((key) => ({ key, ...buildSummarySlice(entries.filter((entry) => entry.symbol === key)) })),
      by_timeframe: byTimeframeKeys.map((key) => ({ key, ...buildSummarySlice(entries.filter((entry) => entry.timeframe === key)) })),
      by_source: bySourceKeys.map((key) => ({ key, ...buildSummarySlice(entries.filter((entry) => entry.source === key)) })),
      by_strategy: byStrategyKeys.map((key) => ({ key, ...buildSummarySlice(entries.filter((entry) => entry.strategy_version === key)) }))
    };
  }

  function buildSetupQualityExport(plansInput, reviewsInput, recordsInput, now) {
    const exportedAtMs = resolveNow(now);
    if (exportedAtMs === null) {
      return null;
    }
    const records = normalizeSetupQualityRecords(recordsInput);
    const recordMap = new Map(records.map((record) => [record.plan_id, record]));
    const plans = normalizePlans(plansInput).filter((plan) => recordMap.has(plan.id));
    const planIds = new Set(plans.map((plan) => plan.id));
    const qualityRecords = records.filter((record) => planIds.has(record.plan_id));
    const qualityRecordMap = new Map(qualityRecords.map((record) => [record.plan_id, record]));
    const reviews = normalizeReviews(reviewsInput).filter((review) => {
      const record = qualityRecordMap.get(review.plan_id);
      return Boolean(record && record.latest_review_status !== null);
    });
    return {
      format: EXPORT_FORMAT,
      schema_version: SCHEMA_VERSION,
      replay_scope: REPLAY_SCOPE,
      exported_at: toIso(exportedAtMs),
      plans,
      reviews,
      quality_records: qualityRecords
    };
  }

  function assessSetupQualityDataset(payload, options = {}) {
    const thresholds = normalizeDatasetThresholds(options?.thresholds || options);
    const replay = replaySetupQualityExport(payload);
    if (!replay.ok) {
      return {
        status: DATASET_STATUS.INTEGRITY_FAILED,
        ready: false,
        scope: DATASET_ASSESSMENT_SCOPE,
        selected_strategy_version: null,
        profitability_supported: false,
        ready_scope: [],
        thresholds,
        counts: emptyDatasetCounts(),
        coverage: emptyDatasetCoverage(),
        requirements: [],
        breakdowns: emptyDatasetBreakdowns(),
        strategy_groups: [],
        limitations: datasetLimitations(),
        replay
      };
    }

    const plans = normalizePlans(payload.plans);
    const reviews = normalizeReviews(payload.reviews);
    const records = normalizeSetupQualityRecords(payload.quality_records);
    const entries = buildDatasetEntries(plans, reviews, records);
    const strategyVersions = [...new Set(entries.map((entry) => entry.strategy_version))].sort();
    const strategyGroups = strategyVersions.map((strategyVersion) => (
      assessDatasetGroup(entries.filter((entry) => entry.strategy_version === strategyVersion), thresholds)
    ));
    const selectedGroup = [...strategyGroups].sort(compareDatasetGroups)[0]
      || assessDatasetGroup([], thresholds);
    const ready = strategyGroups.some((group) => group.ready);
    const status = ready ? DATASET_STATUS.DATA_QUALITY_READY : DATASET_STATUS.INSUFFICIENT_DATA;
    const selectedReadyGroup = ready
      ? [...strategyGroups].filter((group) => group.ready).sort(compareDatasetGroups)[0]
      : selectedGroup;

    return {
      status,
      ready,
      scope: DATASET_ASSESSMENT_SCOPE,
      selected_strategy_version: selectedReadyGroup.strategy_version,
      profitability_supported: false,
      ready_scope: ready
        ? [
            "lifecycle_distribution",
            "resolved_outcome_distribution",
            "observed_snapshot_excursions",
            ...(selectedReadyGroup.counts.feedback_count > 0 ? ["feedback_distribution"] : [])
          ]
        : [],
      thresholds,
      counts: selectedReadyGroup.counts,
      coverage: selectedReadyGroup.coverage,
      requirements: selectedReadyGroup.requirements,
      breakdowns: buildDatasetBreakdowns(entries),
      strategy_groups: strategyGroups.map((group) => ({
        strategy_version: group.strategy_version,
        ready: group.ready,
        counts: group.counts,
        coverage: group.coverage,
        requirements: group.requirements
      })),
      limitations: datasetLimitations(),
      replay: {
        ok: replay.ok,
        scope: replay.scope,
        total_records: replay.total_records,
        total_evidence: replay.total_evidence,
        matched: replay.matched,
        metrics_replayed: replay.metrics_replayed
      }
    };
  }

  function buildDatasetEntries(plans, reviews, records) {
    const planMap = new Map(plans.map((plan) => [plan.id, plan]));
    const reviewMap = new Map(reviews.map((review) => [review.plan_id, review]));
    return records.map((record) => {
      const plan = planMap.get(record.plan_id);
      const review = reviewMap.get(record.plan_id) || null;
      return {
        plan_id: record.plan_id,
        symbol: plan?.symbol || record.symbol,
        timeframe: plan?.timeframe || record.timeframe,
        source: plan?.source || record.initial_plan.source,
        strategy_version: record.strategy_version,
        input_digest: record.input_digest,
        plan_status: plan?.status || record.latest_plan_status,
        review_status: review?.status || record.latest_review_status,
        feedback: record.feedback,
        evidence_count: record.evidence.length,
        lifecycle_evidence_complete: hasCompleteLifecycleEvidence(record, plan, review),
        explicit_provenance: record.provenance_origin === PROVENANCE_ORIGIN.EXPLICIT,
        metric_replayable: Boolean(review?.metric_provenance)
      };
    });
  }

  function assessDatasetGroup(entries, thresholds) {
    const totalRecords = entries.length;
    const resolvedPlans = entries.filter((entry) => entry.plan_status !== "watching").length;
    const confirmedPlans = entries.filter((entry) => entry.plan_status === "confirmed").length;
    const resolvedReviews = entries.filter((entry) => isResolvedReviewStatus(entry.review_status)).length;
    const uniqueInputDigests = new Set(entries.map((entry) => entry.input_digest)).size;
    const uniqueSymbols = new Set(entries.map((entry) => entry.symbol)).size;
    const uniqueTimeframes = new Set(entries.map((entry) => entry.timeframe)).size;
    const lifecycleEvidenceComplete = entries.filter((entry) => entry.lifecycle_evidence_complete).length;
    const explicitProvenance = entries.filter((entry) => entry.explicit_provenance).length;
    const metricReplayable = entries.filter((entry) => (
      isResolvedReviewStatus(entry.review_status) && entry.metric_replayable
    )).length;
    const feedbackCount = entries.filter((entry) => entry.feedback !== null).length;
    const largestBucketShare = calculateLargestBucketShare(entries);
    const coverage = {
      unique_input_rate: safeRate(uniqueInputDigests, totalRecords),
      lifecycle_evidence_rate: safeRate(lifecycleEvidenceComplete, totalRecords),
      explicit_provenance_rate: safeRate(explicitProvenance, totalRecords),
      metric_replay_rate: safeRate(metricReplayable, resolvedReviews),
      outcome_coverage_rate: safeRate(resolvedReviews, confirmedPlans),
      largest_bucket_share: largestBucketShare
    };
    const counts = {
      total_records: totalRecords,
      resolved_plans: resolvedPlans,
      confirmed_plans: confirmedPlans,
      resolved_reviews: resolvedReviews,
      unique_input_digests: uniqueInputDigests,
      unique_symbols: uniqueSymbols,
      unique_timeframes: uniqueTimeframes,
      lifecycle_evidence_complete: lifecycleEvidenceComplete,
      explicit_provenance: explicitProvenance,
      metric_replayable_reviews: metricReplayable,
      feedback_count: feedbackCount
    };
    const requirements = [
      minimumRequirement("records", totalRecords, thresholds.min_records),
      minimumRequirement("resolved_plans", resolvedPlans, thresholds.min_resolved_plans),
      minimumRequirement("resolved_reviews", resolvedReviews, thresholds.min_resolved_reviews),
      minimumRequirement("unique_input_rate", coverage.unique_input_rate, thresholds.min_unique_input_rate),
      minimumRequirement("lifecycle_evidence_rate", coverage.lifecycle_evidence_rate, thresholds.min_lifecycle_evidence_rate),
      minimumRequirement("explicit_provenance_rate", coverage.explicit_provenance_rate, thresholds.min_explicit_provenance_rate),
      minimumRequirement("metric_replay_rate", coverage.metric_replay_rate, thresholds.min_metric_replay_rate),
      minimumRequirement("outcome_coverage_rate", coverage.outcome_coverage_rate, thresholds.min_outcome_coverage_rate),
      minimumRequirement("unique_symbols", uniqueSymbols, thresholds.min_unique_symbols),
      minimumRequirement("unique_timeframes", uniqueTimeframes, thresholds.min_unique_timeframes),
      maximumRequirement("largest_bucket_share", largestBucketShare, thresholds.max_largest_bucket_share)
    ];
    return {
      strategy_version: entries[0]?.strategy_version || null,
      ready: requirements.every((requirement) => requirement.pass),
      counts,
      coverage,
      requirements
    };
  }

  function buildDatasetBreakdowns(entries) {
    return {
      by_source: groupDatasetEntries(entries, (entry) => entry.source),
      by_timeframe: groupDatasetEntries(entries, (entry) => entry.timeframe, compareTimeframes),
      by_strategy: groupDatasetEntries(entries, (entry) => entry.strategy_version)
    };
  }

  function groupDatasetEntries(entries, keySelector, comparator = undefined) {
    const keys = [...new Set(entries.map(keySelector))].sort(comparator);
    return keys.map((key) => {
      const group = entries.filter((entry) => keySelector(entry) === key);
      const resolvedReviews = group.filter((entry) => isResolvedReviewStatus(entry.review_status)).length;
      return {
        key,
        total_records: group.length,
        resolved_plans: group.filter((entry) => entry.plan_status !== "watching").length,
        confirmed_plans: group.filter((entry) => entry.plan_status === "confirmed").length,
        resolved_reviews: resolvedReviews,
        follow_through: group.filter((entry) => entry.review_status === "follow_through").length,
        failed: group.filter((entry) => entry.review_status === "failed").length,
        timed_out: group.filter((entry) => entry.review_status === "timed_out").length,
        lifecycle_evidence_rate: safeRate(group.filter((entry) => entry.lifecycle_evidence_complete).length, group.length),
        metric_replay_rate: safeRate(
          group.filter((entry) => isResolvedReviewStatus(entry.review_status) && entry.metric_replayable).length,
          resolvedReviews
        )
      };
    });
  }

  function hasCompleteLifecycleEvidence(record, plan, review) {
    const stages = new Set(record.evidence.map((item) => item.stage));
    const planStatus = plan?.status || record.latest_plan_status;
    const reviewStatus = review?.status || record.latest_review_status;
    if (!stages.has(EVIDENCE_STAGE.WATCHING)) {
      return false;
    }
    if (planStatus !== "watching" && !stages.has(EVIDENCE_STAGE.PLAN_TRANSITION)) {
      return false;
    }
    if (planStatus === "confirmed" && !stages.has(EVIDENCE_STAGE.REVIEW_CREATED)) {
      return false;
    }
    return !isResolvedReviewStatus(reviewStatus) || stages.has(EVIDENCE_STAGE.REVIEW_TRANSITION);
  }

  function isResolvedReviewStatus(status) {
    return status === "follow_through" || status === "failed" || status === "timed_out";
  }

  function calculateLargestBucketShare(entries) {
    if (!entries.length) {
      return 0;
    }
    const buckets = new Map();
    entries.forEach((entry) => {
      const key = `${entry.symbol}|${entry.timeframe}`;
      buckets.set(key, (buckets.get(key) || 0) + 1);
    });
    return roundRate(Math.max(...buckets.values()) / entries.length);
  }

  function compareDatasetGroups(left, right) {
    return Number(right.ready) - Number(left.ready)
      || right.counts.total_records - left.counts.total_records
      || right.counts.resolved_reviews - left.counts.resolved_reviews
      || String(left.strategy_version || "").localeCompare(String(right.strategy_version || ""));
  }

  function minimumRequirement(key, actual, target) {
    return { key, actual, target, operator: ">=", pass: actual >= target };
  }

  function maximumRequirement(key, actual, target) {
    return { key, actual, target, operator: "<=", pass: actual <= target };
  }

  function normalizeDatasetThresholds(value) {
    const input = isRecord(value) ? value : {};
    return {
      min_records: boundedInteger(input.min_records, DEFAULT_DATASET_THRESHOLDS.min_records),
      min_resolved_plans: boundedInteger(input.min_resolved_plans, DEFAULT_DATASET_THRESHOLDS.min_resolved_plans),
      min_resolved_reviews: boundedInteger(input.min_resolved_reviews, DEFAULT_DATASET_THRESHOLDS.min_resolved_reviews),
      min_unique_input_rate: boundedRate(input.min_unique_input_rate, DEFAULT_DATASET_THRESHOLDS.min_unique_input_rate),
      min_lifecycle_evidence_rate: boundedRate(input.min_lifecycle_evidence_rate, DEFAULT_DATASET_THRESHOLDS.min_lifecycle_evidence_rate),
      min_explicit_provenance_rate: boundedRate(input.min_explicit_provenance_rate, DEFAULT_DATASET_THRESHOLDS.min_explicit_provenance_rate),
      min_metric_replay_rate: boundedRate(input.min_metric_replay_rate, DEFAULT_DATASET_THRESHOLDS.min_metric_replay_rate),
      min_outcome_coverage_rate: boundedRate(input.min_outcome_coverage_rate, DEFAULT_DATASET_THRESHOLDS.min_outcome_coverage_rate),
      min_unique_symbols: boundedInteger(input.min_unique_symbols, DEFAULT_DATASET_THRESHOLDS.min_unique_symbols),
      min_unique_timeframes: boundedInteger(input.min_unique_timeframes, DEFAULT_DATASET_THRESHOLDS.min_unique_timeframes),
      max_largest_bucket_share: boundedRate(input.max_largest_bucket_share, DEFAULT_DATASET_THRESHOLDS.max_largest_bucket_share)
    };
  }

  function boundedInteger(value, fallback) {
    return Number.isSafeInteger(value) && value >= 0 && value <= 100000 ? value : fallback;
  }

  function boundedRate(value, fallback) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
  }

  function safeRate(numerator, denominator) {
    return denominator > 0 ? roundRate(numerator / denominator) : 0;
  }

  function emptyDatasetCounts() {
    return {
      total_records: 0,
      resolved_plans: 0,
      confirmed_plans: 0,
      resolved_reviews: 0,
      unique_input_digests: 0,
      unique_symbols: 0,
      unique_timeframes: 0,
      lifecycle_evidence_complete: 0,
      explicit_provenance: 0,
      metric_replayable_reviews: 0,
      feedback_count: 0
    };
  }

  function emptyDatasetCoverage() {
    return {
      unique_input_rate: 0,
      lifecycle_evidence_rate: 0,
      explicit_provenance_rate: 0,
      metric_replay_rate: 0,
      outcome_coverage_rate: 0,
      largest_bucket_share: 0
    };
  }

  function emptyDatasetBreakdowns() {
    return { by_source: [], by_timeframe: [], by_strategy: [] };
  }

  function datasetLimitations() {
    return [
      "snapshot_sampling_is_not_a_full_price_path",
      "expert_labels_are_not_included",
      "profitability_is_not_evaluated"
    ];
  }

  function replaySetupQualityExport(payload) {
    if (
      !isRecord(payload) || payload.format !== EXPORT_FORMAT || payload.schema_version !== SCHEMA_VERSION
      || payload.replay_scope !== REPLAY_SCOPE
      || parseTimestampMs(payload.exported_at) === null || !Array.isArray(payload.plans)
      || !Array.isArray(payload.reviews) || !Array.isArray(payload.quality_records)
      || !setupPlanEngine || !setupReviewEngine
    ) {
      return replayFailure("invalid_export");
    }
    const plans = normalizePlans(payload.plans);
    const reviews = normalizeReviews(payload.reviews);
    const records = normalizeSetupQualityRecords(payload.quality_records);
    if (
      plans.length !== payload.plans.length || reviews.length !== payload.reviews.length
      || records.length !== payload.quality_records.length
    ) {
      return replayFailure("invalid_export_data");
    }
    const planMap = new Map(plans.map((plan) => [plan.id, plan]));
    const reviewMap = new Map(reviews.map((review) => [review.plan_id, review]));
    const mismatches = [];
    const errors = [];
    const results = [];
    let matched = 0;
    let totalEvidence = 0;

    records.forEach((record) => {
      const result = replayRecord(record, planMap.get(record.plan_id), reviewMap.get(record.plan_id));
      totalEvidence += record.evidence.length;
      matched += result.matched;
      mismatches.push(...result.mismatches);
      errors.push(...result.errors);
      results.push({
        plan_id: record.plan_id,
        ok: result.mismatches.length === 0 && result.errors.length === 0,
        checkpoints: result.checkpoints
      });
    });
    return {
      ok: mismatches.length === 0 && errors.length === 0,
      scope: REPLAY_SCOPE,
      metrics_replayed: false,
      total_records: records.length,
      total_evidence: totalEvidence,
      matched,
      mismatches,
      errors,
      results
    };
  }

  function replayRecord(record, exportedPlan, exportedReview) {
    const mismatches = [];
    const errors = [];
    const checkpoints = [];
    let matched = 0;
    let currentPlan = record.initial_plan;
    let currentReview = null;
    const ordered = [...record.evidence].sort(compareEvidenceOldestFirst);

    if (!exportedPlan || exportedPlan.status !== record.latest_plan_status) {
      errors.push(replayIssue(record.plan_id, null, "latest_plan_mismatch"));
    }
    if (
      (record.latest_review_status === null && exportedReview)
      || (record.latest_review_status !== null && (!exportedReview || exportedReview.status !== record.latest_review_status))
    ) {
      errors.push(replayIssue(record.plan_id, null, "latest_review_mismatch"));
    }

    ordered.forEach((evidence) => {
      if (evidence.stage === EVIDENCE_STAGE.PLAN_TRANSITION) {
        const evaluation = setupPlanEngine.evaluateSetupPlan(
          currentPlan,
          toEngineSnapshot(evidence.market_snapshot),
          evidence.evaluated_at
        );
        const actual = evaluation.plan?.status || null;
        const checkpoint = buildCheckpoint(record.plan_id, evidence, "plan_status", evidence.plan_status, actual, evaluation.reason);
        checkpoints.push(checkpoint);
        if (actual === evidence.plan_status) {
          matched += 1;
          currentPlan = evaluation.plan;
        } else {
          mismatches.push(checkpoint);
        }
        return;
      }
      if (evidence.stage === EVIDENCE_STAGE.REVIEW_CREATED) {
        if (currentPlan.status !== "confirmed") {
          errors.push(replayIssue(record.plan_id, evidence.id, "review_before_confirmation"));
          return;
        }
        currentReview = setupReviewEngine.createSetupReview(
          currentPlan,
          toEngineSnapshot(evidence.market_snapshot),
          evidence.evaluated_at
        );
        const actual = currentReview?.status || null;
        const checkpoint = buildCheckpoint(record.plan_id, evidence, "review_status", evidence.review_status, actual, actual ? "tracking" : "create_failed");
        checkpoints.push(checkpoint);
        if (actual === evidence.review_status) {
          matched += 1;
        } else {
          mismatches.push(checkpoint);
        }
        return;
      }
      if (evidence.stage === EVIDENCE_STAGE.REVIEW_TRANSITION) {
        if (!currentReview) {
          errors.push(replayIssue(record.plan_id, evidence.id, "missing_review_created_evidence"));
          return;
        }
        const evaluation = setupReviewEngine.evaluateSetupReview(
          currentReview,
          toEngineSnapshot(evidence.market_snapshot),
          evidence.evaluated_at
        );
        const actual = evaluation.review?.status || null;
        const checkpoint = buildCheckpoint(record.plan_id, evidence, "review_status", evidence.review_status, actual, evaluation.reason);
        checkpoints.push(checkpoint);
        if (actual === evidence.review_status) {
          matched += 1;
          currentReview = evaluation.review;
        } else {
          mismatches.push(checkpoint);
        }
      }
    });
    if (currentPlan.status !== record.latest_plan_status) {
      errors.push(replayIssue(record.plan_id, null, "replayed_plan_final_mismatch"));
    } else if (exportedPlan && !sameReplayPlan(currentPlan, exportedPlan)) {
      errors.push(replayIssue(record.plan_id, null, "exported_plan_transition_mismatch"));
    }
    if (record.latest_review_status === null) {
      if (currentReview || exportedReview) {
        errors.push(replayIssue(record.plan_id, null, "replayed_review_final_mismatch"));
      }
    } else if (!currentReview || currentReview.status !== record.latest_review_status) {
      errors.push(replayIssue(record.plan_id, null, "replayed_review_final_mismatch"));
    } else if (exportedReview && !sameReplayReview(currentReview, exportedReview)) {
      errors.push(replayIssue(record.plan_id, null, "exported_review_transition_mismatch"));
    }
    return { matched, mismatches, errors, checkpoints };
  }

  function normalizeEvidence(value, context) {
    if (!isRecord(value) || !EVIDENCE_STAGES.has(value.stage)) {
      return null;
    }
    const id = normalizeId(value.id);
    const recordedAtMs = parseTimestampMs(value.recorded_at);
    const evaluatedAtMs = parseTimestampMs(value.evaluated_at);
    const planStatus = PLAN_STATUSES.has(value.plan_status) ? value.plan_status : null;
    const reviewStatus = value.review_status === null || value.review_status === undefined
      ? null
      : REVIEW_STATUSES.has(value.review_status) ? value.review_status : false;
    const snapshot = value.market_snapshot === null || value.market_snapshot === undefined
      ? null
      : normalizeSnapshot(value.market_snapshot, evaluatedAtMs, context.timeframe);
    const transition = value.transition === null || value.transition === undefined
      ? null
      : normalizeEvidenceTransition(value.transition, context.planId);
    if (
      !id || recordedAtMs === null || evaluatedAtMs === null || !planStatus || reviewStatus === false
      || (snapshot && (snapshot.symbol !== context.symbol || snapshot.timeframe !== context.timeframe)) || recordedAtMs > context.recordUpdatedAtMs
      || evaluatedAtMs > recordedAtMs || (snapshot && snapshot.capturedAtMs > evaluatedAtMs)
      || (snapshot && Number.isFinite(context.initialPlanCreatedAtMs) && snapshot.capturedAtMs < context.initialPlanCreatedAtMs)
      || (transition && (
        Date.parse(transition.captured_at) > evaluatedAtMs
        || Date.parse(transition.occurred_at) > evaluatedAtMs
      ))
      || !evidenceShapeMatchesStage(value.stage, planStatus, reviewStatus, transition, snapshot)
    ) {
      return null;
    }
    const normalized = {
      id,
      stage: value.stage,
      recorded_at: toIso(recordedAtMs),
      evaluated_at: toIso(evaluatedAtMs),
      plan_status: planStatus,
      review_status: reviewStatus,
      market_snapshot: toStoredSnapshot(snapshot),
      transition
    };
    return [buildEvidenceId(context.planId, normalized), buildLegacyEvidenceId(context.planId, normalized)].includes(id)
      ? { ...normalized, id }
      : null;
  }

  function buildEvidence(input) {
    const evaluatedAt = input.stage === EVIDENCE_STAGE.WATCHING
      ? toIso(input.recordedAtMs)
      : input.review ? input.review.updated_at : input.plan.updated_at;
    const normalized = {
      id: "pending",
      stage: input.stage,
      recorded_at: toIso(input.recordedAtMs),
      evaluated_at: evaluatedAt,
      plan_status: input.plan.status,
      review_status: input.review ? input.review.status : null,
      market_snapshot: toStoredSnapshot(input.snapshot),
      transition: input.transition
    };
    normalized.id = buildEvidenceId(input.plan.id, normalized);
    return normalizeEvidence(normalized, {
      planId: input.plan.id,
      symbol: input.plan.symbol,
      timeframe: input.plan.timeframe,
      initialPlanCreatedAtMs: Date.parse(input.plan.created_at),
      recordUpdatedAtMs: input.recordedAtMs
    });
  }

  function resolveEvidenceTransition(stage, transitionInput, plan, review) {
    if (stage === EVIDENCE_STAGE.PLAN_TRANSITION) {
      return normalizePlanTransition(transitionInput || plan.transition, plan);
    }
    if (stage === EVIDENCE_STAGE.REVIEW_TRANSITION) {
      return normalizeReviewTransition(transitionInput || review?.transition, review);
    }
    return transitionInput === null || transitionInput === undefined ? null : false;
  }

  function normalizePlanTransition(value, plan) {
    if (!plan?.transition || !isRecord(value) || !samePlanTransition(value, plan.transition)) {
      return null;
    }
    return {
      scope: "plan",
      event_id: null,
      from_status: value.from_status,
      to_status: value.to_status,
      occurred_at: value.occurred_at,
      captured_at: value.captured_at,
      price: value.price,
      snapshot_source: value.snapshot_source,
      bar_timestamp: value.bar_timestamp
    };
  }

  function normalizeReviewTransition(value, review) {
    if (!review?.transition || !isRecord(value) || !sameReviewTransition(value, review.transition)) {
      return null;
    }
    return {
      scope: "review",
      event_id: value.event_id,
      from_status: value.from_status,
      to_status: value.to_status,
      occurred_at: value.occurred_at,
      captured_at: value.captured_at,
      price: value.price,
      snapshot_source: value.snapshot_source,
      bar_timestamp: null
    };
  }

  function normalizeEvidenceTransition(value, planId) {
    if (!isRecord(value) || !["plan", "review"].includes(value.scope)) {
      return null;
    }
    const eventId = value.scope === "review" ? normalizeEventId(value.event_id) : null;
    const fromStatus = String(value.from_status || "");
    const toStatus = String(value.to_status || "");
    const occurredAtMs = parseTimestampMs(value.occurred_at);
    const capturedAtMs = value.captured_at === null || value.captured_at === undefined
      ? null
      : parseTimestampMs(value.captured_at);
    const price = value.price === null || value.price === undefined ? null : strictPositiveNumber(value.price);
    const inferredSnapshotSource = ["expired", "timed_out"].includes(toStatus)
      ? capturedAtMs === null ? "none" : "last_known"
      : "spot";
    const snapshotSource = value.snapshot_source === undefined
      ? inferredSnapshotSource
      : ["spot", "bar_close", "last_known", "none"].includes(value.snapshot_source)
        ? value.snapshot_source
        : null;
    const barTimestampMs = value.bar_timestamp === null || value.bar_timestamp === undefined
      ? null
      : parseTimestampMs(value.bar_timestamp);
    const hasSnapshot = capturedAtMs !== null && price !== null;
    const validStatuses = value.scope === "plan"
      ? fromStatus === "watching" && ["confirmed", "invalidated", "expired"].includes(toStatus)
      : fromStatus === "tracking" && ["follow_through", "failed", "timed_out"].includes(toStatus);
    const isExpiry = toStatus === "expired" || toStatus === "timed_out";
    const transitionTimingIsValid = isExpiry
      ? occurredAtMs !== null
        && (hasSnapshot ? occurredAtMs >= capturedAtMs && snapshotSource === "last_known" : snapshotSource === "none")
      : occurredAtMs !== null && hasSnapshot && occurredAtMs === capturedAtMs
        && (value.scope === "plan" ? ["spot", "bar_close"].includes(snapshotSource) : snapshotSource === "spot");
    if (
      !validStatuses || occurredAtMs === null || (capturedAtMs === null) !== (price === null)
      || !snapshotSource
      || !transitionTimingIsValid
      || (snapshotSource === "bar_close" && (barTimestampMs === null || barTimestampMs > capturedAtMs))
      || (snapshotSource === "last_known" && barTimestampMs !== null && barTimestampMs > capturedAtMs)
      || (!["bar_close", "last_known"].includes(snapshotSource) && barTimestampMs !== null)
      || (value.scope === "review" && eventId !== `${planId}-${toStatus}-${occurredAtMs}`)
      || (value.scope === "plan" && value.event_id !== null && value.event_id !== undefined)
    ) {
      return null;
    }
    return {
      scope: value.scope,
      event_id: eventId,
      from_status: fromStatus,
      to_status: toStatus,
      occurred_at: toIso(occurredAtMs),
      captured_at: capturedAtMs === null ? null : toIso(capturedAtMs),
      price,
      snapshot_source: snapshotSource,
      bar_timestamp: barTimestampMs === null ? null : toIso(barTimestampMs)
    };
  }

  function validateEvidenceStage(stage, plan, review, transition, snapshot) {
    if (stage === EVIDENCE_STAGE.WATCHING) {
      return plan.status === "watching" && !review && transition === null && snapshot !== null;
    }
    if (stage === EVIDENCE_STAGE.PLAN_TRANSITION) {
      return plan.status !== "watching" && !review && transition
        && transition.to_status === plan.status && snapshotMatchesTransition(snapshot, transition);
    }
    if (stage === EVIDENCE_STAGE.REVIEW_CREATED) {
      return plan.status === "confirmed" && review?.status === "tracking" && transition === null && snapshot !== null
        && snapshot.capturedAtMs >= Date.parse(plan.transition.captured_at)
        && snapshot.capturedAtMs <= Date.parse(review.updated_at);
    }
    return stage === EVIDENCE_STAGE.REVIEW_TRANSITION
      && plan.status === "confirmed" && review && review.status !== "tracking" && transition
      && transition.to_status === review.status && snapshotMatchesTransition(snapshot, transition);
  }

  function evidenceShapeMatchesStage(stage, planStatus, reviewStatus, transition, snapshot) {
    if (stage === EVIDENCE_STAGE.WATCHING) {
      return planStatus === "watching" && reviewStatus === null && transition === null && snapshot !== null;
    }
    if (stage === EVIDENCE_STAGE.PLAN_TRANSITION) {
      return planStatus !== "watching" && reviewStatus === null && transition?.scope === "plan"
        && transition.to_status === planStatus && snapshotMatchesTransition(snapshot, transition);
    }
    if (stage === EVIDENCE_STAGE.REVIEW_CREATED) {
      return planStatus === "confirmed" && reviewStatus === "tracking" && transition === null && snapshot !== null;
    }
    return stage === EVIDENCE_STAGE.REVIEW_TRANSITION
      && planStatus === "confirmed" && reviewStatus !== null && reviewStatus !== "tracking"
      && transition?.scope === "review" && transition.to_status === reviewStatus
      && snapshotMatchesTransition(snapshot, transition);
  }

  function recordEvidenceIsCoherent(evidence, latestPlanStatus, latestReviewStatus) {
    const planTransitions = evidence.filter((item) => item.stage === EVIDENCE_STAGE.PLAN_TRANSITION);
    const reviewCreations = evidence.filter((item) => item.stage === EVIDENCE_STAGE.REVIEW_CREATED);
    const reviewTransitions = evidence.filter((item) => item.stage === EVIDENCE_STAGE.REVIEW_TRANSITION);
    const reviewEvidence = evidence.filter((item) => (
      item.stage === EVIDENCE_STAGE.REVIEW_CREATED || item.stage === EVIDENCE_STAGE.REVIEW_TRANSITION
    ));
    if (
      planTransitions.length > 1 || reviewCreations.length > 1 || reviewTransitions.length > 1
      || planTransitions.some((item) => item.plan_status !== latestPlanStatus)
      || reviewEvidence.length > 0 && (latestPlanStatus !== "confirmed" || latestReviewStatus === null)
      || reviewTransitions.some((item) => item.review_status !== latestReviewStatus)
      || latestReviewStatus === null && reviewEvidence.length > 0
    ) {
      return false;
    }
    return true;
  }

  function buildSummaryEntries(plansInput, reviewsInput, recordsInput) {
    const planMap = new Map(normalizePlans(plansInput).map((plan) => [plan.id, plan]));
    const reviewMap = new Map(normalizeReviews(reviewsInput).map((review) => [review.plan_id, review]));
    const recordMap = new Map(normalizeSetupQualityRecords(recordsInput).map((record) => [record.plan_id, record]));
    const ids = new Set([...planMap.keys(), ...recordMap.keys()]);
    return [...ids].map((planId) => {
      const plan = planMap.get(planId);
      const record = recordMap.get(planId);
      const review = reviewMap.get(planId);
      if (!plan && !record) {
        return null;
      }
      const planStatus = plan && (!record || Date.parse(plan.updated_at) >= Date.parse(record.latest_plan_updated_at))
        ? plan.status
        : record.latest_plan_status;
      const reviewStatus = review && (!record?.latest_review_updated_at || Date.parse(review.updated_at) >= Date.parse(record.latest_review_updated_at))
        ? review.status
        : record?.latest_review_status || null;
      return {
        plan_id: planId,
        symbol: plan?.symbol || record.symbol,
        timeframe: plan?.timeframe || record.timeframe,
        source: plan?.source || record.initial_plan.source,
        strategy_version: plan?.strategy_version || record.strategy_version,
        plan_status: planStatus,
        review_status: reviewStatus,
        feedback: record?.feedback || null,
        evidence_count: record?.evidence.length || 0
      };
    }).filter(Boolean);
  }

  function buildSummarySlice(entries) {
    const resolved = entries.filter((entry) => entry.plan_status !== "watching").length;
    const confirmed = entries.filter((entry) => entry.plan_status === "confirmed").length;
    const outcomes = setupReviewEngine?.buildSetupOutcomeMetrics
      ? setupReviewEngine.buildSetupOutcomeMetrics(entries.map((entry) => entry.review_status))
      : fallbackOutcomeMetrics(entries);
    const feedbackCount = entries.filter((entry) => entry.feedback !== null).length;
    return {
      total: entries.length,
      watching: entries.filter((entry) => entry.plan_status === "watching").length,
      resolved,
      confirmed,
      invalidated: entries.filter((entry) => entry.plan_status === "invalidated").length,
      expired: entries.filter((entry) => entry.plan_status === "expired").length,
      review_count: entries.filter((entry) => entry.review_status !== null).length,
      tracking: entries.filter((entry) => entry.review_status === "tracking").length,
      follow_through: outcomes.follow_through,
      failed: outcomes.failed,
      timed_out: outcomes.timed_out,
      resolved_reviews: outcomes.resolved_reviews,
      feedback_count: feedbackCount,
      useful: entries.filter((entry) => entry.feedback === FEEDBACK.USEFUL).length,
      noisy: entries.filter((entry) => entry.feedback === FEEDBACK.NOISY).length,
      wrong_context: entries.filter((entry) => entry.feedback === FEEDBACK.WRONG_CONTEXT).length,
      confirmation_rate: resolved ? roundRate(confirmed / resolved) : null,
      follow_through_rate: outcomes.follow_through_rate,
      useful_rate: feedbackCount
        ? roundRate(entries.filter((entry) => entry.feedback === FEEDBACK.USEFUL).length / feedbackCount)
        : null,
      evidence_count: entries.reduce((sum, entry) => sum + entry.evidence_count, 0)
    };
  }

  function fallbackOutcomeMetrics(entries) {
    const followThrough = entries.filter((entry) => entry.review_status === "follow_through").length;
    const failed = entries.filter((entry) => entry.review_status === "failed").length;
    const timedOut = entries.filter((entry) => entry.review_status === "timed_out").length;
    const resolvedReviews = followThrough + failed + timedOut;
    return {
      follow_through: followThrough,
      failed,
      timed_out: timedOut,
      resolved_reviews: resolvedReviews,
      follow_through_rate: resolvedReviews ? roundRate(followThrough / resolvedReviews) : null
    };
  }

  function canAdvancePlanState(record, plan) {
    const previousTime = Date.parse(record.latest_plan_updated_at);
    const nextTime = Date.parse(plan.updated_at);
    if (nextTime < previousTime) {
      return true;
    }
    if (record.latest_plan_status === plan.status) {
      return true;
    }
    return record.latest_plan_status === "watching" && plan.status !== "watching";
  }

  function recordMatchesPlanProvenance(record, plan) {
    return record.strategy_version === plan.strategy_version
      && record.input_digest === plan.input_digest;
  }

  function canAdvanceReviewState(record, review) {
    if (!review) {
      return true;
    }
    if (record.latest_review_status === null || record.latest_review_status === review.status) {
      return true;
    }
    return record.latest_review_status === "tracking" && review.status !== "tracking";
  }

  function toInitialWatchingPlan(plan) {
    return normalizePlan({
      ...plan,
      status: "watching",
      updated_at: plan.created_at,
      transition: null
    });
  }

  function normalizePlan(value) {
    return setupPlanEngine?.normalizeSetupPlan(value) || null;
  }

  function normalizePlans(values) {
    return (setupPlanEngine?.normalizeSetupPlans(Array.isArray(values) ? values : []) || [])
      .filter((plan) => plan.status !== "cancelled" && !plan.archived_at);
  }

  function normalizeReview(value) {
    return setupReviewEngine?.normalizeSetupReview(value) || null;
  }

  function normalizeReviews(values) {
    return setupReviewEngine?.normalizeSetupReviews(Array.isArray(values) ? values : []) || [];
  }

  function normalizeSnapshot(value, fallbackCapturedAtMs, fallbackTimeframe = null) {
    if (!isRecord(value)) {
      return null;
    }
    const symbol = normalizeSymbol(value.symbol);
    const timeframe = normalizeTimeframe(value.timeframe || fallbackTimeframe);
    const price = strictPositiveNumber(value.price ?? value.matched_price);
    const capturedInput = value.capturedAt ?? value.captured_at_ms ?? value.captured_at;
    const capturedAtMs = capturedInput === undefined ? fallbackCapturedAtMs : parseTimestampMs(capturedInput);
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

  function toStoredSnapshot(snapshot) {
    if (!snapshot) {
      return null;
    }
    return {
      symbol: snapshot.symbol,
      timeframe: snapshot.timeframe,
      price: snapshot.price,
      captured_at: toIso(snapshot.capturedAtMs),
      ...(snapshot.isBarClosed !== null ? { is_bar_closed: snapshot.isBarClosed } : {}),
      ...(snapshot.barTimestampMs !== null ? { bar_timestamp: toIso(snapshot.barTimestampMs) } : {})
    };
  }

  function toEngineSnapshot(snapshot) {
    if (!snapshot) {
      return null;
    }
    return {
      symbol: snapshot.symbol,
      timeframe: snapshot.timeframe,
      price: snapshot.price,
      capturedAt: snapshot.captured_at,
      ...(snapshot.is_bar_closed !== undefined ? { isBarClosed: snapshot.is_bar_closed } : {}),
      ...(snapshot.bar_timestamp !== undefined ? { barTimestamp: snapshot.bar_timestamp } : {})
    };
  }

  function snapshotMatchesTransition(snapshot, transition) {
    if (transition.price === null || transition.captured_at === null) {
      return snapshot === null;
    }
    return Boolean(snapshot)
      && snapshot.price === transition.price
      && snapshot.capturedAtMs === Date.parse(transition.captured_at);
  }

  function samePlanTransition(left, right) {
    if (!left || !right) {
      return left === right;
    }
    return left.from_status === right.from_status && left.to_status === right.to_status
      && left.occurred_at === right.occurred_at && left.captured_at === right.captured_at
      && left.price === right.price && left.snapshot_source === right.snapshot_source
      && (left.bar_timestamp ?? null) === (right.bar_timestamp ?? null)
      && sameJsonValue(left.condition ?? null, right.condition ?? null);
  }

  function sameReviewTransition(left, right) {
    return Boolean(left && right) && left.event_id === right.event_id && samePlanTransition(left, right);
  }

  function sameReplayPlan(replayed, exported) {
    return replayed.id === exported.id
      && replayed.symbol === exported.symbol
      && replayed.timeframe === exported.timeframe
      && replayed.status === exported.status
      && replayed.source === exported.source
      && replayed.created_at === exported.created_at
      && replayed.updated_at === exported.updated_at
      && replayed.activation_at === exported.activation_at
      && replayed.expires_at === exported.expires_at
      && replayed.evaluation_mode === exported.evaluation_mode
      && replayed.strategy_version === exported.strategy_version
      && replayed.input_digest === exported.input_digest
      && sameJsonValue(replayed.anchor, exported.anchor)
      && sameJsonValue(replayed.thesis, exported.thesis)
      && sameJsonValue(replayed.conditions, exported.conditions)
      && samePlanTransition(replayed.transition, exported.transition);
  }

  function sameReplayReview(replayed, exported) {
    const updatedAtMatches = replayed.status === "tracking" || replayed.updated_at === exported.updated_at;
    return replayed.plan_id === exported.plan_id
      && replayed.symbol === exported.symbol
      && replayed.timeframe === exported.timeframe
      && replayed.direction === exported.direction
      && replayed.status === exported.status
      && replayed.reference_price === exported.reference_price
      && replayed.created_at === exported.created_at
      && updatedAtMatches
      && replayed.expires_at === exported.expires_at
      && sameJsonValue(replayed.observation_target, exported.observation_target)
      && sameJsonValue(replayed.failure_condition, exported.failure_condition)
      && (replayed.transition || exported.transition
        ? sameReviewTransition(replayed.transition, exported.transition)
        : replayed.transition === exported.transition);
  }

  function sameJsonValue(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
  }

  function buildQualityRecordId(planId) {
    return `quality-${planId}`;
  }

  function buildEvidenceId(planId, evidence) {
    const transitionKey = evidence.transition
      ? `${evidence.transition.scope}|${evidence.transition.event_id || ""}|${evidence.transition.to_status}|${evidence.transition.occurred_at}`
      : "none";
    const snapshot = evidence.market_snapshot;
    const seed = [
      planId,
      evidence.stage,
      evidence.plan_status,
      evidence.review_status || "none",
      snapshot?.symbol || "none",
      snapshot?.timeframe || "none",
      snapshot?.price ?? "none",
      snapshot?.captured_at || "none",
      snapshot?.is_bar_closed ?? "none",
      snapshot?.bar_timestamp || "none",
      evidence.evaluated_at,
      transitionKey
    ].join("|");
    return `evidence-${hashText(seed)}`;
  }

  function buildLegacyEvidenceId(planId, evidence) {
    const transitionKey = evidence.transition
      ? `${evidence.transition.scope}|${evidence.transition.event_id || ""}|${evidence.transition.to_status}|${evidence.transition.occurred_at}`
      : "none";
    const snapshot = evidence.market_snapshot;
    if (!snapshot) {
      return null;
    }
    const seed = [
      planId,
      evidence.stage,
      evidence.plan_status,
      evidence.review_status || "none",
      snapshot.symbol,
      snapshot.price,
      snapshot.captured_at,
      evidence.evaluated_at,
      transitionKey
    ].join("|");
    return `evidence-${hashText(seed)}`;
  }

  function dedupeAndLimitEvidence(values) {
    const ordered = [...values].sort(compareEvidenceOldestFirst);
    const seen = new Set();
    const unique = ordered.filter((item) => {
      if (seen.has(item.id)) {
        return false;
      }
      seen.add(item.id);
      return true;
    });
    if (unique.length <= MAX_EVIDENCE_PER_RECORD) {
      return unique;
    }
    const transitions = unique.filter((item) => item.transition !== null);
    const passive = unique.filter((item) => item.transition === null);
    const passiveLimit = Math.max(0, MAX_EVIDENCE_PER_RECORD - transitions.length);
    return [...transitions, ...passive.slice(-passiveLimit)]
      .sort(compareEvidenceOldestFirst)
      .slice(-MAX_EVIDENCE_PER_RECORD);
  }

  function buildCheckpoint(planId, evidence, field, expected, actual, reason) {
    return {
      plan_id: planId,
      evidence_id: evidence.id,
      stage: evidence.stage,
      field,
      expected,
      actual,
      reason
    };
  }

  function replayIssue(planId, evidenceId, code) {
    return { plan_id: planId, evidence_id: evidenceId, code };
  }

  function replayFailure(code) {
    return {
      ok: false,
      scope: REPLAY_SCOPE,
      metrics_replayed: false,
      total_records: 0,
      total_evidence: 0,
      matched: 0,
      mismatches: [],
      errors: [{ plan_id: null, evidence_id: null, code }],
      results: []
    };
  }

  function compareRecordsNewestFirst(left, right) {
    return Date.parse(right.updated_at) - Date.parse(left.updated_at)
      || Date.parse(right.created_at) - Date.parse(left.created_at)
      || right.plan_id.localeCompare(left.plan_id);
  }

  function limitPreservingActiveRecords(values, limit) {
    const active = values.filter((record) => (
      record.latest_plan_status === "watching" || record.latest_review_status === "tracking"
    ));
    if (active.length >= limit) {
      return active;
    }
    const retainedTerminalIds = new Set(
      values
        .filter((record) => record.latest_plan_status !== "watching" && record.latest_review_status !== "tracking")
        .slice(0, limit - active.length)
        .map((record) => record.plan_id)
    );
    return values.filter((record) => (
      record.latest_plan_status === "watching"
      || record.latest_review_status === "tracking"
      || retainedTerminalIds.has(record.plan_id)
    ));
  }

  function compareEvidenceOldestFirst(left, right) {
    return Date.parse(left.recorded_at) - Date.parse(right.recorded_at)
      || Date.parse(left.evaluated_at) - Date.parse(right.evaluated_at)
      || evidenceStageRank(left.stage) - evidenceStageRank(right.stage)
      || left.id.localeCompare(right.id);
  }

  function evidenceStageRank(stage) {
    if (stage === EVIDENCE_STAGE.WATCHING) return 0;
    if (stage === EVIDENCE_STAGE.PLAN_TRANSITION) return 1;
    if (stage === EVIDENCE_STAGE.REVIEW_CREATED) return 2;
    return 3;
  }

  function compareTimeframes(left, right) {
    return timeframeMinutes(left) - timeframeMinutes(right) || left.localeCompare(right);
  }

  function timeframeMinutes(timeframe) {
    if (/^\d+$/.test(timeframe)) return Number(timeframe);
    if (timeframe === "1D") return 24 * 60;
    if (timeframe === "1W") return 7 * 24 * 60;
    return 30 * 24 * 60;
  }

  function normalizeSymbol(value) {
    const symbol = String(value || "").replace(/^[A-Z]+:/i, "").trim().toUpperCase();
    return /^[A-Z0-9._-]{2,16}$/.test(symbol) ? symbol : null;
  }

  function normalizeTimeframe(value) {
    const raw = String(value || "").trim();
    if (/^\d{1,4}$/.test(raw) && Number(raw) > 0) return String(Number(raw));
    const minuteMatch = raw.match(/^(\d{1,4})\s*(?:min|mins|minute|minutes)$/i) || raw.match(/^(\d{1,4})m$/);
    if (minuteMatch && Number(minuteMatch[1]) > 0) return String(Number(minuteMatch[1]));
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

  function normalizeStrategyVersion(value) {
    const version = String(value || "").trim();
    return version && version.length <= 80 && /^[A-Za-z0-9._:-]+$/.test(version) ? version : null;
  }

  function normalizeInputDigest(value) {
    const digest = String(value || "").trim();
    return /^fnv1a32:[a-z0-9]+$/.test(digest) ? digest : null;
  }

  function normalizeQualityId(value) {
    const id = String(value || "").trim();
    return id && id.length <= 160 && /^[A-Za-z0-9._:-]+$/.test(id) ? id : null;
  }

  function normalizeEventId(value) {
    const id = String(value || "").trim();
    return id && id.length <= 192 && /^[A-Za-z0-9._:-]+$/.test(id) ? id : null;
  }

  function strictPositiveNumber(value) {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  }

  function parseTimestampMs(value) {
    if (value instanceof Date) {
      const time = value.getTime();
      return Number.isFinite(time) ? time : null;
    }
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value !== "string" || !value.trim()) return null;
    const time = Date.parse(value);
    return Number.isFinite(time) ? time : null;
  }

  function resolveNow(value) {
    return value === undefined ? Date.now() : parseTimestampMs(value);
  }

  function toIso(value) {
    return new Date(value).toISOString();
  }

  function roundRate(value) {
    return Math.round((value + Number.EPSILON) * 10000) / 10000;
  }

  function hashText(value) {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function resolveSetupPlanEngine() {
    if (globalScope.FinPilotSetupPlanEngine) return globalScope.FinPilotSetupPlanEngine;
    if (typeof module !== "undefined" && module.exports && typeof require === "function") {
      return require("./setup-plan-engine.js");
    }
    return null;
  }

  function resolveSetupReviewEngine() {
    if (globalScope.FinPilotSetupReviewEngine) return globalScope.FinPilotSetupReviewEngine;
    if (typeof module !== "undefined" && module.exports && typeof require === "function") {
      return require("./setup-review-engine.js");
    }
    return null;
  }

  const api = {
    SCHEMA_VERSION,
    EXPORT_FORMAT,
    REPLAY_SCOPE,
    DATASET_ASSESSMENT_SCOPE,
    DATASET_STATUS,
    PROVENANCE_ORIGIN,
    DEFAULT_DATASET_THRESHOLDS,
    MAX_RECORDS,
    FEEDBACK,
    EVIDENCE_STAGE,
    createSetupQualityRecord,
    normalizeSetupQualityRecord,
    normalizeSetupQualityRecords,
    upsertSetupQualityRecord,
    appendSetupEvidence,
    setSetupFeedback,
    buildSetupQualitySummary,
    buildSetupQualityExport,
    assessSetupQualityDataset,
    replaySetupQualityExport
  };

  globalScope.FinPilotSetupQualityEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
