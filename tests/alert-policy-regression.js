const assert = require("assert");
const {
  normalizePolicy,
  evaluateEmailEligibility,
  evaluateRateLimit
} = require("../alert-policy.js");

const settings = normalizePolicy({
  emailMode: "smart",
  emailWatchlist: "FPT, ACB, FPT",
  emailMinVolumeRatio: 3,
  emailMinPriceMovePct: 0.7,
  emailCooldownMinutes: 45,
  emailHourlyLimit: 3,
  emailDailyLimit: 8
});

assert.deepStrictEqual(settings.emailWatchlist, ["FPT", "ACB"]);

const strongAlert = {
  symbol: "FPT",
  triggered_rules: [
    { type: "volume_spike", value: 3.4 },
    { type: "price_move", value: -0.9 }
  ]
};
assert.strictEqual(evaluateEmailEligibility(strongAlert, settings).eligible, true);
assert.strictEqual(evaluateEmailEligibility({ ...strongAlert, symbol: "LPB" }, settings).eligible, false);
assert.strictEqual(evaluateEmailEligibility({
  symbol: "FPT",
  setup_plan_status: "confirmed",
  triggered_rules: []
}, settings).eligible, true, "Setup lifecycle should be eligible in smart mode");
assert.strictEqual(evaluateEmailEligibility({
  ...strongAlert,
  triggered_rules: [{ type: "volume_spike", value: 2.7 }, { type: "price_move", value: 0.9 }]
}, settings).eligible, false);

const now = Date.now();
assert.strictEqual(evaluateRateLimit("FPT", [{ symbol: "FPT", sent_at_ms: now - 60000 }], settings, now).limited, true);
assert.strictEqual(evaluateRateLimit("FPT", [
  { symbol: "ACB", sent_at_ms: now - 1000 },
  { symbol: "LPB", sent_at_ms: now - 2000 },
  { symbol: "SSI", sent_at_ms: now - 3000 }
], settings, now).limited, true);
assert.strictEqual(evaluateRateLimit("FPT", [], settings, now).limited, false);

console.log("Alert policy regression passed");
