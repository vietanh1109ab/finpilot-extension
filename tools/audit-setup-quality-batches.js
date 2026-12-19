"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { isDeepStrictEqual } = require("util");
const planEngine = require("../setup-plan-engine.js");
const qualityEngine = require("../setup-quality-engine.js");
const reviewEngine = require("../setup-review-engine.js");

const LEDGER_FORMAT = "finpilot_setup_quality_batch_ledger";
const LEDGER_SCHEMA_VERSION = 1;

class AuditError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = "AuditError";
    this.code = code;
    this.details = details;
  }
}

function usage() {
  return [
    "Usage:",
    "  node tools/audit-setup-quality-batches.js [options] <export.json> [export.json ...]",
    "",
    "Options:",
    "  --write-ledger <file>   Write a SHA-256 collection ledger after a successful audit.",
    "  --verify-ledger <file>  Verify files against a ledger before reporting success.",
    "                         If no exports are listed, use the files recorded in the ledger.",
    "  --help                  Show this help."
  ].join("\n");
}

function parseArguments(args) {
  const options = {
    inputPaths: [],
    writeLedgerPath: null,
    verifyLedgerPath: null,
    help: false
  };
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === "--help" || value === "-h") {
      options.help = true;
      continue;
    }
    if (value === "--write-ledger" || value === "--verify-ledger") {
      const target = String(args[index + 1] || "").trim();
      if (!target || target.startsWith("--")) {
        throw new AuditError("missing_option_value", `${value} requires a file path`);
      }
      if (value === "--write-ledger") {
        options.writeLedgerPath = target;
      } else {
        options.verifyLedgerPath = target;
      }
      index += 1;
      continue;
    }
    if (value.startsWith("--")) {
      throw new AuditError("unknown_option", `Unknown option: ${value}`);
    }
    options.inputPaths.push(value);
  }
  return options;
}

function auditFiles(inputPaths) {
  if (!Array.isArray(inputPaths) || inputPaths.length === 0) {
    throw new AuditError("missing_input", "At least one setup-quality export is required");
  }
  const resolvedPaths = inputPaths.map((inputPath) => path.resolve(String(inputPath)));
  if (new Set(resolvedPaths.map(normalizePathKey)).size !== resolvedPaths.length) {
    throw new AuditError("duplicate_input_file", "The same export file was provided more than once");
  }

  const batches = resolvedPaths.map(readAndReplayBatch);
  const selected = new Map();
  const decisions = [];
  let duplicateCount = 0;

  batches.forEach((batch) => {
    batch.candidates.forEach((candidate) => {
      const current = selected.get(candidate.record.plan_id);
      if (!current) {
        selected.set(candidate.record.plan_id, candidate);
        return;
      }
      duplicateCount += 1;
      const merged = mergeDuplicate(current, candidate);
      selected.set(candidate.record.plan_id, merged.selected);
      decisions.push(merged.decision);
    });
  });

  const candidates = [...selected.values()].sort((left, right) => (
    left.record.plan_id.localeCompare(right.record.plan_id)
  ));
  const summary = buildAggregateSummary(candidates);
  return {
    ok: true,
    scope: "cross_export_integrity_v1",
    profitability_supported: false,
    batch_count: batches.length,
    input_record_count: batches.reduce((sum, batch) => sum + batch.candidates.length, 0),
    unique_record_count: candidates.length,
    duplicate_count: duplicateCount,
    files: batches.map((batch) => batch.file),
    dedup_decisions: decisions,
    records: candidates.map((candidate) => ({
      plan_id: candidate.record.plan_id,
      selected_file: candidate.batch.file.file,
      updated_at: candidate.record.updated_at,
      evidence_count: candidate.record.evidence.length
    })),
    summary
  };
}

function readAndReplayBatch(resolvedPath) {
  let bytes;
  try {
    bytes = fs.readFileSync(resolvedPath);
  } catch (error) {
    throw new AuditError("read_failed", `Could not read export: ${resolvedPath}`, {
      file: resolvedPath,
      cause: error?.code || "unknown"
    });
  }

  let payload;
  try {
    payload = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw new AuditError("malformed_json", `Malformed JSON export: ${resolvedPath}`, {
      file: resolvedPath
    });
  }

  const replay = qualityEngine.replaySetupQualityExport(payload);
  if (!replay.ok) {
    throw new AuditError("replay_failed", `Replay failed for export: ${resolvedPath}`, {
      file: resolvedPath,
      errors: replay.errors,
      mismatches: replay.mismatches
    });
  }

  const plans = payload.plans.map((value) => planEngine.normalizeSetupPlan(value));
  const reviews = payload.reviews.map((value) => reviewEngine.normalizeSetupReview(value));
  const records = payload.quality_records.map((value) => qualityEngine.normalizeSetupQualityRecord(value));
  if (plans.some((value) => !value) || reviews.some((value) => !value) || records.some((value) => !value)) {
    throw new AuditError("normalization_failed", `Normalized data changed after replay: ${resolvedPath}`, {
      file: resolvedPath
    });
  }

  const planMap = uniqueMap(plans, (plan) => plan.id, "duplicate_plan_id", resolvedPath);
  const reviewMap = uniqueMap(reviews, (review) => review.plan_id, "duplicate_review_plan_id", resolvedPath);
  const candidates = records.map((record) => {
    const plan = planMap.get(record.plan_id);
    const review = reviewMap.get(record.plan_id) || null;
    const candidate = { record, plan, review, batch: null };
    validateCandidateAlignment(candidate, resolvedPath);
    return candidate;
  });
  const batch = {
    file: {
      file: resolvedPath,
      sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.length,
      exported_at: payload.exported_at,
      record_count: records.length,
      review_count: reviews.length,
      replay_matched: replay.matched
    },
    candidates
  };
  candidates.forEach((candidate) => {
    candidate.batch = batch;
  });
  return batch;
}

function uniqueMap(values, keySelector, code, file) {
  const result = new Map();
  values.forEach((value) => {
    const key = keySelector(value);
    if (result.has(key)) {
      throw new AuditError(code, `Duplicate identifier in export: ${key}`, { file, key });
    }
    result.set(key, value);
  });
  return result;
}

function validateCandidateAlignment(candidate, file) {
  const { record, plan, review } = candidate;
  if (!plan || plan.id !== record.plan_id) {
    throw new AuditError("missing_exported_plan", `Record has no matching exported plan: ${record.plan_id}`, {
      file,
      plan_id: record.plan_id
    });
  }
  if (
    plan.status !== record.latest_plan_status
    || plan.updated_at !== record.latest_plan_updated_at
    || plan.strategy_version !== record.strategy_version
    || plan.input_digest !== record.input_digest
  ) {
    throw new AuditError("plan_record_divergence", `Exported plan does not align with record: ${record.plan_id}`, {
      file,
      plan_id: record.plan_id
    });
  }
  if (record.latest_review_status === null) {
    if (review) {
      throw new AuditError("unexpected_exported_review", `Record unexpectedly has an exported review: ${record.plan_id}`, {
        file,
        plan_id: record.plan_id
      });
    }
    return;
  }
  if (
    !review || review.status !== record.latest_review_status
    || review.updated_at !== record.latest_review_updated_at
  ) {
    throw new AuditError("review_record_divergence", `Exported review does not align with record: ${record.plan_id}`, {
      file,
      plan_id: record.plan_id
    });
  }
}

function mergeDuplicate(left, right) {
  const planId = left.record.plan_id;
  if (
    left.record.strategy_version !== right.record.strategy_version
    || left.record.input_digest !== right.record.input_digest
  ) {
    throw duplicateError("duplicate_provenance_divergence", planId, left, right);
  }
  if (
    left.record.symbol !== right.record.symbol
    || left.record.timeframe !== right.record.timeframe
    || left.record.created_at !== right.record.created_at
    || !isDeepStrictEqual(left.record.initial_plan, right.record.initial_plan)
  ) {
    throw duplicateError("duplicate_initial_plan_divergence", planId, left, right);
  }

  const leftTime = Date.parse(left.record.updated_at);
  const rightTime = Date.parse(right.record.updated_at);
  if (leftTime === rightTime) {
    if (
      !isDeepStrictEqual(left.record, right.record)
      || !isDeepStrictEqual(left.plan, right.plan)
      || !isDeepStrictEqual(left.review, right.review)
    ) {
      throw duplicateError("duplicate_same_timestamp_divergence", planId, left, right);
    }
    const selected = compareExportedAt(left, right) >= 0 ? left : right;
    const superseded = selected === left ? right : left;
    return {
      selected,
      decision: dedupDecision(planId, selected, superseded, "identical_duplicate")
    };
  }

  const newer = leftTime > rightTime ? left : right;
  const older = newer === left ? right : left;
  if (!evidenceIsSuperset(newer.record.evidence, older.record.evidence)) {
    throw duplicateError("duplicate_evidence_divergence", planId, older, newer);
  }
  if (!recordStateCanAdvance(older.record, newer.record)) {
    throw duplicateError("duplicate_record_state_divergence", planId, older, newer);
  }
  if (!planCanAdvance(older.plan, newer.plan)) {
    throw duplicateError("duplicate_plan_divergence", planId, older, newer);
  }
  if (!reviewCanAdvance(older.review, newer.review)) {
    throw duplicateError("duplicate_review_divergence", planId, older, newer);
  }
  return {
    selected: newer,
    decision: dedupDecision(planId, newer, older, "newer_superset")
  };
}

function evidenceIsSuperset(newerEvidence, olderEvidence) {
  const newerById = new Map(newerEvidence.map((item) => [item.id, item]));
  return olderEvidence.every((item) => (
    newerById.has(item.id) && isDeepStrictEqual(newerById.get(item.id), item)
  ));
}

function recordStateCanAdvance(older, newer) {
  const planStateAdvances = older.latest_plan_status === newer.latest_plan_status
    || older.latest_plan_status === "watching" && newer.latest_plan_status !== "watching";
  const reviewStateAdvances = older.latest_review_status === newer.latest_review_status
    || older.latest_review_status === null && newer.latest_review_status !== null
    || older.latest_review_status === "tracking"
      && ["follow_through", "failed", "timed_out"].includes(newer.latest_review_status);
  const feedbackAdvances = older.feedback === newer.feedback
    || older.feedback_updated_at === null
    || newer.feedback_updated_at !== null
      && Date.parse(newer.feedback_updated_at) > Date.parse(older.feedback_updated_at);
  return planStateAdvances && reviewStateAdvances && feedbackAdvances
    && Date.parse(newer.latest_plan_updated_at) >= Date.parse(older.latest_plan_updated_at)
    && nullableTimestamp(newer.latest_review_updated_at) >= nullableTimestamp(older.latest_review_updated_at);
}

function planCanAdvance(older, newer) {
  const immutableKeys = [
    "id", "schema_version", "symbol", "timeframe", "created_at", "activation_at", "expires_at",
    "evaluation_mode", "strategy_version", "input_digest", "source", "anchor", "thesis", "conditions"
  ];
  if (!sameSelectedFields(older, newer, immutableKeys) || Date.parse(newer.updated_at) < Date.parse(older.updated_at)) {
    return false;
  }
  if (older.status === newer.status) {
    return isDeepStrictEqual(older, newer);
  }
  return older.status === "watching" && ["confirmed", "invalidated", "expired"].includes(newer.status);
}

function reviewCanAdvance(older, newer) {
  if (!older) {
    return newer === null || newer.status === "tracking"
      || ["follow_through", "failed", "timed_out"].includes(newer.status);
  }
  if (!newer) {
    return false;
  }
  const immutableKeys = [
    "schema_version", "plan_id", "symbol", "timeframe", "direction", "reference_price",
    "observation_target", "failure_condition", "created_at", "expires_at"
  ];
  if (!sameSelectedFields(older, newer, immutableKeys) || Date.parse(newer.updated_at) < Date.parse(older.updated_at)) {
    return false;
  }
  if (!reviewMetricsCanAdvance(older, newer)) {
    return false;
  }
  if (older.status === newer.status) {
    return older.status === "tracking" || isDeepStrictEqual(older, newer);
  }
  return older.status === "tracking" && ["follow_through", "failed", "timed_out"].includes(newer.status);
}

function reviewMetricsCanAdvance(older, newer) {
  const favorableAdvances = older.direction === "buyers"
    ? newer.best_price >= older.best_price
    : newer.best_price <= older.best_price;
  const adverseAdvances = older.direction === "buyers"
    ? newer.worst_price <= older.worst_price
    : newer.worst_price >= older.worst_price;
  if (
    !favorableAdvances || !adverseAdvances
    || newer.mfe_percent < older.mfe_percent
    || newer.mae_percent < older.mae_percent
  ) {
    return false;
  }
  if (!older.metric_provenance || !newer.metric_provenance) {
    return older.metric_provenance === newer.metric_provenance;
  }
  return isDeepStrictEqual(older.metric_provenance.first_snapshot, newer.metric_provenance.first_snapshot)
    && newer.metric_provenance.checkpoint_count >= older.metric_provenance.checkpoint_count;
}

function sameSelectedFields(left, right, keys) {
  return keys.every((key) => isDeepStrictEqual(left[key], right[key]));
}

function duplicateError(code, planId, left, right) {
  return new AuditError(code, `Divergent duplicate setup: ${planId}`, {
    plan_id: planId,
    left_file: left.batch.file.file,
    right_file: right.batch.file.file
  });
}

function dedupDecision(planId, selected, superseded, reason) {
  return {
    plan_id: planId,
    reason,
    selected_file: selected.batch.file.file,
    superseded_file: superseded.batch.file.file,
    selected_updated_at: selected.record.updated_at
  };
}

function compareExportedAt(left, right) {
  return Date.parse(left.batch.file.exported_at) - Date.parse(right.batch.file.exported_at);
}

function nullableTimestamp(value) {
  return value === null ? Number.NEGATIVE_INFINITY : Date.parse(value);
}

function buildAggregateSummary(candidates) {
  const entries = candidates.map((candidate) => ({
    source: candidate.plan.source,
    strategy_version: candidate.record.strategy_version,
    input_digest: candidate.record.input_digest,
    symbol: candidate.record.symbol,
    timeframe: candidate.record.timeframe,
    plan_status: candidate.record.latest_plan_status,
    review_status: candidate.record.latest_review_status,
    feedback: candidate.record.feedback,
    evidence_count: candidate.record.evidence.length
  }));
  const bySymbol = [...new Set(entries.map((entry) => entry.symbol))].sort();
  const byTimeframe = [...new Set(entries.map((entry) => entry.timeframe))].sort(compareTimeframes);
  const bySource = [...new Set(entries.map((entry) => entry.source))].sort();
  const byStrategy = [...new Set(entries.map((entry) => entry.strategy_version))].sort();
  return {
    ...buildSummarySlice(entries),
    by_symbol: bySymbol.map((key) => ({
      key,
      ...buildSummarySlice(entries.filter((entry) => entry.symbol === key))
    })),
    by_timeframe: byTimeframe.map((key) => ({
      key,
      ...buildSummarySlice(entries.filter((entry) => entry.timeframe === key))
    })),
    by_source: bySource.map((key) => ({
      key,
      ...buildSummarySlice(entries.filter((entry) => entry.source === key))
    })),
    by_strategy: byStrategy.map((key) => ({
      key,
      ...buildSummarySlice(entries.filter((entry) => entry.strategy_version === key))
    }))
  };
}

function buildSummarySlice(entries) {
  const resolved = entries.filter((entry) => entry.plan_status !== "watching").length;
  const confirmed = entries.filter((entry) => entry.plan_status === "confirmed").length;
  const followThrough = entries.filter((entry) => entry.review_status === "follow_through").length;
  const failed = entries.filter((entry) => entry.review_status === "failed").length;
  const timedOut = entries.filter((entry) => entry.review_status === "timed_out").length;
  const resolvedReviews = followThrough + failed + timedOut;
  const feedbackCount = entries.filter((entry) => entry.feedback !== null).length;
  const useful = entries.filter((entry) => entry.feedback === "useful").length;
  return {
    total: entries.length,
    watching: entries.filter((entry) => entry.plan_status === "watching").length,
    resolved,
    confirmed,
    invalidated: entries.filter((entry) => entry.plan_status === "invalidated").length,
    expired: entries.filter((entry) => entry.plan_status === "expired").length,
    review_count: entries.filter((entry) => entry.review_status !== null).length,
    tracking: entries.filter((entry) => entry.review_status === "tracking").length,
    follow_through: followThrough,
    failed,
    timed_out: timedOut,
    resolved_reviews: resolvedReviews,
    feedback_count: feedbackCount,
    useful,
    noisy: entries.filter((entry) => entry.feedback === "noisy").length,
    wrong_context: entries.filter((entry) => entry.feedback === "wrong_context").length,
    confirmation_rate: resolved ? roundRate(confirmed / resolved) : null,
    follow_through_rate: resolvedReviews ? roundRate(followThrough / resolvedReviews) : null,
    useful_rate: feedbackCount ? roundRate(useful / feedbackCount) : null,
    evidence_count: entries.reduce((sum, entry) => sum + entry.evidence_count, 0)
  };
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

function roundRate(value) {
  return Math.round(value * 10000) / 10000;
}

function writeLedger(ledgerPath, files) {
  const resolvedLedgerPath = path.resolve(ledgerPath);
  const ledgerDirectory = path.dirname(resolvedLedgerPath);
  const ledger = {
    format: LEDGER_FORMAT,
    schema_version: LEDGER_SCHEMA_VERSION,
    generated_at: new Date().toISOString(),
    files: files.map((file) => ({
      file: toPortablePath(path.relative(ledgerDirectory, file.file) || path.basename(file.file)),
      sha256: file.sha256,
      bytes: file.bytes,
      exported_at: file.exported_at,
      record_count: file.record_count
    }))
  };
  fs.writeFileSync(resolvedLedgerPath, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  return resolvedLedgerPath;
}

function loadLedger(ledgerPath) {
  const resolvedLedgerPath = path.resolve(ledgerPath);
  let ledger;
  try {
    ledger = JSON.parse(fs.readFileSync(resolvedLedgerPath, "utf8"));
  } catch (error) {
    throw new AuditError("invalid_ledger", `Could not read ledger: ${resolvedLedgerPath}`, {
      file: resolvedLedgerPath
    });
  }
  if (
    !ledger || typeof ledger !== "object" || Array.isArray(ledger)
    || ledger.format !== LEDGER_FORMAT || ledger.schema_version !== LEDGER_SCHEMA_VERSION
    || !Number.isFinite(Date.parse(ledger.generated_at)) || !Array.isArray(ledger.files)
    || ledger.files.length === 0
  ) {
    throw new AuditError("invalid_ledger", `Invalid ledger schema: ${resolvedLedgerPath}`, {
      file: resolvedLedgerPath
    });
  }
  const ledgerDirectory = path.dirname(resolvedLedgerPath);
  const files = ledger.files.map((entry) => normalizeLedgerEntry(entry, ledgerDirectory, resolvedLedgerPath));
  if (new Set(files.map((entry) => normalizePathKey(entry.file))).size !== files.length) {
    throw new AuditError("invalid_ledger", `Ledger contains duplicate files: ${resolvedLedgerPath}`, {
      file: resolvedLedgerPath
    });
  }
  return { path: resolvedLedgerPath, files };
}

function normalizeLedgerEntry(entry, ledgerDirectory, ledgerPath) {
  if (
    !entry || typeof entry !== "object" || Array.isArray(entry)
    || typeof entry.file !== "string" || !entry.file.trim()
    || !/^[a-f0-9]{64}$/.test(entry.sha256)
    || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0
    || !Number.isFinite(Date.parse(entry.exported_at))
    || !Number.isSafeInteger(entry.record_count) || entry.record_count < 0
  ) {
    throw new AuditError("invalid_ledger", `Invalid ledger entry: ${ledgerPath}`, {
      file: ledgerPath
    });
  }
  return {
    ...entry,
    file: path.resolve(ledgerDirectory, entry.file)
  };
}

function verifyLedger(ledger, files) {
  const actualByPath = new Map(files.map((file) => [normalizePathKey(file.file), file]));
  if (actualByPath.size !== ledger.files.length) {
    throw new AuditError("ledger_file_set_mismatch", "Audited file set does not match the ledger", {
      ledger: ledger.path
    });
  }
  ledger.files.forEach((expected) => {
    const actual = actualByPath.get(normalizePathKey(expected.file));
    if (!actual) {
      throw new AuditError("ledger_file_set_mismatch", `Ledger file was not audited: ${expected.file}`, {
        ledger: ledger.path,
        file: expected.file
      });
    }
    const fields = ["sha256", "bytes", "exported_at", "record_count"];
    const mismatch = fields.find((field) => actual[field] !== expected[field]);
    if (mismatch) {
      throw new AuditError("ledger_mismatch", `Ledger mismatch for ${expected.file}: ${mismatch}`, {
        ledger: ledger.path,
        file: expected.file,
        field: mismatch,
        expected: expected[mismatch],
        actual: actual[mismatch]
      });
    }
  });
  return ledger.path;
}

function toPortablePath(value) {
  return value.split(path.sep).join("/");
}

function normalizePathKey(value) {
  const resolved = path.resolve(value);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function run(args) {
  const options = parseArguments(args);
  if (options.help) {
    return { help: true };
  }
  const ledger = options.verifyLedgerPath ? loadLedger(options.verifyLedgerPath) : null;
  const inputPaths = options.inputPaths.length > 0
    ? options.inputPaths
    : ledger?.files.map((entry) => entry.file) || [];
  const result = auditFiles(inputPaths);
  const verifiedLedger = ledger ? verifyLedger(ledger, result.files) : null;
  const writtenLedger = options.writeLedgerPath ? writeLedger(options.writeLedgerPath, result.files) : null;
  return {
    ...result,
    ledger: {
      verified: verifiedLedger,
      written: writtenLedger
    }
  };
}

function main() {
  try {
    const result = run(process.argv.slice(2));
    if (result.help) {
      process.stdout.write(`${usage()}\n`);
      return;
    }
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    const failure = {
      ok: false,
      error: {
        code: error instanceof AuditError ? error.code : "unexpected_error",
        message: error?.message || String(error),
        details: error instanceof AuditError ? error.details : null
      }
    };
    process.stdout.write(`${JSON.stringify(failure, null, 2)}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  LEDGER_FORMAT,
  LEDGER_SCHEMA_VERSION,
  AuditError,
  auditFiles,
  buildAggregateSummary,
  loadLedger,
  mergeDuplicate,
  parseArguments,
  run,
  verifyLedger,
  writeLedger
};

if (require.main === module) {
  main();
}
