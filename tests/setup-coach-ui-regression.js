const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const reviewEngine = require("../setup-review-engine.js");
const qualityEngine = require("../setup-quality-engine.js");

const source = fs.readFileSync(path.resolve(__dirname, "..", "content.js"), "utf8");

function extractFunction(name) {
  const match = new RegExp(`\\bfunction\\s+${name}\\s*\\(`).exec(source);
  if (!match) throw new Error(`Missing function ${name}`);
  const start = match.index;
  const bodyStart = source.indexOf("{", start);
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let index = bodyStart; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = null;
      continue;
    }
    if (["'", '"', "`"].includes(character)) {
      quote = character;
      continue;
    }
    if (character === "{") depth += 1;
    if (character === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`Unclosed function ${name}`);
}

const plan = {
  id: "setup-fpt",
  schema_version: "finpilot-setup-plan-v1",
  symbol: "FPT",
  timeframe: "1D",
  status: "confirmed",
  created_at: "2026-07-24T00:00:00.000Z",
  updated_at: "2026-07-24T01:00:00.000Z",
  expires_at: "2026-08-07T00:00:00.000Z",
  source: "widget",
  anchor: { timestamp: "2026-07-23T07:00:00.000Z", open: 100, high: 104, low: 98, close: 102 },
  thesis: {
    battle_state: "buyer_dominant",
    side: "buyers",
    label: "Bên mua tạm chiếm ưu thế",
    observation: "Đóng gần đỉnh nến.",
    interpretation: "Chờ giá xác nhận.",
    confidence: "medium"
  },
  conditions: {
    confirmation: { type: "price_above", price: 104, label: "Giá vượt 104" },
    invalidation: { type: "price_below", price: 101, label: "Giá xuống dưới 101" }
  },
  transition: {
    from_status: "watching",
    to_status: "confirmed",
    occurred_at: "2026-07-24T01:00:00.000Z",
    captured_at: "2026-07-24T01:00:00.000Z",
    price: 104.2,
    condition: { type: "price_above", price: 104, label: "Giá vượt 104" }
  }
};

const review = reviewEngine.createSetupReview(plan, {
  symbol: "FPT",
  timeframe: "1D",
  price: 104.2,
  capturedAt: "2026-07-24T01:00:00.000Z"
}, "2026-07-24T01:00:00.000Z");
assert(review, "Review fixture could not be created");

let qualityRecords = [qualityEngine.createSetupQualityRecord(plan, {
  symbol: "FPT",
  timeframe: "1D",
  price: 104.2,
  capturedAt: "2026-07-24T01:00:00.000Z"
}, "2026-07-24T01:00:00.000Z")].filter(Boolean);
qualityRecords = qualityEngine.upsertSetupQualityRecord(qualityRecords, plan, review, "2026-07-24T01:00:00.000Z");
qualityRecords = qualityEngine.appendSetupEvidence(qualityRecords, {
  plan,
  review,
  stage: "review_created",
  transition: null,
  snapshot: { symbol: "FPT", timeframe: "1D", price: 104.2, capturedAt: "2026-07-24T01:00:00.000Z" }
}, "2026-07-24T01:00:00.000Z");
qualityRecords = qualityEngine.setSetupFeedback(qualityRecords, plan.id, "useful", "2026-07-24T01:01:00.000Z");

const state = {
  setupPlans: [plan],
  setupReviews: [review],
  setupQualityRecords: qualityRecords,
  radarSettings: { enabled: true },
  chatMode: "f0"
};
const names = [
  "renderSetupPlansViewHtml",
  "renderProFeatureGateHtml",
  "renderSetupQualityLabHtml",
  "renderSetupDatasetReadinessHtml",
  "formatSetupDatasetRequirement",
  "renderSetupQualityBreakdownHtml",
  "renderSetupPlanCardHtml",
  "formatSetupReviewCondition",
  "formatSetupPlanTimeframe"
];
const context = vm.createContext({
  state,
  globalThis: {
    FinPilotSetupReviewEngine: reviewEngine,
    FinPilotSetupQualityEngine: qualityEngine
  },
  DEFAULT_TIMEFRAME: "1D",
  escapeHtml: (value) => String(value ?? ""),
  formatDisplayTimeframe: (value) => value,
  formatDate: (value) => value,
  formatTimeOnly: (value) => value,
  formatCandleTimestamp: (value) => value,
  formatPrice: (value) => String(value),
  formatSetupMetricPercent: (value) => `${Number(value).toFixed(2)}%`,
  firstFinite: (...values) => values.find((value) => Number.isFinite(Number(value))) ?? null,
  hasExperienceCapability: (capability) => state.chatMode === "advanced" && capability === "setupAnalytics",
  result: null
});
new vm.Script(`${names.map(extractFunction).join("\n")}\nresult = { ${names.join(", ")} };`).runInContext(context);

const f0Html = context.result.renderSetupPlansViewHtml();
assert(!f0Html.includes("fp-setup-scorecard"), "F0 exposed the Pro setup scorecard");
assert(!f0Html.includes("fp-setup-quality-lab"), "F0 exposed Setup Quality Lab");
assert(!f0Html.includes("fp-setup-quality-export"), "F0 exposed Setup Quality export");
assert(!f0Html.includes("fp-setup-readiness"), "F0 exposed dataset readiness analytics");
assert(f0Html.includes("fp-pro-feature-gate"), "F0 does not explain where Setup Analytics moved");
assert(f0Html.includes("Chuyển sang Pro"), "F0 Setup Analytics gate has no one-click mode switch");
assert(f0Html.includes("fp-setup-feedback fp-active"), "saved Setup Quality feedback is not reflected in the UI");
assert(f0Html.includes("Hữu ích"), "useful feedback action is missing");
assert(f0Html.includes("Setup Coach"), "Setup review card is missing");
assert(!f0Html.includes("fp-setup-review-metrics"), "F0 exposed MFE/MAE review metrics");
assert(!f0Html.includes("Mốc quan sát"), "F0 mode exposed Pro-only review rules");

state.chatMode = "advanced";
const proHtml = context.result.renderSetupPlansViewHtml();
assert(proHtml.includes("fp-setup-scorecard"), "Pro setup scorecard is missing");
assert(proHtml.includes("fp-setup-quality-lab"), "Pro Setup Quality Lab is missing");
assert(proHtml.includes("fp-setup-quality-export"), "Pro Setup Quality export is missing");
assert(proHtml.includes("fp-setup-readiness"), "Pro dataset readiness gate is missing");
assert(proHtml.includes("Đang thu dữ liệu"), "Pro insufficient dataset progress is not disclosed");
assert(proHtml.includes("<strong>--</strong><span>Tiếp diễn sau xác nhận</span>"), "missing quality rates are rendered as zero");
assert(proHtml.includes("fp-setup-review-metrics"), "Pro setup review metrics are missing");
assert(proHtml.includes("Mốc quan sát"), "Pro mode does not expose the observation target");
assert(proHtml.includes("Mất điều kiện"), "Pro mode does not expose the failure condition");
assert(proHtml.includes("Biên thuận lợi TB (MFE)"), "Pro scorecard does not expose average excursions");
assert(proHtml.includes("evidence vòng đời · replay transition"), "Pro mode does not expose lifecycle evidence count");
assert(proHtml.includes("MFE/MAE không được dựng lại"), "Pro mode does not disclose the transition-only replay scope");
assert(proHtml.includes("fp-setup-quality-breakdown"), "Pro mode does not expose quality breakdowns");
assert(proHtml.includes("Theo strategy"), "Pro mode does not expose strategy-version breakdowns");
assert(proHtml.includes("không phải tỷ lệ thắng"), "Pro scorecard safety boundary is missing");

state.setupReviews = [];
const emptyHtml = context.result.renderSetupPlansViewHtml();
assert(!emptyHtml.includes("fp-setup-scorecard"), "Empty review history rendered a misleading scorecard");

console.log("Setup Coach UI regression passed");
