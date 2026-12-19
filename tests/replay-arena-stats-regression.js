const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

// The Bar Replay Arena persistent stats layer lives inside the very large
// content.js IIFE, so we extract the three pure-ish functions and run them in a
// vm sandbox with stubbed engine/state/save. This guards streak math, the
// double-count guard, per-symbol aggregation, the recent[] cap, and the storage
// normalization trust boundary — none of which the engine regression covers.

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

// Confirm the streak threshold constant the record logic depends on is present
// and is the value the tests assume; if it changes, this test must change too.
const thresholdMatch = /const\s+ARENA_STREAK_THRESHOLD\s*=\s*(\d+)/.exec(source);
assert(thresholdMatch, "ARENA_STREAK_THRESHOLD constant is missing");
assert.strictEqual(thresholdMatch[1], "60", "streak threshold drifted from 60");

let savedPayload = null;
const sandbox = {
  ARENA_STREAK_THRESHOLD: Number(thresholdMatch[1]),
  console,
  arenaEngine: () => ({ STATUS: { RESOLVED: "resolved" } }),
  saveArenaStats: () => {
    // Mirror the real save trust boundary: persist the normalized snapshot.
    savedPayload = sandbox.normalizeArenaStats(sandbox.state.arena.stats);
  },
  state: { arena: { recorded: false, stats: null } }
};
vm.createContext(sandbox);
vm.runInContext(
  [
    extractFunction("createEmptyArenaStats"),
    extractFunction("normalizeArenaStats"),
    extractFunction("recordArenaResult")
  ].join("\n"),
  sandbox
);

const { createEmptyArenaStats, normalizeArenaStats, recordArenaResult } = sandbox;

function resolvedSession(symbol, total, outcome = "target_hit") {
  return { status: "resolved", symbol, score: { total, outcome } };
}

// --- createEmptyArenaStats shape ------------------------------------------
{
  const empty = createEmptyArenaStats();
  assert.deepStrictEqual(
    Object.keys(empty).sort(),
    ["best_score", "best_streak", "by_symbol", "last_score", "plays", "recent", "streak", "total_score"],
    "empty stats shape drifted"
  );
  assert.strictEqual(empty.plays, 0);
  assert.strictEqual(empty.last_score, null);
  assert.strictEqual(empty.recent.length, 0);
}

// --- streak up then reset at the 60 threshold -----------------------------
{
  sandbox.state.arena = { recorded: false, stats: createEmptyArenaStats() };

  recordArenaResult(resolvedSession("FPT", 70));
  let stats = sandbox.state.arena.stats;
  assert.strictEqual(stats.plays, 1, "first play not counted");
  assert.strictEqual(stats.streak, 1, "score >= 60 should open a streak");
  assert.strictEqual(stats.best_streak, 1, "best_streak should track the streak");
  assert.strictEqual(stats.best_score, 70);
  assert.strictEqual(stats.last_score, 70);

  // A second qualifying play must extend the streak and lift best_streak.
  sandbox.state.arena.recorded = false;
  recordArenaResult(resolvedSession("FPT", 80));
  stats = sandbox.state.arena.stats;
  assert.strictEqual(stats.plays, 2);
  assert.strictEqual(stats.streak, 2, "consecutive qualifying plays should extend the streak");
  assert.strictEqual(stats.best_streak, 2);
  assert.strictEqual(stats.best_score, 80, "best_score should be the high-water mark");

  // A sub-threshold play must reset the current streak but preserve best_streak.
  sandbox.state.arena.recorded = false;
  recordArenaResult(resolvedSession("FPT", 40));
  stats = sandbox.state.arena.stats;
  assert.strictEqual(stats.plays, 3);
  assert.strictEqual(stats.streak, 0, "score < 60 must reset the streak");
  assert.strictEqual(stats.best_streak, 2, "best_streak must survive a reset");
  assert.strictEqual(stats.last_score, 40);
  assert.strictEqual(stats.total_score, 190, "total_score must accumulate every play");
}

// --- double-count guard is idempotent -------------------------------------
{
  sandbox.state.arena = { recorded: false, stats: createEmptyArenaStats() };
  const session = resolvedSession("ACB", 65);

  recordArenaResult(session);
  // Simulate the second RESOLVED entry point (advanceReplayArena after
  // submitArenaDecision already recorded) hitting the SAME session.
  recordArenaResult(session);

  const stats = sandbox.state.arena.stats;
  assert.strictEqual(stats.plays, 1, "guard must prevent double-counting one session");
  assert.strictEqual(stats.streak, 1, "streak must not double-increment");
  assert.strictEqual(stats.by_symbol.ACB.plays, 1, "per-symbol must not double-count");

  // A genuinely new session (flag reset by session start) records again.
  sandbox.state.arena.recorded = false;
  recordArenaResult(resolvedSession("ACB", 90));
  assert.strictEqual(sandbox.state.arena.stats.plays, 2, "new session must record after reset");
}

// --- per-symbol aggregation -----------------------------------------------
{
  sandbox.state.arena = { recorded: false, stats: createEmptyArenaStats() };
  for (const [sym, total] of [["FPT", 50], ["FPT", 80], ["VCB", 70]]) {
    sandbox.state.arena.recorded = false;
    recordArenaResult(resolvedSession(sym, total));
  }
  const stats = sandbox.state.arena.stats;
  assert.strictEqual(stats.by_symbol.FPT.plays, 2);
  assert.strictEqual(stats.by_symbol.FPT.total_score, 130);
  assert.strictEqual(stats.by_symbol.FPT.best_score, 80);
  assert.strictEqual(stats.by_symbol.VCB.plays, 1);
  assert.strictEqual(Object.keys(stats.by_symbol).sort().join(","), "FPT,VCB");
}

// --- recent[] newest-first and capped at 8 --------------------------------
{
  sandbox.state.arena = { recorded: false, stats: createEmptyArenaStats() };
  for (let i = 0; i < 11; i += 1) {
    sandbox.state.arena.recorded = false;
    recordArenaResult(resolvedSession("FPT", 50 + i));
  }
  const stats = sandbox.state.arena.stats;
  assert.strictEqual(stats.recent.length, 8, "recent must be capped at 8");
  assert.strictEqual(stats.recent[0].score, 60, "recent must be newest-first (last play = 50+10)");
  assert.strictEqual(stats.plays, 11, "plays keeps counting past the recent cap");
}

// --- guard rejects non-resolved / invalid scores --------------------------
{
  sandbox.state.arena = { recorded: false, stats: createEmptyArenaStats() };
  recordArenaResult({ status: "in_trade", symbol: "FPT", score: { total: 70 } });
  assert.strictEqual(sandbox.state.arena.stats.plays, 0, "non-resolved session must not record");
  recordArenaResult(resolvedSession("FPT", NaN));
  assert.strictEqual(sandbox.state.arena.stats.plays, 0, "non-finite total must not record");
}

// --- normalizeArenaStats sanitizes hostile stored data --------------------
{
  const dirty = {
    plays: 3.9,
    total_score: "oops",
    best_score: 9999,
    last_score: "x",
    streak: -5,
    best_streak: 2.7,
    by_symbol: {
      FPT: { plays: 2, total_score: 140, best_score: 80 },
      fpt: { plays: 1, total_score: 40, best_score: 40 }, // lowercase -> dropped
      TOOLONG: { plays: 1 }, // 4+ chars -> dropped
      VCB: "not-an-object" // -> dropped
    },
    recent: [
      ...Array.from({ length: 20 }, (_, i) => ({ symbol: "FPT", score: 200 + i, outcome: "x", at: "t" })),
      { symbol: "abc", score: 50 } // invalid symbol -> dropped
    ]
  };
  const clean = normalizeArenaStats(dirty);
  assert.strictEqual(clean.plays, 3, "plays must floor to an integer");
  assert.strictEqual(clean.total_score, 0, "non-numeric total_score must coerce to 0");
  assert.strictEqual(clean.best_score, 100, "best_score must clamp to 100");
  assert.strictEqual(clean.last_score, null, "non-numeric last_score must become null");
  assert.strictEqual(clean.streak, 0, "negative streak must clamp to 0");
  assert.strictEqual(clean.best_streak, 2, "best_streak must floor");
  assert.deepStrictEqual(Object.keys(clean.by_symbol).sort(), ["FPT"], "only valid 3-letter symbols survive");
  assert.strictEqual(clean.recent.length, 8, "recent must be capped at 8 on load");
  assert(clean.recent.every((item) => item.score <= 100), "recent scores must clamp to 100");
  assert(clean.recent.every((item) => /^[A-Z]{3}$/.test(item.symbol)), "recent invalid symbols must be dropped");
}

// --- normalize handles non-object input gracefully ------------------------
{
  for (const bad of [null, undefined, 42, "string", []]) {
    const clean = normalizeArenaStats(bad);
    assert.strictEqual(clean.plays, 0, `normalize(${JSON.stringify(bad)}) must yield empty stats`);
  }
}

// --- save->load round-trip is stable --------------------------------------
{
  sandbox.state.arena = { recorded: false, stats: createEmptyArenaStats() };
  sandbox.state.arena.recorded = false;
  recordArenaResult(resolvedSession("FPT", 75));
  assert(savedPayload, "saveArenaStats stub should have captured a payload");
  const reloaded = normalizeArenaStats(savedPayload);
  assert.strictEqual(reloaded.plays, 1, "round-trip must preserve plays");
  assert.strictEqual(reloaded.best_score, 75, "round-trip must preserve best_score");
  assert.strictEqual(reloaded.streak, 1, "round-trip must preserve streak");
  const reloadedTwice = normalizeArenaStats(reloaded);
  assert.deepStrictEqual(reloadedTwice, reloaded, "normalize must be idempotent");
}

console.log("replay-arena-stats-regression: all assertions passed");
