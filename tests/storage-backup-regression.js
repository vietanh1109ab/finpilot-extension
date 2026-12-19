"use strict";

const assert = require("assert");
const engine = require("../storage-backup-engine.js");

const createdAt = "2026-07-29T10:00:00.000Z";
const source = {
  finpilot_ai_api_key: "test-secret-not-exported",
  finpilotExperienceMode: "advanced",
  finpilotWorkbenchV1: { version: 1, snapshots: [{ symbol: "FPT", range: [0, 19] }], sectors: [], practiceRecords: [] },
  finpilotSetupPlans: [{ id: "plan-1" }],
  finpilotSetupReviews: [{ id: "review-1" }],
  finpilotSetupQualityRecords: [{ id: "quality-1" }],
  finpilotAnalysisHistory: [{ id: "analysis-1" }],
  finpilotArenaStats: { plays: 2 },
  finpilotArenaRecords: [{ schema_version: "finpilot-replay-record-v2", symbol: "FPT" }],
  finpilotAiBudgetV1: { daily_request_limit: 40, daily_token_limit: 100000 },
  finpilotAiUsageLedgerV1: { schema_version: "finpilot-ai-usage-v1", day_key: "2026-07-29", totals: { requests: 2 } },
  finpilotAlertUiState: { unread: 2, filters: { symbol: "FPT" } },
  finpilotAlertHistory: [{ event_id: "alert-1" }],
  finpilotAlertEmailStatuses: { "alert-1": { status: "sent" } },
  finpilotAlertSettings: {
    enabled: true,
    emailEnabled: true,
    emailWatchlist: ["FPT"],
    email: "private@example.com",
    webhookUrl: "https://script.google.com/macros/s/demo/exec",
    sharedSecret: "super-secret"
  }
};

const backup = engine.buildBackup(source, { createdAt, extensionVersion: "0.13.2" });
assert.strictEqual(backup.format, engine.FORMAT);
assert.strictEqual(backup.created_at, createdAt);
assert.strictEqual(backup.extension_version, "0.13.2");
assert.strictEqual(backup.data.finpilotSetupPlans.length, 1);
assert.deepStrictEqual(backup.data.finpilotWorkbenchV1, source.finpilotWorkbenchV1, "workspace sessions must be included in safe backup");
assert(engine.TRANSIENT_KEYS.includes("finpilotF0Onboarding"));
assert(engine.TRANSIENT_KEYS.includes("finpilotSsiHistoryCache"));
assert.deepStrictEqual(backup.data.finpilotAlertUiState, { unread: 2, filters: { symbol: "FPT" } });
assert.deepStrictEqual(backup.data.finpilotAiBudgetV1, source.finpilotAiBudgetV1);
assert.deepStrictEqual(backup.data.finpilotAiUsageLedgerV1, source.finpilotAiUsageLedgerV1);
assert(!("finpilot_ai_api_key" in backup.data), "API key leaked into backup");
assert(!("email" in backup.data.finpilotAlertSettings), "email leaked into safe backup");
assert(!("webhookUrl" in backup.data.finpilotAlertSettings), "webhook leaked into safe backup");
assert(!("sharedSecret" in backup.data.finpilotAlertSettings), "webhook secret leaked into safe backup");
assert.strictEqual(backup.data.finpilotAlertSettings.emailEnabled, false);
assert.deepStrictEqual(backup.data.finpilotArenaRecords, source.finpilotArenaRecords);

const restored = engine.buildRestoreEntries(backup, {
  finpilotAlertSettings: {
    email: "existing@example.com",
    webhookUrl: "https://script.google.com/macros/s/existing/exec",
    sharedSecret: "existing-secret"
  }
});
assert.strictEqual(restored.finpilotAlertSettings.email, "existing@example.com");
assert.strictEqual(restored.finpilotAlertSettings.sharedSecret, "existing-secret");
assert.strictEqual(restored.finpilotAlertSettings.emailEnabled, false);

const summary = engine.summarizeBackup(backup);
assert.deepStrictEqual(summary, {
  created_at: createdAt,
  extension_version: "0.13.2",
  setup_plans: 1,
  setup_reviews: 1,
  quality_records: 1,
  analysis_history: 1,
  alerts: 1,
  has_arena_stats: true,
  arena_records: 1,
  keys: 14
});

assert.throws(() => engine.normalizeBackup({ ...backup, data: { ...backup.data, unknownKey: [] } }), /không được phép/);
assert.throws(() => engine.normalizeBackup({ ...backup, data: { ...backup.data, finpilotSetupPlans: {} } }), /không hợp lệ/);
assert.throws(() => engine.normalizeBackup({ ...backup, excludes_secrets: false }), /không đúng định dạng/);

const oversized = {
  ...backup,
  data: {
    ...backup.data,
    finpilotAnalysisHistory: [{ text: "x".repeat(engine.MAX_SERIALIZED_CHARS) }]
  }
};
assert.throws(() => engine.normalizeBackup(oversized), /5 MB/);

console.log("storage backup regression passed");
