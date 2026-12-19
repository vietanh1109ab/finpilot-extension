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

const state = {
  activeSymbol: null,
  chatMemory: {},
  chatMode: "f0"
};
const context = vm.createContext({
  state,
  syncActiveSymbolFromPage() {},
  parseChatIntent(query) {
    if (query === "prediction") return { kind: "prediction", symbol: "FPT" };
    if (query === "range") return { kind: "historical_range", symbol: "FPT", range: { label: "tháng 6" } };
    return { kind: "general" };
  },
  escapeHtml: (value) => String(value ?? ""),
  sanitizeChatDisplayText: (value) => String(value ?? ""),
  copyIconHtml: () => "COPY",
  evidenceIconHtml: () => "ICON",
  renderMessageSourceChips: () => "SOURCE",
  renderEvidenceHtml: () => "EVIDENCE",
  formatChatText: (value) => `TEXT:${value}`,
  result: null
});

const names = [
  "normalizeExperienceMode",
  "getExperienceModeCapabilities",
  "hasExperienceCapability",
  "buildModeRestrictionAnswer",
  "renderExperienceModeMatrixHtml",
  "renderChatMessage",
  "answerChatQuery"
];
const capabilityDeclaration = extractConstDeclaration("EXPERIENCE_MODE_CAPABILITIES", "CHART_CLICK_DELAY_MS");
new vm.Script(`${capabilityDeclaration}\n${names.map(extractFunction).join("\n")}\nresult = { ${names.join(", ")} };`).runInContext(context);

(async () => {
  const f0Matrix = context.result.renderExperienceModeMatrixHtml();
  assert(f0Matrix.includes("Thuật ngữ · một nến"), "F0 capability summary is missing");
  assert(f0Matrix.includes("Cụm/khoảng nến"), "Pro capability summary is missing");

  const prediction = await context.result.answerChatQuery("prediction");
  assert.match(prediction.meta, /Chuyển sang Pro/, "F0 prediction was not gated before data access");
  const range = await context.result.answerChatQuery("range");
  assert.match(range.meta, /Chuyển sang Pro/, "F0 range analysis was not gated before data access");

  const message = {
    id: 1,
    role: "assistant",
    text: "Câu trả lời",
    copyReady: true,
    evidence: { source: "test" },
    showEvidence: true
  };
  const f0Message = context.result.renderChatMessage(message);
  assert(!f0Message.includes("fp-chat-evidence"), "F0 exposed the raw evidence control");
  assert(f0Message.includes("TEXT:Câu trả lời"), "F0 hid the readable answer with raw evidence state");

  state.chatMode = "advanced";
  const proMessage = context.result.renderChatMessage(message);
  assert(proMessage.includes("fp-chat-evidence"), "Pro raw evidence control is missing");
  assert(proMessage.includes("EVIDENCE"), "Pro did not render the selected evidence payload");

  console.log("Experience capability regression passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
