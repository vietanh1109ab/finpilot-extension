const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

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

function extractConstDeclaration(name, nextName) {
  const start = source.indexOf(`const ${name} =`);
  const end = source.indexOf(`const ${nextName} =`, start);
  if (start < 0 || end < 0) throw new Error(`Missing const ${name}`);
  return source.slice(start, end);
}

function createHarness(storedMode = "f0") {
  const classes = new Set();
  const root = {
    dataset: {},
    classList: {
      toggle(name, enabled) {
        if (enabled) classes.add(name);
        else classes.delete(name);
      }
    }
  };
  const state = { chatMode: "f0", chatMessages: [] };
  const writes = [];
  const calls = { render: 0, toast: 0 };
  let rejectWrite = false;
  const context = vm.createContext({
    state,
    EXPERIENCE_MODE_STORAGE_KEY: "finpilotExperienceMode",
    getRoot: () => root,
    renderChatPanel: () => { calls.render += 1; },
    showToast: () => { calls.toast += 1; },
    console,
    chrome: {
      storage: {
        local: {
          get: async () => ({ finpilotExperienceMode: storedMode }),
          set: async (value) => {
            if (rejectWrite) throw new Error("storage unavailable");
            writes.push(value);
          }
        }
      }
    },
    result: null
  });
  const names = [
    "toggleChatMode",
    "loadExperienceMode",
    "normalizeExperienceMode",
    "getExperienceModeCapabilities",
    "hasExperienceCapability",
    "buildModeRestrictionAnswer",
    "applyExperienceMode"
  ];
  const capabilityDeclaration = extractConstDeclaration("EXPERIENCE_MODE_CAPABILITIES", "CHART_CLICK_DELAY_MS");
  new vm.Script(`${capabilityDeclaration}\n${names.map(extractFunction).join("\n")}\nresult = { ${names.join(", ")} };`).runInContext(context);
  return {
    calls,
    classes,
    functions: context.result,
    root,
    state,
    writes,
    rejectNextWrite() { rejectWrite = true; }
  };
}

(async () => {
  const loaded = createHarness("advanced");
  await loaded.functions.loadExperienceMode();
  assert.strictEqual(loaded.state.chatMode, "advanced", "Stored Pro mode was not loaded");
  assert.strictEqual(loaded.root.dataset.experienceMode, "advanced");
  assert(loaded.classes.has("fp-mode-advanced"), "Pro root class is missing");
  assert(!loaded.classes.has("fp-mode-f0"), "F0 class survived in Pro mode");

  await loaded.functions.toggleChatMode({ dataset: { mode: "f0" } });
  assert.strictEqual(loaded.state.chatMode, "f0", "Mode toggle did not update state");
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(loaded.writes.at(-1))),
    { finpilotExperienceMode: "f0" },
    "Mode toggle did not persist the selected value"
  );
  assert(loaded.classes.has("fp-mode-f0"), "F0 root class is missing after toggle");

  const failed = createHarness("f0");
  failed.rejectNextWrite();
  await failed.functions.toggleChatMode({ dataset: { mode: "advanced" } });
  assert.strictEqual(failed.state.chatMode, "f0", "Failed mode persistence did not roll state back");
  assert.strictEqual(failed.calls.toast, 1, "Failed mode persistence did not notify the user");
  assert(failed.classes.has("fp-mode-f0"), "Failed mode persistence left the wrong root class");

  assert.strictEqual(failed.functions.normalizeExperienceMode("pro"), "f0", "Unknown mode must fail closed to F0");
  assert.strictEqual(failed.functions.hasExperienceCapability("clusterAnalysis", "f0"), false, "F0 exposed cluster analysis");
  assert.strictEqual(failed.functions.hasExperienceCapability("predictionScenarios", "f0"), false, "F0 exposed prediction scenarios");
  assert.strictEqual(failed.functions.hasExperienceCapability("setupAnalytics", "advanced"), true, "Pro setup analytics is missing");
  assert.strictEqual(failed.functions.hasExperienceCapability("rawEvidence", "advanced"), true, "Pro evidence is missing");
  assert.strictEqual(failed.functions.hasExperienceCapability("detailedWidget", "f0"), false, "F0 widget opens advanced details");
  assert.strictEqual(failed.functions.hasExperienceCapability("detailedWidget", "advanced"), true, "Pro widget details are missing");
  assert.strictEqual(
    failed.functions.getExperienceModeCapabilities("unknown").label,
    "F0",
    "Unknown capability mode did not fail closed to F0"
  );
  assert.match(
    failed.functions.buildModeRestrictionAnswer("predictionScenarios").meta,
    /Pro/,
    "Prediction restriction does not direct F0 users to Pro"
  );
  console.log("Experience mode regression passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
