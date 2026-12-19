const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const mainSource = fs.readFileSync(path.join(ROOT, "content-main.js"), "utf8");
const isolatedSource = fs.readFileSync(path.join(ROOT, "content-isolated.js"), "utf8");
const failures = [];

function check(condition, message) {
  if (!condition) failures.push(message);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findMatchingDelimiter(source, openIndex, openCharacter, closeCharacter) {
  let depth = 0;
  let state = "code";
  let escaped = false;

  for (let index = openIndex; index < source.length; index += 1) {
    const character = source[index];
    const nextCharacter = source[index + 1];
    if (state === "line-comment") {
      if (character === "\n" || character === "\r") state = "code";
      continue;
    }
    if (state === "block-comment") {
      if (character === "*" && nextCharacter === "/") {
        state = "code";
        index += 1;
      }
      continue;
    }
    if (state !== "code") {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === state) state = "code";
      continue;
    }
    if (character === "/" && nextCharacter === "/") {
      state = "line-comment";
      index += 1;
      continue;
    }
    if (character === "/" && nextCharacter === "*") {
      state = "block-comment";
      index += 1;
      continue;
    }
    if (character === '"' || character === "'" || character === "`") {
      state = character;
      continue;
    }
    if (character === openCharacter) depth += 1;
    if (character === closeCharacter) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new Error(`Unclosed ${openCharacter}${closeCharacter} in bridge source.`);
}

function skipTrivia(source, startIndex) {
  let index = startIndex;
  while (index < source.length) {
    if (/\s/.test(source[index])) {
      index += 1;
      continue;
    }
    if (source[index] === "/" && source[index + 1] === "/") {
      index = source.indexOf("\n", index + 2);
      return index === -1 ? source.length : skipTrivia(source, index + 1);
    }
    if (source[index] === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2);
      if (end === -1) throw new Error("Unclosed comment before bridge function body.");
      index = end + 2;
      continue;
    }
    return index;
  }
  return index;
}

function extractFunction(source, name) {
  const pattern = new RegExp(`\\bfunction\\s+${escapeRegExp(name)}\\s*\\(`, "g");
  const matches = [...source.matchAll(pattern)];
  if (matches.length !== 1) throw new Error(`Expected one ${name} declaration; found ${matches.length}.`);
  const start = matches[0].index;
  const parametersStart = source.indexOf("(", start);
  const parametersEnd = findMatchingDelimiter(source, parametersStart, "(", ")");
  const bodyStart = skipTrivia(source, parametersEnd + 1);
  if (source[bodyStart] !== "{") throw new Error(`Could not locate ${name} body.`);
  const bodyEnd = findMatchingDelimiter(source, bodyStart, "{", "}");
  return source.slice(start, bodyEnd + 1);
}

function hasFunction(source, name) {
  const pattern = new RegExp(`\\bfunction\\s+${escapeRegExp(name)}\\s*\\(`, "g");
  return [...source.matchAll(pattern)].length === 1;
}

function compileFunctions(source, targetNames) {
  const collected = new Map();
  const requiredConstants = ["MAX_BRIDGE_BARS", "MAX_BRIDGE_CLUSTER_BARS"];
  const constantSources = requiredConstants.map((name) => {
    const match = source.match(new RegExp(`\\bconst\\s+${name}\\s*=\\s*\\d+\\s*;`));
    if (!match) throw new Error(`Missing production constant ${name}.`);
    return match[0];
  });
  function collect(name) {
    if (collected.has(name) || !hasFunction(source, name)) return;
    const functionSource = extractFunction(source, name);
    collected.set(name, functionSource);
    const callPattern = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g;
    for (const match of functionSource.matchAll(callPattern)) collect(match[1]);
  }
  targetNames.forEach(collect);
  for (const name of targetNames) {
    if (!collected.has(name)) throw new Error(`Missing production function ${name}.`);
  }
  return vm.runInNewContext(
    ['"use strict";', ...constantSources, ...collected.values(), `({ ${targetNames.join(", ")} })`].join("\n"),
    {},
    { filename: "content-isolated.js#signal-coordinate-bridge", timeout: 1000 }
  );
}

const mainSignalSource = extractFunction(mainSource, "extractSignalSnapshotAndPost");
check(/\bvisualMapping\s*(?::|,)/.test(mainSignalSource), "MAIN signal response must serialize visualMapping.");
check(
  /schemaVersion\s*:\s*["']finpilot-signal-coordinate-v1["']/.test(mainSource)
    || /schema_version\s*:\s*["']finpilot-signal-coordinate-v1["']/.test(mainSource),
  "MAIN bridge is missing the signal coordinate schema version."
);
check(
  /snapshotId\s*:\s*(?:String\s*\(\s*)?requestId/.test(mainSource)
    || /snapshot_id\s*:\s*(?:String\s*\(\s*)?requestId/.test(mainSource),
  "MAIN visual mapping must bind snapshotId to requestId."
);
check(/requestToken\s*:\s*payload\.requestToken/.test(mainSource), "MAIN response must echo the per-request token.");
check(/pendingRequestTokens\.get\(requestId\)\s*!==\s*requestToken/.test(isolatedSource), "ISOLATED bridge must reject a mismatched request token.");
check(/subscribe\(listener\)/.test(isolatedSource), "ISOLATED bridge must expose a private subscriber channel.");
check(isolatedSource.includes("rootWindow.getComputedStyle(frame)"), "ISOLATED bridge must reject CSS-hidden frame candidates.");

const requestId = "signal-coordinate-bridge-fixture";
const input = {
  requestId,
  symbol: "FPT",
  timeframe: "1D",
  frameUrl: "https://iboard.ssi.com.vn/",
  frameKind: "tradingview-frame",
  extractedAt: "2026-07-15T02:00:00.000Z",
  visibleRange: { firstIndex: 20, lastIndex: 22 },
  chartRect: { left: 20, top: 100, width: 1000, height: 500 },
  bars: [
    { index: 20, timestamp: "2026-07-13T00:00:00.000Z", open: 100, high: 102, low: 99, close: 101, volume: 1000 },
    { index: 21, timestamp: "2026-07-14T00:00:00.000Z", open: 101, high: 103, low: 100, close: 102, volume: 1100 },
    { index: 22, timestamp: "2026-07-15T00:00:00.000Z", open: 102, high: 104, low: 101, close: 103, volume: 1200 }
  ],
  visualMapping: {
    schemaVersion: "finpilot-signal-coordinate-v1",
    snapshotId: requestId,
    plotLeftPx: 80,
    plotWidthPx: 840,
    barSpacingPx: 10,
    positions: [
      { index: 20, timestamp: "2026-07-13T00:00:00.000Z", xPx: 684.8, xRatio: 0.72 },
      { index: 21, timestamp: "2026-07-14T00:00:00.000Z", xPx: 693.2, xRatio: 0.73 },
      { index: 22, timestamp: "2026-07-15T00:00:00.000Z", xPx: 718.4, xRatio: 0.76 }
    ]
  }
};

let formatted = null;
let invalidFormatted = null;
const frameContext = {
  is_top: false,
  depth: 1,
  visible: true,
  rect: { left: 100, top: 80, width: 1100, height: 620 }
};
try {
  const isolatedFunctions = compileFunctions(isolatedSource, [
    "formatSignalPayload",
    "formatSignalVisualMapping",
    "formatBar",
    "normalizeSymbol",
    "strictFiniteNumber"
  ]);
  formatted = isolatedFunctions.formatSignalPayload(input, frameContext);
  invalidFormatted = isolatedFunctions.formatSignalPayload({
    ...input,
    requestId: "invalid-coordinate-bridge-fixture",
    visualMapping: {
      ...input.visualMapping,
      snapshotId: "invalid-coordinate-bridge-fixture",
      positions: [
        ...input.visualMapping.positions,
        { index: 23, timestamp: "2026-07-16T00:00:00.000Z", xPx: Number.NaN, xRatio: 0.77 }
      ]
    }
  });
} catch (error) {
  failures.push(`ISOLATED formatSignalPayload VM failed: ${error.name}: ${error.message}`);
}

const mapping = formatted?.visual_mapping;
check(formatted?.request_id === requestId, "ISOLATED request_id changed during formatting.");
check(formatted?.frame_context?.visible === true, "ISOLATED signal payload must preserve frame visibility context.");
check(formatted?.frame_context?.rect?.left === 100, "ISOLATED signal payload changed the frame offset.");
check(mapping && typeof mapping === "object", "ISOLATED signal payload must output visual_mapping.");
if (mapping && typeof mapping === "object") {
  check(mapping.schema_version === "finpilot-signal-coordinate-v1", "ISOLATED visual_mapping schema is wrong.");
  check(mapping.snapshot_id === formatted.request_id, "visual_mapping.snapshot_id must equal request_id.");
  for (const field of ["plot_left_px", "plot_width_px", "bar_spacing_px"]) {
    check(Number.isFinite(mapping[field]), `visual_mapping.${field} must be finite.`);
  }
  check(Array.isArray(mapping.positions), "visual_mapping.positions must be an array.");
  if (Array.isArray(mapping.positions)) {
    check(mapping.positions.length === 3, `valid coordinate positions changed; received ${mapping.positions.length}.`);
    mapping.positions.forEach((position, index) => {
      check(Number.isInteger(position.index), `positions[${index}].index must be an integer.`);
      check(Boolean(position.timestamp), `positions[${index}].timestamp is missing.`);
      check(Number.isFinite(position.x_px), `positions[${index}].x_px must be finite.`);
      check(Number.isFinite(position.x_ratio), `positions[${index}].x_ratio must be finite.`);
    });
  }
}
check(!JSON.stringify(formatted || {}).includes("NaN"), "Formatted bridge payload contains NaN.");
check(invalidFormatted?.visual_mapping === null, "ISOLATED must reject a visual mapping containing NaN.");
check(!JSON.stringify(invalidFormatted || {}).includes("NaN"), "Rejected bridge payload still contains NaN.");

if (failures.length > 0) {
  console.error(`Signal coordinate bridge regression failed (${failures.length}):`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log("Signal coordinate bridge regression passed");
