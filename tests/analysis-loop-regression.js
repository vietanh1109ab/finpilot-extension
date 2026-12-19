"use strict";

/**
 * Milestone 1 regression — practice journal contract, without a browser.
 *
 * Checks that the workspace journal persists the context needed to reproduce a drill
 * (bars + decision point + provenance), that the UI exposes it as simulation, and that
 * the replay engine never exposes bars past the decision point.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const workspaceJs = fs.readFileSync(path.join(root, "workspace.js"), "utf8");
const workspaceHtml = fs.readFileSync(path.join(root, "workspace.html"), "utf8");
const replayEngine = require("../replay-arena-engine.js");
const backupEngine = require("../storage-backup-engine.js");

function testJournalUiContract() {
  assert.ok(workspaceHtml.includes('id="practice-log"'), "practice log container is missing");
  assert.ok(workspaceHtml.includes('id="practice-detail"'), "practice detail container is missing");
  assert.ok(workspaceHtml.includes('id="export-practice-log"'), "practice export control is missing");
  assert.ok(workspaceHtml.includes("MÔ PHỎNG · KHÔNG PHẢI LỆNH THẬT"), "journal must label itself as simulation");
  assert.ok(workspaceJs.includes("practice-badge"), "journal rows must mark simulation");
  assert.ok(workspaceJs.includes("data-practice-open"), "journal rows must offer a reopen action");
  assert.ok(workspaceJs.includes("data-practice-repeat"), "journal rows must offer a repeat action");
  assert.ok(workspaceJs.includes("data-practice-delete"), "journal rows must offer a delete action");
}

function testJournalRecordContract() {
  assert.ok(workspaceJs.includes("schema_version: 2"), "practice records need a versioned schema");
  for (const field of ["bars: trimPracticeBars", "visible_count", "hidden_after_index", "decision: session.decision", "score: session.score", "provenance: session.provenance"]) {
    assert.ok(workspaceJs.includes(field), `practice record is missing ${field}`);
  }
  assert.ok(workspaceJs.includes("practiceRecords = [record, ...previous].slice(0, 40)"), "practice journal must stay bounded");
  assert.ok(/saved\.practiceRecords[\s\S]{0,240}\.slice\(0, 40\)/.test(workspaceJs), "loaded journal must be capped at 40 entries");
  assert.ok(workspaceJs.includes("practiceRecords: state.practiceRecords.slice(0, 40)"), "persisted journal must be capped at 40 entries");
  assert.ok(workspaceJs.includes("trimPracticeBars") && workspaceJs.includes("slice(0, 120)"), "practice bar context must stay bounded");
  // Old records (pre-schema-2) must not break the list.
  assert.ok(workspaceJs.includes("không lưu bối cảnh nến"), "legacy practice records need a fallback label");
}

function testJournalPersistsThroughWorkbenchKey() {
  assert.ok(backupEngine.DATA_KEYS.includes("finpilotWorkbenchV1"), "workbench storage key must remain backed up");
  const storage = {
    finpilotWorkbenchV1: {
      version: 1,
      snapshots: [],
      sectors: [],
      universe: "",
      practiceRecords: [{ schema_version: 2, id: "practice-test", symbol: "FPT", bars: [], visible_count: 3, decision: {}, score: {} }]
    }
  };
  const backup = backupEngine.buildBackup(storage, { source_commit: "test" });
  assert.strictEqual(backup.data.finpilotWorkbenchV1.practiceRecords.length, 1, "practice records must survive the safe backup");
  const entries = backupEngine.buildRestoreEntries(backup, {});
  assert.ok(entries.finpilotWorkbenchV1.practiceRecords.length === 1, "practice records must restore into the same key");
}

function testReplayNeverExposesFutureBars() {
  const bars = Array.from({ length: 40 }, (_, index) => ({
    timestamp: new Date(Date.UTC(2026, 5, 1 + index)).toISOString(),
    open: 100 + index, high: 102 + index, low: 99 + index, close: 101 + index, volume: 1000 + index
  }));
  const session = replayEngine.createReplaySession({ symbol: "FPT", timeframe: "1D", bars, visibleCount: 30, maxHoldBars: 5 });
  assert.strictEqual(replayEngine.getVisibleBars(session).length, 30, "visible bars must stop at the decision point");
  assert.strictEqual(session.bars.length, 40, "session keeps the hidden future for simulation");

  const skipped = replayEngine.submitDecision(session, { direction: "skip" });
  const score = skipped.score || session.score;
  assert.ok(score && Number.isFinite(score.total), "score must be numeric after a decision");
  const record = JSON.parse(JSON.stringify({
    schema_version: 2,
    bars: session.bars.slice(0, 120),
    visible_count: session.visible_count,
    decision: session.decision,
    score
  }));
  assert.strictEqual(record.bars.length, 40);
  assert.ok(record.visible_count < record.bars.length, "record must document the hidden future");
  assert.strictEqual(record.decision.direction, "skip");
}

function testPracticeLogIsNotMixedWithRealPlans() {
  assert.ok(workspaceJs.includes('message("FINPILOT_SETUP_MUTATE", { plan }'), "real plans must still go through the setup engine");
  assert.ok(!/practiceRecords[\s\S]{0,400}FINPILOT_SETUP_MUTATE/.test(workspaceJs), "practice records must not be written as live setup plans");
  assert.ok(workspaceJs.includes('get(["finpilotSetupPlans", "finpilotSetupReviews"])'), "coach view must read real plans separately");
}

const tests = [
  testJournalUiContract,
  testJournalRecordContract,
  testJournalPersistsThroughWorkbenchKey,
  testReplayNeverExposesFutureBars,
  testPracticeLogIsNotMixedWithRealPlans
];
for (const test of tests) {
  test();
  console.log(`[analysis-loop] ${test.name}: pass`);
}
console.log("Analysis loop regression passed");
