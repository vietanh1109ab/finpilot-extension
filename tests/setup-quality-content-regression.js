const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const setupEngine = require("../setup-plan-engine.js");
const reviewEngine = require("../setup-review-engine.js");
const qualityEngine = require("../setup-quality-engine.js");

const source = fs.readFileSync(path.resolve(__dirname, "..", "content.js"), "utf8");

function extractFunction(name) {
  const match = new RegExp(`\\b(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(source);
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

const createdAt = Date.parse("2026-07-24T03:00:00.000Z");
const watchingPlan = setupEngine.createSetupPlan({
  id: "quality-content-fpt",
  source: "widget",
  symbol: "FPT",
  timeframe: "1D",
  selected: {
    symbol: "FPT",
    timeframe: "1D",
    timestamp: "2026-07-23T07:00:00.000Z",
    open: 100,
    high: 104,
    low: 98,
    close: 102
  },
  battle: {
    available: true,
    state: "buyer_dominant",
    side: "buyers",
    label: "Buyers hold the candle",
    observation: "Close near the high.",
    interpretation: "Wait for confirmation.",
    confidence: "medium",
    confirmation: { label: "Price above 104" },
    invalidation: { label: "Price below 101" }
  }
}, createdAt);
assert(watchingPlan, "watching plan fixture is invalid");
const confirmationSnapshot = { symbol: "FPT", timeframe: "1D", price: 104.5, capturedAt: createdAt + 1000 };
const confirmedPlan = setupEngine.evaluateSetupPlan(watchingPlan, confirmationSnapshot, createdAt + 1000).plan;
assert.strictEqual(confirmedPlan.status, "confirmed");
const review = reviewEngine.createSetupReview(confirmedPlan, confirmationSnapshot, createdAt + 1000);
assert(review, "review fixture is invalid");

let qualityRecords = [qualityEngine.createSetupQualityRecord(watchingPlan, {
  symbol: "FPT",
  timeframe: "1D",
  price: watchingPlan.anchor.close,
  capturedAt: watchingPlan.created_at
}, createdAt)].filter(Boolean);
qualityRecords = qualityEngine.appendSetupEvidence(qualityRecords, {
  plan: confirmedPlan,
  review: null,
  snapshot: confirmationSnapshot,
  transition: confirmedPlan.transition,
  stage: "plan_transition"
}, createdAt + 1000);
qualityRecords = qualityEngine.appendSetupEvidence(qualityRecords, {
  plan: confirmedPlan,
  review,
  snapshot: confirmationSnapshot,
  transition: null,
  stage: "review_created"
}, createdAt + 1000);
assert.strictEqual(qualityRecords.length, 1);

const storage = {
  finpilotSetupPlans: [confirmedPlan],
  finpilotSetupReviews: [review],
  finpilotSetupQualityRecords: qualityRecords
};
const state = {
  setupPlans: [confirmedPlan],
  setupReviews: [review],
  setupQualityRecords: qualityRecords
};
let storageMutation = Promise.resolve();
let clickedDownload = null;
let revokedUrl = null;
let createdBlob = null;
class BlobMock {
  constructor(parts, options) {
    this.parts = parts;
    this.options = options;
    createdBlob = this;
  }
}
class FixedDate extends Date {
  constructor(...args) {
    super(args.length ? args[0] : createdAt + 5000);
  }

  static now() {
    return createdAt + 5000;
  }
}
const sandbox = {
  console,
  Date: FixedDate,
  JSON,
  Blob: BlobMock,
  URL: {
    createObjectURL: () => "blob:quality-export",
    revokeObjectURL: (url) => { revokedUrl = url; }
  },
  document: {
    body: { appendChild: () => {} },
    createElement: () => ({
      href: "",
      download: "",
      style: {},
      click() { clickedDownload = this; },
      remove() {}
    })
  },
  window: { setTimeout: (callback) => callback() },
  globalThis: {
    FinPilotSetupPlanEngine: setupEngine,
    FinPilotSetupReviewEngine: reviewEngine,
    FinPilotSetupQualityEngine: qualityEngine
  },
  state,
  SETUP_QUALITY_STORAGE_KEY: "finpilotSetupQualityRecords",
  SETUP_PLANS_STORAGE_KEY: "finpilotSetupPlans",
  SETUP_REVIEWS_STORAGE_KEY: "finpilotSetupReviews",
  MAX_SETUP_QUALITY_RECORDS: 100,
  MAX_SETUP_PLANS: 50,
  MAX_SETUP_REVIEWS: 50,
  queueSetupPlanStorageMutation: (callback) => {
    storageMutation = storageMutation.then(callback);
    return storageMutation;
  },
  sendRuntimeMessage: async (message) => {
    assert.strictEqual(message?.type, "FINPILOT_SETUP_MUTATE");
    const now = Number(message.payload?.now) || FixedDate.now();
    if (message.action === "set_feedback") {
      const planId = String(message.payload?.planId || "");
      const plan = storage.finpilotSetupPlans.find((item) => item.id === planId);
      const storedReview = storage.finpilotSetupReviews.find((item) => item.plan_id === planId) || null;
      storage.finpilotSetupQualityRecords = qualityEngine.upsertSetupQualityRecord(
        storage.finpilotSetupQualityRecords,
        plan,
        storedReview,
        now
      );
      const current = storage.finpilotSetupQualityRecords.find((item) => item.plan_id === planId);
      const selectedFeedback = String(message.payload?.feedback || "");
      const nextFeedback = current?.feedback === selectedFeedback ? null : selectedFeedback;
      storage.finpilotSetupQualityRecords = qualityEngine.setSetupFeedback(
        storage.finpilotSetupQualityRecords,
        planId,
        nextFeedback,
        now
      );
      return {
        ok: true,
        result: {
          plans: storage.finpilotSetupPlans,
          reviews: storage.finpilotSetupReviews,
          qualityRecords: storage.finpilotSetupQualityRecords,
          feedback: nextFeedback
        }
      };
    }
    if (message.action === "cancel_or_archive") {
      const planId = String(message.payload?.planId || "");
      const index = storage.finpilotSetupPlans.findIndex((item) => item.id === planId);
      const result = setupEngine.archiveSetupPlan(storage.finpilotSetupPlans[index], now);
      assert(result?.changed && result.plan, "archive mutation fixture failed");
      storage.finpilotSetupPlans[index] = result.plan;
      storage.finpilotSetupPlans = setupEngine.normalizeSetupPlans(storage.finpilotSetupPlans);
      return {
        ok: true,
        result: {
          plans: storage.finpilotSetupPlans,
          reviews: storage.finpilotSetupReviews,
          qualityRecords: storage.finpilotSetupQualityRecords,
          plan: result.plan
        }
      };
    }
    return { ok: false, error: `unexpected action: ${message.action}` };
  },
  readStoredSetupPlans: async () => setupEngine.normalizeSetupPlans(storage.finpilotSetupPlans),
  readStoredSetupReviews: async () => reviewEngine.normalizeSetupReviews(storage.finpilotSetupReviews),
  readStoredSetupQualityRecords: async () => qualityEngine.normalizeSetupQualityRecords(storage.finpilotSetupQualityRecords),
  chrome: {
    storage: {
      local: {
        async get(keys) {
          return Object.fromEntries(keys.map((key) => [key, JSON.parse(JSON.stringify(storage[key]))]));
        },
        async set(values) {
          Object.assign(storage, JSON.parse(JSON.stringify(values)));
        }
      }
    }
  },
  renderChatPanel: () => {},
  syncSetupTrackingControls: () => {},
  hasExperienceCapability: (capability) => capability === "setupAnalytics",
  showToast: () => {},
  formatSetupPlanTimeframe: (value) => value,
  result: null
};
const names = ["updateSetupQualityFeedback", "exportSetupQualityData", "removeSetupPlan"];
vm.createContext(sandbox);
new vm.Script(`${names.map(extractFunction).join("\n")}\nresult = { ${names.join(", ")} };`).runInContext(sandbox);

(async () => {
  await sandbox.result.updateSetupQualityFeedback(confirmedPlan.id, "useful");
  assert.strictEqual(storage.finpilotSetupQualityRecords[0].feedback, "useful", "feedback was not persisted");
  assert.strictEqual(state.setupQualityRecords[0].feedback, "useful", "feedback state was not synchronized");

  await sandbox.result.updateSetupQualityFeedback(confirmedPlan.id, "useful");
  assert.strictEqual(storage.finpilotSetupQualityRecords[0].feedback, null, "active feedback was not cleared");

  const pendingFeedback = sandbox.result.updateSetupQualityFeedback(confirmedPlan.id, "noisy");
  await sandbox.result.exportSetupQualityData();
  await pendingFeedback;
  assert(clickedDownload, "quality export did not click a download anchor");
  assert(clickedDownload.download.startsWith("finpilot-setup-quality-"), "quality export filename is invalid");
  assert.strictEqual(revokedUrl, "blob:quality-export", "quality export URL was not revoked");
  assert(createdBlob, "quality export did not create a Blob");
  const exported = JSON.parse(createdBlob.parts.join(""));
  assert.strictEqual(exported.format, "finpilot_setup_quality");
  assert.strictEqual(exported.quality_records[0].feedback, "noisy");
  assert.strictEqual(qualityEngine.replaySetupQualityExport(exported).ok, true, "exported quality data could not be replayed");

  await sandbox.result.removeSetupPlan(confirmedPlan.id);
  assert.strictEqual(storage.finpilotSetupPlans.length, 1, "plan history was deleted instead of archived");
  assert(storage.finpilotSetupPlans[0].archived_at, "resolved plan was not archived");
  assert.strictEqual(storage.finpilotSetupReviews.length, 1, "review history was deleted during archive");
  assert.strictEqual(storage.finpilotSetupQualityRecords.length, 1, "quality evidence was deleted during archive");
  console.log("Setup quality content regression passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
