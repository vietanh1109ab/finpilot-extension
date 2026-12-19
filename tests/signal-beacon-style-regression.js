const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const styles = fs.readFileSync(path.join(root, "styles.css"), "utf8");
const source = styles.replace(/\/\*[\s\S]*?\*\//g, "");
const failures = [];
const rules = [];
const rulePattern = /([^{}]+)\{([^{}]*)\}/g;

for (const match of source.matchAll(rulePattern)) {
  const selectors = match[1]
    .split(",")
    .map((selector) => selector.trim().replace(/\s+/g, " "))
    .filter((selector) => selector.startsWith("#finpilot-extension-root"));
  if (selectors.length > 0) rules.push({ selectors, body: match[2] });
}

function check(condition, message) {
  if (!condition) failures.push(message);
}

function parseDeclarations(body) {
  const declarations = {};
  for (const entry of body.split(";")) {
    const colon = entry.indexOf(":");
    if (colon === -1) continue;
    const property = entry.slice(0, colon).trim().toLowerCase();
    const value = entry.slice(colon + 1).trim().toLowerCase();
    if (property) declarations[property] = value;
  }
  return declarations;
}

function declarationsForExact(selector) {
  return rules
    .filter((rule) => rule.selectors.includes(selector))
    .reduce((result, rule) => Object.assign(result, parseDeclarations(rule.body)), {});
}

function declarationsForSuffix(suffix) {
  const matchingRules = rules.filter((rule) => rule.selectors.some((selector) => selector.endsWith(suffix)));
  return matchingRules.reduce((result, rule) => Object.assign(result, parseDeclarations(rule.body)), {});
}

function pixels(value) {
  const match = String(value || "").match(/^(-?\d+(?:\.\d+)?)px$/);
  return match ? Number(match[1]) : Number.NaN;
}

function within(value, minimum, maximum) {
  const number = pixels(value);
  return Number.isFinite(number) && number >= minimum && number <= maximum;
}

const markerSelector = "#finpilot-extension-root .fp-signal-marker";
const marker = declarationsForExact(markerSelector);

check(Object.keys(marker).length > 0, "Battle Beacon marker styles are missing.");
check(marker.position === "absolute", "Battle Beacon marker must remain absolutely positioned on the timeline.");
check(within(marker.bottom, 18, 28), "Battle Beacon marker bottom anchor must be between 18px and 28px.");
check(!Object.hasOwn(marker, "top"), "Battle Beacon marker must not use top together with its bottom anchor.");
check(!Object.hasOwn(marker, "inset"), "Battle Beacon marker must not use a full-height inset.");
check(!/(?:100%|100vh)/.test(marker.height || ""), "Battle Beacon marker must not span the chart height.");
check(within(marker.height, 28, 32), "Battle Beacon click target height must be between 28px and 32px.");
check(within(marker.minWidth || marker["min-width"], 28, 32), "Battle Beacon min-width must be between 28px and 32px.");
check(within(marker.maxWidth || marker["max-width"], 28, 32), "Battle Beacon max-width must be between 28px and 32px.");

for (const rule of rules) {
  if (!rule.selectors.some((selector) => selector.includes(".fp-signal-marker"))) continue;
  const declarations = parseDeclarations(rule.body);
  check(
    !(Object.hasOwn(declarations, "top") && Object.hasOwn(declarations, "bottom")),
    `Signal marker rule restores a top-to-bottom fence: ${rule.selectors.join(", ")}`
  );
  check(
    !/(?:100%|100vh)/.test(declarations.height || ""),
    `Signal marker rule restores a full-height visual: ${rule.selectors.join(", ")}`
  );
}

const stem = declarationsForSuffix(".fp-signal-stem");
check(within(stem.height, 10, 18), "Signal stem height must stay between 10px and 18px.");
check(within(stem.width, 1, 3), "Signal stem must remain visually narrow.");

const rail = declarationsForSuffix(".fp-signal-rail");
check(Object.keys(rail).length > 0, "Visible candle rail styles are missing.");
check(rail.position === "absolute", "Signal rail must follow its coordinate-backed marker.");
check(rail["pointer-events"] === "none", "Signal rail must not block TradingView interactions.");
check(within(rail.width, 5, 9), "Signal rail must remain narrow enough to reveal the candle.");
check(rail.height?.includes("--fp-signal-rail-height"), "Signal rail height must be bounded by the chart-sized CSS variable.");
check(!rail.background?.includes("gradient"), "Signal rail must not use a gradient.");

const beacon = declarationsForSuffix(".fp-signal-beacon");
check(Object.keys(beacon).length > 0, "Signal beacon pill styles are missing.");
check(beacon.background && !beacon.background.includes("gradient"), "Signal beacon must use a solid fill.");
check(beacon["border-radius"] !== "50%", "Signal beacon must be a pill/point, not a generic circle.");

const primary = declarationsForSuffix(".fp-signal-marker-primary");
const primaryBeaconRules = rules.filter((rule) => rule.selectors.some(
  (selector) => selector.includes(".fp-signal-marker-primary") && selector.includes(".fp-signal-beacon")
));
check(Object.keys(primary).length > 0, "Primary signal marker emphasis is missing.");
check(primaryBeaconRules.length > 0, "Primary signal beacon needs a dedicated visual treatment.");

const typeColors = [];
const typeFills = [];
for (const type of ["support", "pressure", "contested"]) {
  const declarations = declarationsForSuffix(`.fp-signal-marker-${type}`);
  check(Boolean(declarations["--fp-signal-color"]), `Signal type ${type} is missing its color.`);
  check(Boolean(declarations["--fp-signal-fill"]), `Signal type ${type} is missing its fill.`);
  typeColors.push(declarations["--fp-signal-color"]);
  typeFills.push(declarations["--fp-signal-fill"]);
}
check(new Set(typeColors).size === 3, "Support, pressure, and contested must use three distinct colors.");
check(new Set(typeFills).size === 3, "Support, pressure, and contested must use three distinct fills.");

const legend = declarationsForSuffix(".fp-signal-legend");
const toolbar = declarationsForSuffix(".fp-signal-toolbar");
const toolbarBaseMatch = styles.match(/#finpilot-extension-root \.fp-signal-toolbar\s*\{([^}]*)\}/);
const toolbarBase = parseDeclarations(toolbarBaseMatch?.[1] || "");
const chartToggle = declarationsForSuffix(".fp-signal-chart-toggle");
check(within(legend["font-size"], 7, 10), "Signal legend text must stay compact.");
check(within(toolbarBase.top, -44, -30), "Signal toolbar must sit on the TradingView toolbar row.");
check(toolbarBase["pointer-events"] === "none", "Signal toolbar container must not block TradingView interactions.");
check(chartToggle["pointer-events"] === "auto", "Signal chart toggle must remain clickable while its container is passive.");
check(within(chartToggle.height, 22, 28), "Signal chart toggle height must remain compact.");
check(Boolean(legend["max-width"]), "Signal legend needs a max-width so it cannot cover the chart.");
check(legend.overflow === "hidden", "Signal legend must clip overflow instead of covering the chart.");

const status = declarationsForSuffix(".fp-signal-status");
check(Object.keys(status).length > 0, "Compact .fp-signal-status styles are missing.");
check(within(status["font-size"], 7, 10), "Signal status text must stay compact.");
check(Boolean(status["max-width"]), "Signal status needs a max-width so it cannot cover the chart.");
check(status.overflow === "hidden", "Signal status must clip overflow instead of covering the chart.");

const signalRules = rules.filter((rule) => rule.selectors.some((selector) => selector.includes(".fp-signal-")));
for (const rule of signalRules) {
  const declarations = parseDeclarations(rule.body);
  check(
    !Object.entries(declarations).some(([property, value]) => property.startsWith("animation") && value !== "none"),
    `Signal UI must not use distracting animation: ${rule.selectors.join(", ")}`
  );
  check(
    !Object.values(declarations).some((value) => value.includes("gradient(")),
    `Signal UI must not use gradients: ${rule.selectors.join(", ")}`
  );
}

check(
  styles.includes("@media (prefers-reduced-motion: reduce)")
    && rules.some((rule) => rule.selectors.some((selector) => selector.endsWith(".fp-signal-stem"))
      && parseDeclarations(rule.body).transition === "none"),
  "Signal motion must be disabled for prefers-reduced-motion."
);

if (failures.length > 0) {
  console.error(`Signal beacon style regression failed (${failures.length}):`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log("Signal beacon style regression passed");
