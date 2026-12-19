const fs = require("fs");
const path = require("path");
const vm = require("vm");

const CONTENT_PATH = path.resolve(__dirname, "..", "content.js");
const contentSource = fs.readFileSync(CONTENT_PATH, "utf8");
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
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === state) {
        state = "code";
      }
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

  throw new Error(`Unclosed ${openCharacter}${closeCharacter} while extracting content.js.`);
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
      if (index === -1) return source.length;
      continue;
    }
    if (source[index] === "/" && source[index + 1] === "*") {
      const commentEnd = source.indexOf("*/", index + 2);
      if (commentEnd === -1) throw new Error("Unclosed comment before function body.");
      index = commentEnd + 2;
      continue;
    }
    return index;
  }
  return index;
}

function extractFunction(name) {
  const pattern = new RegExp(`\\bfunction\\s+${escapeRegExp(name)}\\s*\\(`, "g");
  const declarations = [...contentSource.matchAll(pattern)];
  if (declarations.length !== 1) {
    throw new Error(`Expected one ${name} declaration; found ${declarations.length}.`);
  }

  const functionStart = declarations[0].index;
  const parametersStart = contentSource.indexOf("(", functionStart);
  const parametersEnd = findMatchingDelimiter(contentSource, parametersStart, "(", ")");
  const bodyStart = skipTrivia(contentSource, parametersEnd + 1);
  if (contentSource[bodyStart] !== "{") {
    throw new Error(`Could not locate ${name} body.`);
  }
  const bodyEnd = findMatchingDelimiter(contentSource, bodyStart, "{", "}");
  return contentSource.slice(functionStart, bodyEnd + 1);
}

function hasFunction(name) {
  const pattern = new RegExp(`\\bfunction\\s+${escapeRegExp(name)}\\s*\\(`, "g");
  return [...contentSource.matchAll(pattern)].length === 1;
}

function findCalledFunctions(functionSource) {
  const calls = new Set();
  const pattern = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g;
  for (const match of functionSource.matchAll(pattern)) {
    calls.add(match[1]);
  }
  return calls;
}

function compileFunctions(targetNames, globals, stubNames = []) {
  const targets = new Set(targetNames);
  const stubs = new Set(stubNames);
  const collected = new Map();

  function collect(name) {
    if (collected.has(name) || (stubs.has(name) && !targets.has(name))) return;
    if (!hasFunction(name)) {
      if (targets.has(name)) throw new Error(`Missing production function ${name}.`);
      return;
    }
    const functionSource = extractFunction(name);
    collected.set(name, functionSource);
    for (const calledName of findCalledFunctions(functionSource)) {
      collect(calledName);
    }
  }

  targetNames.forEach(collect);
  const bundle = [
    '"use strict";',
    ...collected.values(),
    `({ ${targetNames.join(", ")} })`
  ].join("\n");
  return vm.runInNewContext(bundle, globals, {
    filename: `${CONTENT_PATH}#candle-history-evidence-regression`,
    timeout: 1000
  });
}

class FakeClassList {
  constructor() {
    this.values = new Set();
  }

  add(...names) {
    names.forEach((name) => this.values.add(name));
  }

  remove(...names) {
    names.forEach((name) => this.values.delete(name));
  }

  contains(name) {
    return this.values.has(name);
  }

  toggle(name, force) {
    const enabled = force === undefined ? !this.values.has(name) : Boolean(force);
    if (enabled) this.values.add(name);
    else this.values.delete(name);
    return enabled;
  }
}

class FakeElement {
  constructor(tagName = "div") {
    this.tagName = tagName;
    this.dataset = {};
    this.attributes = {};
    this.children = [];
    this.classList = new FakeClassList();
    this.className = "";
    this.textContent = "";
    this._innerHTML = "";
    this._htmlChildCount = 0;
  }

  set innerHTML(value) {
    this._innerHTML = String(value || "");
    this._htmlChildCount = this._innerHTML.trim() ? 1 : 0;
    if (!this._innerHTML) this.children = [];
  }

  get innerHTML() {
    return this._innerHTML;
  }

  get childElementCount() {
    return this.children.length + this._htmlChildCount;
  }

  append(...children) {
    this.children.push(...children);
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }
}

function makeBar(index) {
  const timestamp = new Date(Date.parse("2026-05-01T00:00:00.000Z") + index * 86400000).toISOString();
  const open = 100 + index * 0.1;
  return {
    symbol: "FPT",
    timeframe: "1D",
    timestamp,
    open,
    high: open + 1.2,
    low: open - 0.8,
    close: open + 0.5,
    volume: 1000000 + index * 10000,
    ...(index > 35 ? { future_only: "FUTURE_BAR_MUST_BE_DROPPED" } : {})
  };
}

function buildFixture() {
  const bars = Array.from({ length: 42 }, (_, index) => makeBar(index));
  const selected = bars[35];
  const battle = {
    available: true,
    side: "buyers",
    label: "Bên mua tạm chiếm ưu thế",
    intensity_label: "Khá rõ",
    observation: "Thân nến tăng và đóng cửa gần vùng cao nhất phiên.",
    interpretation: "Lực mua đang giữ lợi thế nhưng vẫn cần nến sau xác nhận.",
    battle_shift: {
      available: true,
      actionable: true,
      status: "counterattack",
      prior_side: "sellers",
      current_side: "buyers",
      lookback_bars: 3,
      prior_streak: 2,
      current_streak: 1,
      confidence: "high",
      label: "Bên mua phản công sau hai nến bên bán giữ lợi thế",
      interpretation: "Ba nến gần nhất cho thấy lợi thế chuyển từ bên bán sang bên mua; đây chưa phải xác nhận đảo chiều."
    },
    evidence: [{ label: "Đóng cửa gần đỉnh" }, { label: "Khối lượng cải thiện" }],
    confirmation: { label: "Đóng cửa vượt 105" },
    invalidation: { label: "Đóng cửa dưới 102" }
  };
  const market = {
    trend_label: "tăng nhẹ",
    ma20: 102,
    ma50: 99,
    rsi14: 58,
    nearest_support: 102,
    nearest_resistance: 105,
    lookback_bars: 36
  };
  return {
    bars,
    selected,
    battle,
    market,
    context: {
      selected,
      timeframe: "1D",
      candles: bars,
      analysisHistory: bars,
      marketContext: market,
      battleContext: battle
    },
    analysis: {
      symbol: "FPT",
      timeframe: "1D",
      timestamp: selected.timestamp,
      source: "tv-memory",
      sentiment: "fomo",
      tam_ly_f0: battle.label,
      nguyen_nhan_3_giay: battle.interpretation,
      tu_khoa_nhan_manh: ["thân nến", "khối lượng"],
      market_context: market,
      battle_context: battle
    },
    iboardContext: {
      capturedAt: "2099-01-01T00:00:00.000Z",
      priceContext: {
        lastPrice: 999,
        totalVolume: 999999999,
        sentinel: "CURRENT_LIVE_CONTEXT_MUST_NOT_PERSIST"
      },
      chartContext: { timeframe: "1D", sentinel: "CURRENT_LIVE_CONTEXT_MUST_NOT_PERSIST" },
      orderBook: {
        bids: [{ price: 998, volume: 999999 }],
        asks: [{ price: 1000, volume: 999999 }]
      },
      tape: [{ side: "buy", price: 999, volume: 999999 }]
    }
  };
}

function runWidgetEvidenceContract() {
  const fixture = buildFixture();
  const widget = new FakeElement("section");
  const historyEntries = [];
  const state = { activeSymbol: "FPT", currentWidget: null, chatMemory: {} };
  const globals = {
    AI_HISTORY_BARS: 180,
    DEFAULT_TIMEFRAME: "1D",
    SENTIMENT_LABELS: { fomo: "FOMO", panic: "Thận trọng", neutral: "Trung tính" },
    state,
    document: { createElement: (tagName) => new FakeElement(tagName) },
    window: { innerWidth: 1280, innerHeight: 720 },
    isActiveAnalysisRequest: () => true,
    getRoot: () => ({ querySelector: (selector) => selector === ".fp-widget" ? widget : null }),
    buildCandleBattleContext: () => fixture.battle,
    buildLevelAlertText: () => "",
    hasLiveContext: () => true,
    firstFinite: (...values) => values.find((value) => Number.isFinite(Number(value))) ?? null,
    formatPrice: (value) => String(value ?? "--"),
    formatCompactNumber: (value) => String(value ?? "--"),
    formatIndicator: (value) => String(value ?? "--"),
    hasChartCandle: () => false,
    hasInvalidNumber: () => false,
    updateSourceBadge: () => {},
    getSourceBadgeLabel: (source) => source,
    buildSourceBadgeDetail: () => "",
    formatDisplayTimeframe: (timeframe) => timeframe,
    formatCandleTimestamp: (timestamp) => timestamp,
    formatDate: (timestamp) => timestamp,
    hasExperienceCapability: () => true,
    escapeHtml: (value) => String(value ?? ""),
    copyIconHtml: () => "copy",
    renderHighlightedText: (element, text) => { element.textContent = String(text || ""); },
    positionWidget: () => {},
    addAnalysisHistory: (entry) => historyEntries.push(entry),
    completeAnalysisRequest: () => {}
  };
  const stubNames = Object.entries(globals)
    .filter(([, value]) => typeof value === "function")
    .map(([name]) => name);
  const { showWidget } = compileFunctions(["showWidget"], globals, stubNames);

  try {
    showWidget(
      { clientX: 400, clientY: 300 },
      fixture.analysis,
      fixture.context,
      [],
      fixture.iboardContext,
      null
    );
  } catch (error) {
    failures.push(`showWidget VM execution failed: ${error.name}: ${error.message}`);
  }

  check(historyEntries.length === 1, `showWidget should add one history entry; received ${historyEntries.length}.`);
  const widgetTitle = widget.children.find((child) => child?.className === "fp-widget-title");
  const widgetReason = widget.children.find((child) => child?.className === "fp-widget-reason");
  check(
    widget.dataset.battleShiftActionable === "true",
    "Actionable Battle Shift must be exposed for live validation."
  );
  check(
    widgetTitle?.textContent === fixture.battle.battle_shift.label,
    "Actionable Battle Shift must replace the widget title."
  );
  check(
    widgetReason?.textContent === fixture.battle.battle_shift.interpretation,
    "Actionable Battle Shift must replace the widget explanation."
  );
  const historyEntry = historyEntries[0] || {};
  check(Boolean(historyEntry.evidence), "showWidget history call must receive evidence.");
  const evidence = historyEntry.evidence;
  if (!evidence || typeof evidence !== "object") {
    return { evidence: null, fixture };
  }

  const input = evidence.model_input;
  check(input && typeof input === "object", "Candle history evidence must contain model_input.");
  if (!input || typeof input !== "object") {
    return { evidence, fixture };
  }

  const selected = input.selected_candle || {};
  for (const field of ["symbol", "timeframe", "timestamp", "open", "high", "low", "close", "volume"]) {
    check(
      selected[field] === fixture.selected[field],
      `selected_candle.${field} should be ${JSON.stringify(fixture.selected[field])}; received ${JSON.stringify(selected[field])}.`
    );
  }

  const localBars = input.local_window;
  const historyBars = input.history_context?.bars;
  check(Array.isArray(localBars) && localBars.length > 0, "Evidence must contain a non-empty local_window.");
  check(Array.isArray(historyBars) && historyBars.length > 0, "Evidence must contain non-empty history_context.bars.");
  const cutoff = Date.parse(fixture.selected.timestamp);
  for (const [label, bars] of [["local_window", localBars], ["history_context.bars", historyBars]]) {
    if (!Array.isArray(bars)) continue;
    bars.forEach((bar, index) => {
      const timestamp = Date.parse(bar?.timestamp);
      check(Number.isFinite(timestamp), `${label}[${index}] has an invalid timestamp.`);
      check(timestamp <= cutoff, `${label}[${index}] exceeds selected-candle cutoff ${fixture.selected.timestamp}.`);
    });
  }

  const audit = input.audit || evidence.audit || {};
  check(audit.no_future_data === true, "Evidence audit.no_future_data must be true.");
  check(
    audit.latest_allowed_timestamp === fixture.selected.timestamp,
    "Evidence audit.latest_allowed_timestamp must equal selected_candle.timestamp."
  );

  const battle = input.battle_context || {};
  check(battle.label === fixture.battle.label, "Evidence must preserve the Candle Battle label.");
  check(battle.observation === fixture.battle.observation, "Evidence must preserve the battle observation.");
  check(
    battle.confirmation?.label === fixture.battle.confirmation.label,
    "Evidence must preserve the battle confirmation."
  );
  check(
    battle.invalidation?.label === fixture.battle.invalidation.label,
    "Evidence must preserve the battle invalidation."
  );
  const battleShift = battle.battle_shift;
  check(battleShift && typeof battleShift === "object", "Evidence must compact and preserve battle_shift.");
  if (battleShift && typeof battleShift === "object") {
    for (const field of [
      "available",
      "actionable",
      "status",
      "prior_side",
      "current_side",
      "lookback_bars",
      "prior_streak",
      "current_streak",
      "confidence",
      "label",
      "interpretation"
    ]) {
      check(
        battleShift[field] === fixture.battle.battle_shift[field],
        `Evidence battle_shift.${field} was not preserved.`
      );
    }
  }

  const serialized = JSON.stringify(evidence);
  const forbiddenKeys = new Set([
    "orderbook",
    "tape",
    "iboardcontext",
    "livecontext",
    "currentlivecontext",
    "pricecontext"
  ]);
  const forbiddenPaths = [];
  const visited = new WeakSet();
  function visit(value, currentPath) {
    if (!value || typeof value !== "object" || visited.has(value)) return;
    visited.add(value);
    for (const [key, child] of Object.entries(value)) {
      const normalizedKey = key.replace(/[_-]/g, "").toLowerCase();
      if (forbiddenKeys.has(normalizedKey)) forbiddenPaths.push(`${currentPath}.${key}`);
      visit(child, `${currentPath}.${key}`);
    }
  }
  visit(evidence, "evidence");
  check(forbiddenPaths.length === 0, `Evidence contains live-only fields: ${forbiddenPaths.join(", ")}.`);
  check(
    !serialized.includes("CURRENT_LIVE_CONTEXT_MUST_NOT_PERSIST"),
    "Evidence leaked the current live-context sentinel."
  );
  check(!serialized.includes("FUTURE_BAR_MUST_BE_DROPPED"), "Evidence retained a future-only fixture bar.");
  const evidenceBytes = Buffer.byteLength(serialized, "utf8");
  check(evidenceBytes < 30 * 1024, `Evidence must stay below 30KB; received ${evidenceBytes} bytes.`);

  return { evidence, fixture };
}

function runHistoryReopenContract(widgetEvidence) {
  const fallbackEvidence = {
    source: "TradingView chart memory",
    model_input: { selected_candle: { symbol: "FPT" } }
  };
  const evidenceToReopen = widgetEvidence || fallbackEvidence;
  const state = {
    analysisHistory: [],
    chatMessages: [],
    historyOpen: true,
    chatView: "history"
  };
  let openedMessage = null;
  let renderedEvidence = null;
  let messageSequence = 0;
  const globals = {
    state,
    saveStoredAnalysisHistory: async () => {},
    renderChatPanel: () => {},
    pushChatMessage: (role, text, meta, options = {}) => {
      openedMessage = { id: `message-${++messageSequence}`, role, text, meta, ...options };
      state.chatMessages.push(openedMessage);
      return openedMessage.id;
    },
    escapeHtml: (value) => String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;"),
    sanitizeChatDisplayText: (value) => String(value || ""),
    copyIconHtml: () => "copy",
    evidenceIconHtml: () => "evidence",
    hasExperienceCapability: () => true,
    renderMessageSourceChips: () => "",
    formatChatText: (value) => String(value || ""),
    isAiEvidence: () => false,
    isSnapshotEvidence: () => false,
    renderEvidenceAttributionHtml: () => "<div>attribution</div>",
    renderPredictionCardsHtml: () => "",
    renderEvidenceSummaryHtml: (evidence) => {
      renderedEvidence = evidence;
      return '<div data-regression="evidence-summary">summary</div>';
    }
  };
  const stubNames = Object.entries(globals)
    .filter(([, value]) => typeof value === "function")
    .map(([name]) => name);
  const functions = compileFunctions(
    ["addAnalysisHistory", "showAnalysisHistoryItem", "renderChatMessage", "renderEvidenceHtml"],
    globals,
    stubNames
  );

  for (let index = 0; index < 7; index += 1) {
    functions.addAnalysisHistory({
      title: `History ${index}`,
      subtitle: "Candle Battle",
      text: `Analysis ${index}`,
      evidence: index === 6 ? evidenceToReopen : { sequence: index },
      source: "candle"
    });
  }

  check(state.analysisHistory.length === 5, `Analysis history cap must be 5; received ${state.analysisHistory.length}.`);
  const newest = state.analysisHistory[0];
  check(newest?.evidence === evidenceToReopen, "Newest history item must preserve its evidence object.");
  functions.showAnalysisHistoryItem({ dataset: { historyId: newest?.id } });
  check(Boolean(openedMessage), "Reopening history must push an assistant message.");
  check(openedMessage?.copyReady === true, "Reopened history message must be copy-ready.");
  check(openedMessage?.evidence === evidenceToReopen, "Reopened history message must receive the saved evidence.");
  check(
    JSON.stringify(openedMessage?.evidence?.model_input?.battle_context?.battle_shift) ===
      JSON.stringify(evidenceToReopen?.model_input?.battle_context?.battle_shift),
    "Reopened history message must preserve compact battle_shift evidence."
  );

  if (!openedMessage) return;
  const answerHtml = functions.renderChatMessage(openedMessage);
  check(answerHtml.includes("Vì sao?"), "Reopened history message must expose the Vì sao? action.");
  openedMessage.showEvidence = true;
  const evidenceHtml = functions.renderChatMessage(openedMessage);
  check(
    evidenceHtml.includes('data-regression="evidence-summary"'),
    "Vì sao? must route reopened evidence through renderEvidenceHtml()."
  );
  check(renderedEvidence === evidenceToReopen, "renderEvidenceHtml must receive the reopened evidence object.");
}

try {
  const { evidence } = runWidgetEvidenceContract();
  runHistoryReopenContract(evidence);
} catch (error) {
  failures.push(`Regression harness failed: ${error.stack || error}`);
}

if (failures.length > 0) {
  console.error(`Candle history evidence regression failed (${failures.length}):`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log("Candle history evidence regression passed");
