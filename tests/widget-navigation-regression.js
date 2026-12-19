const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const contentSource = fs.readFileSync(path.resolve(__dirname, "..", "content.js"), "utf8");

function extractFunction(name) {
  const match = new RegExp(`\\b(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(contentSource);
  if (!match) throw new Error(`Missing function ${name}`);
  const start = match.index;
  const bodyStart = contentSource.indexOf("{", start);
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = bodyStart; index < contentSource.length; index += 1) {
    const character = contentSource[index];
    const next = contentSource[index + 1];
    if (lineComment) {
      if (character === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (character === "*" && next === "/") {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === "/" && next === "/") {
      lineComment = true;
      index += 1;
      continue;
    }
    if (character === "/" && next === "*") {
      blockComment = true;
      index += 1;
      continue;
    }
    if (["'", '"', "`"].includes(character)) {
      quote = character;
      continue;
    }
    if (character === "{") depth += 1;
    if (character === "}") {
      depth -= 1;
      if (depth === 0) return contentSource.slice(start, index + 1);
    }
  }
  throw new Error(`Unclosed function ${name}`);
}

function compile(names, globals) {
  const source = `${names.map(extractFunction).join("\n")}\nresult = { ${names.join(", ")} };`;
  const context = vm.createContext({ ...globals, result: null });
  new vm.Script(source).runInContext(context);
  return context.result;
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function runAiRaceCase(changeState) {
  const widget = {
    classList: { contains: () => false }
  };
  const current = {
    event: { clientX: 10, clientY: 20 },
    analysis: { symbol: "FPT", sentiment: "neutral" },
    context: { selected: { timestamp: "2026-07-24T00:00:00.000Z" }, timeframe: "1D" },
    news: []
  };
  const state = {
    currentWidget: current,
    widgetAiRequestSeq: 0,
    activeWidgetAiRequestId: null
  };
  const request = deferred();
  const calls = { loading: 0, result: 0, error: 0, position: 0, source: 0 };
  const functions = compile([
    "showAiWidgetPage",
    "beginWidgetAiRequest",
    "invalidateWidgetAiRequest",
    "isActiveWidgetAiRequest"
  ], {
    state,
    DEFAULT_TIMEFRAME: "1D",
    getRoot: () => ({ querySelector: () => widget }),
    renderAiLoadingPage: () => { calls.loading += 1; },
    updateSourceBadge: () => { calls.source += 1; },
    positionWidget: () => { calls.position += 1; },
    buildTradingViewAiPayload: () => ({}),
    sendRuntimeMessage: () => request.promise,
    renderAiResultPage: () => { calls.result += 1; },
    renderAiErrorPage: () => { calls.error += 1; }
  });

  const pending = functions.showAiWidgetPage();
  changeState({ state, functions });
  request.resolve({ ok: true, result: { sentiment: "neutral" } });
  await pending;
  return calls;
}

(async () => {
  const localCurrent = {
    event: {},
    analysis: {},
    context: {},
    news: [],
    iboardContext: {}
  };
  const localCalls = [];
  const local = compile(["showLocalWidgetPage"], {
    state: { currentWidget: localCurrent },
    invalidateWidgetAiRequest: () => localCalls.push("invalidate"),
    showWidget: (...args) => localCalls.push(args)
  });
  local.showLocalWidgetPage();
  assert.strictEqual(localCalls[0], "invalidate", "Back must invalidate the pending AI request");
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(localCalls[1][6])),
    { recordHistory: false },
    "Back must render the local page without adding analysis history"
  );

  const closed = await runAiRaceCase(({ functions }) => functions.invalidateWidgetAiRequest());
  assert.strictEqual(closed.result, 0, "Closed widget accepted a stale AI result");
  assert.strictEqual(closed.error, 0, "Closed widget rendered a stale AI error");
  assert.strictEqual(closed.position, 1, "Closed widget was repositioned after the stale response");

  const replaced = await runAiRaceCase(({ state }) => {
    state.currentWidget = { different: true };
  });
  assert.strictEqual(replaced.result, 0, "A new selection was overwritten by the previous AI result");
  assert.strictEqual(replaced.position, 1, "A new selection was repositioned by the previous response");

  const active = await runAiRaceCase(() => {});
  assert.strictEqual(active.loading, 1, "Active AI request did not render loading state");
  assert.strictEqual(active.result, 1, "Active AI request did not render its result");
  assert.strictEqual(active.error, 0, "Successful AI request rendered an error");
  assert.strictEqual(active.position, 2, "Active AI result was not positioned after rendering");

  console.log("Widget navigation regression passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
