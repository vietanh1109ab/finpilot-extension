const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(path.resolve(__dirname, "..", "content.js"), "utf8");
const frameSource = fs.readFileSync(path.resolve(__dirname, "..", "content-frame.js"), "utf8");
const heatmapSource = source.slice(
  source.indexOf("function renderSignalHeatmap("),
  source.indexOf("function showSignalHeatmapStatus(")
);
const failures = [];

function check(condition, message) {
  if (!condition) failures.push(message);
}

check(/buildSignalMarkers\([^\n]+maxMarkers:\s*3/.test(source), "content must request at most three signal markers");
check(source.includes("fp-signal-beacon"), "Battle Beacon markup is missing");
check(source.includes("fp-signal-rail"), "visible candle rail markup is missing");
check(source.includes("fp-signal-marker-primary"), "primary beacon class is missing");
check(source.includes("fp-signal-rank"), "beacon priority label is missing");
check(source.includes("fp-signal-marker-wrap"), "Battle Beacon wrapper is missing");
check(source.includes("fp-signal-track"), "Battle Beacon setup tracking action is missing");
check(
  heatmapSource.indexOf("fp-signal-track") > heatmapSource.indexOf("</button>", heatmapSource.indexOf("fp-signal-marker fp-signal-marker-")),
  "setup tracking button must not be nested inside the marker button"
);
check(source.includes("fp-signal-chart-toggle"), "chart toolbar ON/OFF control is missing");
check(source.includes("signalHost !== null"), "signal controls do not fall back when modal-scoped chart geometry fails");
check(source.includes("positionSignalHeatmapLayer(signalHost)"), "signal control fallback does not re-evaluate chart geometry");
check(source.includes("hostOverride === undefined ? resolveDockHost() : hostOverride"), "document-wide signal geometry fallback is not explicit");
check(source.includes("1 xem trước"), "priority guidance is missing from the active legend");
check(!source.includes('class="fp-chat-menu-item fp-signal-toggle'), "signal toggle must not remain hidden in the chat menu");
check(source.includes("Chưa đủ dữ liệu để đánh dấu"), "insufficient-data state is missing");
check(source.includes("Chưa có tín hiệu đủ rõ"), "no-signal state is missing");
check(source.includes("Đang đổi khung biểu đồ"), "timeframe transition state is missing");
check(source.includes("isSignalChartControlInteraction"), "chart control invalidation is missing");
check(source.includes('document.addEventListener("pointerdown", refreshAfterChartControl, true)'), "timeframe invalidation is not wired early");
check(frameSource.includes('type: "chart-control"'), "iframe chart controls are not forwarded to the top page");
check(source.includes('message.type === "chart-control"'), "top page does not handle iframe chart-control messages");
check(frameSource.includes('type: "chart-geometry-change"'), "iframe zoom/pan geometry changes are not forwarded");
check(source.includes('message.type === "chart-geometry-change"'), "top page does not invalidate signals after iframe geometry changes");
check(source.includes("signalRequestInFlight"), "signal snapshots are not guarded by an in-flight request");
check(source.includes("finishSignalSnapshotRequest"), "signal snapshot response collection is missing");
check(source.includes("scoreSignalFrameCandidate"), "multi-frame signal responses are not ranked");
check(source.includes("releaseRequest?.(requestId)"), "completed signal requests do not release bridge credentials");
check(source.includes("payload.bars.length < 21"), "content minimum bars must match signal lookback + selected bar");
check(source.includes("payload?.frame_context?.visible === false"), "hidden frame snapshots must be rejected");
check(source.includes("isCompactSignalChartControlTarget"), "shared compact chart-control detector is missing");
check(frameSource.includes("isCompactSignalChartControlTarget"), "small iframe bridge is missing chart-control detection");
check(source.includes("isLatestClosedSignalMarker"), "historical Battle Beacon tracking guard is missing");
check(source.includes('evaluationMode: "bar_close"'), "new setup plans are not configured for closed-bar evaluation");
check(!source.includes("Đang bật · tối đa 5 vùng"), "legacy five-zone menu copy is still present");
check(source.includes("positionWidgetNearSignalMarker"), "widget does not avoid the selected beacon");

try {
  const start = source.indexOf("function resolveSignalSnapshotRect(");
  const end = source.indexOf("\n  function renderSignalHeatmap(", start);
  const sandbox = {
    window: { innerWidth: 1440, innerHeight: 900 },
    resolveSignalSnapshotRect: null
  };
  vm.createContext(sandbox);
  vm.runInContext(`${source.slice(start, end)}\nthis.resolveSignalSnapshotRect = resolveSignalSnapshotRect;`, sandbox);
  const fallbackRect = { left: 200, top: 120, width: 900, height: 520 };
  const validPayload = {
    visual_mapping: { plot_left_px: 30, plot_width_px: 900 },
    chart_rect: { left: 20, top: 40, height: 500 },
    frame_context: {
      is_top: false,
      visible: true,
      rect: { left: 100, top: 80, width: 1100, height: 620 }
    }
  };
  const validRect = sandbox.resolveSignalSnapshotRect(validPayload, fallbackRect);
  check(validRect.left === 150 && validRect.top === 120, "snapshot rect did not preserve frame/chart offsets");
  check(validRect.width === 900 && validRect.height === 500, "snapshot rect changed the serialized plot size");

  const offscreenPayload = {
    ...validPayload,
    frame_context: {
      ...validPayload.frame_context,
      rect: { ...validPayload.frame_context.rect, left: 1500 }
    }
  };
  check(
    sandbox.resolveSignalSnapshotRect(offscreenPayload, fallbackRect) === fallbackRect,
    "offscreen snapshot rect must fall back to live DOM geometry"
  );
} catch (error) {
  failures.push(`could not execute snapshot rect regression: ${error.message}`);
}

if (failures.length) {
  console.error(`Signal beacon content regression failed (${failures.length}):`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log("Signal beacon content regression passed");
