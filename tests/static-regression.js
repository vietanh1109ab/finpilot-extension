const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const mock = JSON.parse(read("mock_data.json"));
const content = read("content.js");
const contentMain = read("content-main.js");
const contentFrame = read("content-frame.js");
const radarEngine = read("radar-engine.js");
const setupPlanEngine = read("setup-plan-engine.js");
const setupReviewEngine = read("setup-review-engine.js");
const setupQualityEngine = read("setup-quality-engine.js");
const signalEngine = read("signal-engine.js");
const candleBattleEngine = read("candle-battle-engine.js");
const candleDataEngine = read("candle-data-engine.js");
const alertPolicy = read("alert-policy.js");
const background = read("background.js");
const styles = read("styles.css");
const optionsHtml = read("options.html");
const optionsJs = read("options.js");
const privacyEngine = read("privacy-engine.js");
const storageBackupEngine = read("storage-backup-engine.js");
const setupPlanLive = read("tests/setup-plan-live.js");
const releaseRunner = read("tools/check-release.ps1");
const secretScanner = read("tools/scan-secrets.ps1");
const batchAudit = read("tools/audit-setup-quality-batches.js");
const allSource = [content, contentMain, contentFrame, radarEngine, setupPlanEngine, setupReviewEngine, setupQualityEngine, alertPolicy, background, optionsJs, privacyEngine, storageBackupEngine, read("integrations/google-apps-script-alert.gs")].join("\n");
const renderShellSource = content.slice(
  content.indexOf("function renderShell()"),
  content.indexOf("function installEventShield()")
);
const showWidgetSource = content.slice(
  content.indexOf("function showWidget("),
  content.indexOf("function toggleWidgetDetails(")
);
const showWidgetHistoryCall = showWidgetSource.slice(showWidgetSource.lastIndexOf("addAnalysisHistory"));
const candleHistoryEvidenceSource = content.slice(
  content.indexOf("function buildCandleBattleHistoryEvidence("),
  content.indexOf("function findFrameByWindow(")
);
const showHistoryItemSource = content.slice(
  content.indexOf("function showAnalysisHistoryItem("),
  content.indexOf("function saveAnswerToHistory(")
);
const renderChatMessageSource = content.slice(
  content.indexOf("function renderChatMessage("),
  content.indexOf("function renderChatToolsHtml(")
);
const failures = [];

function check(condition, message) {
  if (!condition) failures.push(message);
}

check(manifest.version === "0.13.2", "manifest version must be 0.13.2");
check(manifest.content_scripts.some((entry) => entry.js?.includes("signal-engine.js")), "signal engine is not loaded");
check(manifest.content_scripts.some((entry) => entry.js?.includes("candle-battle-engine.js")), "candle battle engine is not loaded");
check(manifest.content_scripts.some((entry) => entry.js?.includes("candle-data-engine.js")), "candle data engine is not loaded");
check(manifest.content_scripts.some((entry) => entry.js?.includes("setup-plan-engine.js")), "setup plan engine is not loaded");
check(manifest.content_scripts.some((entry) => entry.js?.includes("setup-review-engine.js")), "setup review engine is not loaded");
check(manifest.content_scripts.some((entry) => entry.js?.includes("setup-quality-engine.js")), "setup quality engine is not loaded");
check(manifest.content_scripts.some((entry) => entry.js?.includes("replay-arena-engine.js")), "replay arena engine is not loaded");
check(manifest.permissions.includes("alarms"), "alarms permission is missing");
const frameEntry = manifest.content_scripts.find((entry) => entry.js?.includes("content-frame.js"));
const appEntry = manifest.content_scripts.find((entry) => entry.js?.includes("content.js"));
check(frameEntry?.all_frames === true, "small frame bridge must load in all frames");
check(appEntry?.all_frames === false, "engines, UI, and CSS must only load in the top frame");
check(appEntry?.js?.includes("replay-arena-engine.js"), "replay arena engine must load only in the top frame");
check(!frameEntry?.js?.includes("content.js"), "large content UI is still loaded in every frame");
check(
  manifest.host_permissions.includes("https://iboard-api.ssi.com.vn/*"),
  "SSI history API permission is missing"
);
check(manifest.host_permissions.includes("https://api.deepseek.com/*"), "AI API permission is missing");
check(!manifest.host_permissions.includes("https://cafef.vn/*"), "CafeF permission must not be granted by default");
check(
  manifest.optional_host_permissions.includes("https://cafef.vn/*"),
  "CafeF optional permission is missing"
);
check(!/sk-[a-z0-9]{12,}/i.test(allSource), "source contains a hardcoded API key");
check(!content.includes("mock LPB news demo"), "content contains cross-symbol LPB provenance");
check(!read("mock_data.json").includes("example.com"), "mock news contains example.com links");
check(background.includes("FINPILOT_SSI_HISTORY"), "SSI history message handler is missing");
check(contentMain.includes("alignBarsToTimeframe"), "TradingView bars are not aligned to the visible timeframe");
check(contentMain.includes("coordinateBars"), "TradingView click coordinates are not preserved separately");
check(background.includes('CACHE_VERSION = "finpilot-ai-v6"'), "AI cache was not invalidated after experience prompt change");
check(content.includes('timezone: "Asia/Ho_Chi_Minh"'), "AI payload timezone is missing");
check(content.includes("enrichClusterWithCafeFNews"), "cluster analysis does not enrich CafeF news");
check(content.includes("getRelevantNewsForRange(symbol, start.timestamp, end.timestamp)"), "cluster analysis does not attach eligible range news");
check(background.includes('CHAT_CACHE_VERSION = "finpilot-chat-v29"'), "chat cache was not invalidated after experience prompt change");
check(background.includes('CAFEF_NEWS_CACHE_VERSION = "finpilot-cafef-news-v4"'), "CafeF cache was not invalidated after classifier fix");
check(background.includes('return "promotion"'), "CafeF classifier does not reject promotional content");
check(content.includes("promotionalContent"), "AI payload lacks defensive promotional-news filtering");
check(content.includes('meaning: "data_coverage_not_prediction_probability"'), "evidence does not distinguish data coverage from prediction probability");
check(!content.includes('["Độ tin cậy", evidence?.confidence'), "UI still labels data coverage as prediction confidence");
check(renderShellSource.includes("fp-launcher"), "unified FinPilot launcher is missing");
check(!renderShellSource.includes("fp-toolbar"), "legacy toolbar is still rendered");
check(!renderShellSource.includes("fp-chat-fab"), "legacy chat FAB is still rendered");
check(content.includes("fp-chat-menu-toggle"), "compact feature menu is missing");
check(content.includes("renderRadarViewHtml"), "Radar view is missing");
check(content.includes("fp-open-options"), "secure options-page action is missing from the in-page settings view");
check(content.includes('const BUILD_VERSION = "0.13.2"'), "runtime build marker is missing");
check(contentMain.includes("FINPILOT_TV_SIGNAL_REQUEST"), "TradingView signal bridge is missing");
check(signalEngine.includes("buildSignalMarkers"), "historical signal marker engine is missing");
check(candleBattleEngine.includes("analyzeCandle"), "candle battle analysis is missing");
check(candleBattleEngine.includes("analyzeCluster"), "cluster battle analysis is missing");
check(candleDataEngine.includes("mergeMarketSnapshots"), "per-symbol market snapshot merge is missing");
check(candleDataEngine.includes("createTickToCandleAggregator"), "tick-to-candle aggregator is missing");
check(/\bbattle_shift\b/.test(candleBattleEngine), "Candle Battle engine does not expose battle_shift");
check(/\bbattleShift\b/.test(signalEngine), "signal engine does not carry battleShift");
check(content.includes("fp-signal-layer"), "historical signal layer is missing");
check(content.includes("battle_context: context.battleContext || buildCandleBattleContext(context)"), "single-candle AI payload lacks battle context");
check(content.includes("buildClusterBattleContext(clusterBars, historyBars, market)"), "cluster AI payload lacks battle context");
check(/\bevidence\s*(?::|,)/.test(showWidgetHistoryCall), "Candle Battle widget history call does not persist evidence");
check(/\bno_future_data\b/.test(content), "Candle history evidence lacks a no-future audit flag");
check(/\blatest_allowed_timestamp\b/.test(content), "Candle history evidence lacks its latest allowed timestamp");
check(/\bbattle_shift\b/.test(candleHistoryEvidenceSource), "Candle history evidence does not compact battle_shift");
check(/\bbattle_shift\b/.test(showWidgetSource), "Candle Battle widget does not consume battle_shift");
check(
  /battleShiftActionable|fp-battle-shift/.test(showWidgetSource),
  "Candle Battle widget does not expose actionable Battle Shift state for live validation"
);
check(/\bevidence\s*:\s*item\.evidence\b/.test(showHistoryItemSource), "history reopen does not pass saved evidence to chat");
check(/renderEvidenceHtml\s*\(\s*message\.evidence\s*\)/.test(renderChatMessageSource), "chat does not render reopened evidence");
check(content.includes("fp-battle-levels"), "battle confirmation/invalidation UI is missing");
check(content.includes("fp-widget-section-label"), "battle widget section hierarchy is missing");
check(content.includes("Hỏi thuật ngữ, phân tích mã đang mở"), "compact chat welcome copy is missing");
check(content.includes("Sẵn sàng phân tích nến"), "transient launcher readiness hint is missing");
check(content.includes("buildLocalConversationAnswer"), "local conversational fallback is missing");
check(content.includes("function selectLiveMarketSource"), "live market symbol source guard is missing");
check(background.includes("Tách rõ quan sát và suy luận"), "AI prompt does not separate observation and inference");
check(content.includes("renderSettingsViewHtml"), "integrated AI settings view is missing");
check(optionsHtml.includes('id="api-key"') && optionsHtml.includes('id="alert-secret"'), "secure options fields are missing");
check(optionsJs.includes("FINPILOT_AI_TEST"), "options page AI connection test is missing");
check(!optionsJs.includes("FINPILOT_AI_USAGE_GET"), "options page still queries removed AI usage UI");
check(
  !optionsHtml.includes('id="ai-budget-requests"')
    && !optionsHtml.includes('id="ai-budget-tokens"')
    && !optionsHtml.includes('id="ai-budget-save"')
    && !optionsHtml.includes('id="ai-usage-refresh"')
    && !optionsHtml.includes('id="ai-usage-status"'),
  "removed AI budget/usage controls are still in options.html"
);
check(!optionsHtml.includes('id="consent-save"') && !optionsHtml.includes('id="privacy-title"'), "standalone privacy save UI is still in options.html");
check(optionsJs.includes("FINPILOT_ALERT_TEST"), "options page alert connection test is missing");
check(optionsJs.includes("FinPilotRadarEngine.normalizeSettings"), "options page does not normalize Radar settings");
check(optionsJs.includes("chrome.permissions.request"), "optional external origins are not requested from user action");
check(
  optionsHtml.includes('id="consent-ai"')
    && optionsHtml.includes('id="consent-news"')
    && optionsHtml.includes('id="consent-email"')
    && optionsHtml.includes('id="news-status"')
    && optionsHtml.includes('id="backup-title"')
    && optionsHtml.includes('id="data-export"'),
  "integrated privacy consent or backup controls are missing"
);
check(optionsJs.includes('saveConsentScope("ai")') && optionsJs.includes('saveConsentScope("news")') && optionsJs.includes('saveConsentScope("email")'), "consent toggles do not auto-save per scope");
check(background.includes('assertExternalConsent("ai")'), "AI requests do not enforce explicit privacy consent");
check(background.includes('assertExternalConsent("news")'), "news requests do not enforce explicit privacy consent");
check(background.includes('assertExternalConsent("email")'), "email requests do not enforce explicit privacy consent");
check(storageBackupEngine.includes("excludes_secrets: true"), "safe backup does not declare secret exclusion");
check(!content.includes('class="fp-settings-key"'), "API key input is still exposed in the iBoard DOM");
check(!content.includes('class="fp-alert-secret"'), "webhook secret input is still exposed in the iBoard DOM");
check(background.includes("FINPILOT_AI_TEST"), "AI connection test handler is missing");
check(styles.includes("/* Unified FinPilot shell */"), "unified shell styles are missing");
check(styles.includes(".fp-widget-details-toggle"), "compact widget details control is missing");
check(styles.includes("/* Compact chat shell - FinPilot 0.9 */"), "compact 0.9 styles are missing");
check(styles.includes("/* FinPilot 0.9.4: restored classic interface */"), "restored classic interface theme is missing");
check(styles.includes("/* FinPilot 0.12.0: transient readiness hint beside the launcher. */"), "launcher readiness styles are missing");
check(!content.includes("fp-chat-example-copy"), "removed empty-state quick actions are still rendered");
check(content.includes("Hỏi nhanh, giải thích gọn"), "compact chat subtitle is missing");
check(content.includes("fp-scan-expand"), "collapsible scan results are missing");
check(content.includes("buildWatchlistSignalReason"), "scan reason formatter is missing");
check(radarEngine.includes("createRadarController"), "Radar controller is missing");
check(radarEngine.includes("evaluateSymbolBuffer"), "Radar rule engine is missing");
check(radarEngine.includes("classifyMarketSignal"), "Radar signal classifier is missing");
check(setupPlanEngine.includes("createSetupPlan"), "setup plan schema engine is missing");
check(setupPlanEngine.includes("evaluateSetupPlan"), "setup plan evaluator is missing");
check(setupPlanEngine.includes('SCHEMA_VERSION = "finpilot-setup-plan-v2"'), "setup plan v2 schema is missing");
check(setupPlanEngine.includes("SCHEMA_MIGRATION_REGISTRY"), "setup plan migration registry is missing");
check(setupPlanEngine.includes("assessSetupPlanQuota"), "setup plan quota assessment is missing");
check(setupPlanEngine.includes("updateSetupJournal"), "setup decision journal is missing");
check(setupPlanEngine.includes("cancelSetupPlan") && setupPlanEngine.includes("archiveSetupPlan"), "setup cancel/archive lifecycle is missing");
check(setupReviewEngine.includes("createSetupReview"), "Setup Coach review schema is missing");
check(setupReviewEngine.includes("evaluateSetupReview"), "Setup Coach review evaluator is missing");
check(setupReviewEngine.includes("buildSetupScorecard"), "Setup Coach scorecard is missing");
check(setupReviewEngine.includes("metric_provenance"), "Setup review metric provenance is missing");
check(setupQualityEngine.includes("buildSetupQualitySummary"), "Setup Quality summary engine is missing");
check(setupQualityEngine.includes("replaySetupQualityExport"), "Setup Quality replay engine is missing");
check(setupQualityEngine.includes("assessSetupQualityDataset"), "Setup Quality dataset readiness gate is missing");
check(setupQualityEngine.includes('DATA_QUALITY_READY: "data_quality_ready"'), "dataset readiness status contract is missing");
check(content.includes("renderSetupDatasetReadinessHtml"), "Setup Quality readiness UI is missing");
check(content.includes('ARENA_RECORDS_STORAGE_KEY = "finpilotArenaRecords"'), "Arena audit record storage is missing");
check(content.includes("fp-arena-stop-price") && content.includes("fp-arena-target-price"), "Arena stop/target inputs are missing");
check(content.includes("exitReplayArena"), "Arena manual exit flow is missing");
check(content.includes("getReplayRecord"), "Arena deterministic audit record is not persisted");
check(content.includes('SETUP_PLANS_STORAGE_KEY = "finpilotSetupPlans"'), "setup plan local storage is missing");
check(content.includes('SETUP_REVIEWS_STORAGE_KEY = "finpilotSetupReviews"'), "setup review local storage is missing");
check(content.includes('SETUP_QUALITY_STORAGE_KEY = "finpilotSetupQualityRecords"'), "setup quality local storage is missing");
check(content.includes('RADAR_EMAIL_STATUS_STORAGE_KEY = "finpilotAlertEmailStatuses"'), "durable Radar email status storage is missing");
check(content.includes("applyRadarEmailStatuses"), "Radar email status overlay is missing");
check(content.includes("renderSetupPlansViewHtml"), "tracked setup center is missing");
check(content.includes("fp-setup-journal") && content.includes("updateSetupPlanJournal"), "setup journal UI is missing");
check(content.includes("fp-setup-scorecard"), "Setup Coach scorecard UI is missing");
check(content.includes("fp-setup-quality-lab"), "Setup Quality Lab UI is missing");
check(content.includes("fp-setup-feedback"), "Setup Quality feedback controls are missing");
check(content.includes("exportSetupQualityData"), "Setup Quality export action is missing");
check(
  setupPlanLive.includes("resolved.toLowerCase() === resolvedTempRoot.toLowerCase()"),
  "Setup Quality live cleanup can target the C:\\Temp root"
);
check(
  setupPlanLive.includes('FINPILOT_E2E_TEMP_PROFILE === "1"'),
  "Setup Quality live harness is not restricted to a temporary browser profile"
);
check(content.includes("fp-setup-track"), "widget setup tracking action is missing");
check(content.includes("fp-signal-track"), "Battle Beacon setup tracking action is missing");
check(content.includes("onSnapshot: handleRadarSnapshot"), "Radar is not connected to setup plan evaluation");
check(content.includes('evaluationMode: "bar_close"'), "new setup plans do not wait for a closed bar");
check(content.includes("isLatestClosedSignalMarker"), "historical Battle Beacon tracking guard is missing");
check(content.includes("radarSnapshotCount"), "Radar snapshot diagnostics are missing");
check(
  /Could not persist Setup Coach transition[\s\S]{0,160}throw error;/.test(content),
  "Setup Coach persistence failures do not reach Radar for retry"
);
check(content.includes('EXPERIENCE_MODE_STORAGE_KEY = "finpilotExperienceMode"'), "F0/Pro mode persistence is missing");
check(content.includes("FinPilot Pro"), "Pro interface label is missing");
check(content.includes("EXPERIENCE_MODE_CAPABILITIES"), "F0/Pro capability matrix is missing");
check(content.includes('hasExperienceCapability("clusterAnalysis")'), "Pro cluster-analysis gate is missing");
check(content.includes('hasExperienceCapability("predictionScenarios")'), "Pro prediction gate is missing");
check(content.includes('hasExperienceCapability("setupAnalytics")'), "Pro Setup Analytics gate is missing");
check(content.includes('hasExperienceCapability("rawEvidence")'), "Pro evidence gate is missing");
check(background.includes("applyStoredExperienceModeToPayload"), "background does not enforce the stored experience mode");
check(alertPolicy.includes("evaluateEmailEligibility"), "smart email policy is missing");
check(background.includes("queueAlertEmail"), "email coalescing queue is missing");
check(background.includes("FINPILOT_ALERT_SEND"), "alert webhook handler is missing");
check(background.includes("recoverPendingAlertEmails"), "pending alert email recovery is missing");
check(background.includes("SETUP_LIFECYCLE_SWEEP_ALARM"), "background setup lifecycle sweep is missing");
check(background.includes("fetchLatestClosedSetupSnapshot"), "background setup evaluation from SSI history is missing");
check(background.includes("expireSetupPlan(plan, now, null)"), "background expiry still depends on a fabricated price snapshot");
check(background.includes("validateAlertWebhookAcknowledgement"), "strict webhook acknowledgement validation is missing");
check(background.includes("AI_ANALYSIS_CACHE_TTL_MS"), "AI analysis cache TTL is missing");
check(background.includes("aiAnalysisInFlight"), "AI request coalescing is missing");
check(background.includes('ALERT_EMAIL_STATUS_STORAGE_KEY = "finpilotAlertEmailStatuses"'), "background email status outbox is missing");
check(background.includes("FINPILOT_ALERT_TEST"), "alert test handler is missing");
check(!manifest.host_permissions.includes("https://script.google.com/*"), "Google Apps Script must not be granted by default");
check(
  manifest.optional_host_permissions.includes("https://script.google.com/*")
    && manifest.optional_host_permissions.includes("https://script.googleusercontent.com/*"),
  "Google Apps Script optional permissions are missing"
);
check(releaseRunner.includes("*regression.js"), "release runner does not execute regression tests");
check(releaseRunner.includes("scan-secrets.ps1"), "release runner does not scan secrets");
check(secretScanner.includes("OpenAI-style key"), "secret scanner does not cover API keys");
check(batchAudit.includes("cross_export_integrity_v1"), "cross-export Quality Lab audit is missing");
check(batchAudit.includes("duplicate_review_divergence"), "batch audit does not reject regressed review metrics");

const validSentiments = new Set(["panic", "fomo", "neutral"]);
for (const [cacheKey, item] of Object.entries(mock.ai_cache || {})) {
  check(validSentiments.has(item.sentiment), `invalid sentiment at ${cacheKey}`);
}

for (const [symbol, bars] of Object.entries(mock.historical_candles || {})) {
  for (const bar of bars) {
    const numbers = [bar.open, bar.high, bar.low, bar.close, bar.volume];
    check(numbers.every(Number.isFinite), `${symbol} has non-numeric OHLCV`);
    check(bar.high >= Math.max(bar.open, bar.close), `${symbol} high is invalid`);
    check(bar.low <= Math.min(bar.open, bar.close), `${symbol} low is invalid`);
  }
}

if (failures.length) {
  console.error("Static regression failed:");
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log("Static regression passed");
