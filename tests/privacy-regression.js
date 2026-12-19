"use strict";

const assert = require("assert");
const engine = require("../privacy-engine.js");

const consent = engine.createConsent({ ai: true, news: false, email: true }, 1000);
assert.strictEqual(consent.schema_version, engine.SCHEMA_VERSION);
assert.strictEqual(consent.updated_at, "1970-01-01T00:00:01.000Z");
assert.strictEqual(engine.hasConsent(consent, "ai"), true);
assert.strictEqual(engine.hasConsent(consent, "news"), false);
assert.strictEqual(engine.hasConsent(consent, "email"), true);
assert.strictEqual(engine.hasConsent(consent, "unknown"), false);

const missing = engine.normalizeConsent(null);
assert.strictEqual(missing.ai, false);
assert.strictEqual(missing.news, false);
assert.strictEqual(missing.email, false);
assert.strictEqual(missing.updated_at, "1970-01-01T00:00:00.000Z");

const legacy = engine.normalizeConsent({ schema_version: "legacy", ai: true, updated_at: new Date().toISOString() });
assert.strictEqual(legacy.ai, false, "unknown consent schemas must fail closed");
assert.throws(() => engine.assertConsent(missing, "ai"), /Extension Options/);
assert.strictEqual(engine.assertConsent(consent, "email"), true);

console.log("privacy regression passed");
