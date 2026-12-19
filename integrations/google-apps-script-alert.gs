const SECRET_PROPERTY = "FINPILOT_SHARED_SECRET";
const EMAIL_PROPERTY = "FINPILOT_ALERT_EMAIL";
const DELIVERY_LEDGER_PROPERTY = "FINPILOT_DELIVERED_EVENTS_V1";
const DELIVERY_LEDGER_LIMIT = 200;

function doGet() {
  return jsonResponse({ ok: true, service: "FinPilot alert webhook" });
}

function doPost(event) {
  try {
    const payload = JSON.parse(event && event.postData ? event.postData.contents : "{}");
    const properties = PropertiesService.getScriptProperties();
    const expectedSecret = String(properties.getProperty(SECRET_PROPERTY) || "");
    const allowedRecipient = String(properties.getProperty(EMAIL_PROPERTY) || "").trim().toLowerCase();
    const receivedSecret = String(payload.secret || "");
    const recipient = String(payload.recipient || "").trim().toLowerCase();

    if (!expectedSecret || receivedSecret !== expectedSecret) {
      return jsonResponse({ ok: false, error: "Unauthorized" });
    }
    if (!allowedRecipient || recipient !== allowedRecipient) {
      return jsonResponse({ ok: false, error: "Recipient is not allowed" });
    }

    const alert = normalizeAlert(payload.event || {});
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const ledger = readDeliveryLedger(properties);
      if (ledger[alert.event_id]) {
        return successResponse(alert, true);
      }

      const subject = payload.test
        ? "[FinPilot] Kiểm tra email cảnh báo"
        : `[FinPilot] ${alert.severity === "strong" ? "Cảnh báo mạnh" : "Chú ý"} ${alert.symbol}`;
      const body = buildPlainText(alert, Boolean(payload.test));
      MailApp.sendEmail({
        to: allowedRecipient,
        subject,
        body,
        name: "FinPilot"
      });
      ledger[alert.event_id] = {
        sent_at: new Date().toISOString(),
        grouped_event_ids: alert.grouped_event_ids
      };
      writeDeliveryLedger(properties, ledger);
      return successResponse(alert, false);
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    return jsonResponse({ ok: false, error: error && error.message ? error.message : String(error) });
  }
}

function normalizeAlert(value) {
  const alert = value && typeof value === "object" ? value : {};
  const eventId = String(alert.event_id || "").trim().slice(0, 120);
  if (!eventId) {
    throw new Error("Missing event_id");
  }
  return {
    event_id: eventId,
    symbol: String(alert.symbol || "UNKNOWN").toUpperCase(),
    detected_at: String(alert.detected_at || new Date().toISOString()),
    severity: alert.severity === "strong" ? "strong" : "attention",
    signal_label: String(alert.signal_label || "Biến động thị trường"),
    grouped_count: Math.max(1, Number(alert.grouped_count) || 1),
    grouped_event_ids: Array.isArray(alert.grouped_event_ids)
      ? alert.grouped_event_ids.map((item) => String(item || "").trim().slice(0, 120)).filter(Boolean).slice(0, 24)
      : [],
    triggered_rules: Array.isArray(alert.triggered_rules) ? alert.triggered_rules.slice(0, 6) : [],
    market_snapshot: alert.market_snapshot && typeof alert.market_snapshot === "object" ? alert.market_snapshot : {},
    source: "SSI DOM snapshot"
  };
}

function successResponse(alert, deduplicated) {
  return jsonResponse({
    ok: true,
    event_id: alert.event_id,
    grouped_event_ids: alert.grouped_event_ids,
    deduplicated: Boolean(deduplicated),
    quota_remaining: MailApp.getRemainingDailyQuota()
  });
}

function readDeliveryLedger(properties) {
  try {
    const parsed = JSON.parse(properties.getProperty(DELIVERY_LEDGER_PROPERTY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (_error) {
    return {};
  }
}

function writeDeliveryLedger(properties, ledger) {
  const entries = Object.entries(ledger)
    .sort((left, right) => Date.parse(right[1].sent_at || 0) - Date.parse(left[1].sent_at || 0))
    .slice(0, DELIVERY_LEDGER_LIMIT);
  properties.setProperty(DELIVERY_LEDGER_PROPERTY, JSON.stringify(Object.fromEntries(entries)));
}

function buildPlainText(alert, isTest) {
  const market = alert.market_snapshot || {};
  const rules = alert.triggered_rules.length
    ? alert.triggered_rules.map((rule, index) => `${index + 1}. ${String(rule.label || rule.type || "Biến động")}`).join("\n")
    : "- Kiểm tra kết nối webhook";
  return [
    isTest ? "Đây là email thử từ FinPilot." : "FinPilot vừa phát hiện biến động vượt ngưỡng.",
    "",
    `Mã: ${alert.symbol}`,
    `Thời gian: ${alert.detected_at}`,
    `Mức: ${alert.severity === "strong" ? "Mạnh" : "Chú ý"}`,
    `Loại tín hiệu: ${alert.signal_label}`,
    `Số sự kiện đã gom: ${alert.grouped_count}`,
    `Giá: ${formatValue(market.price)}`,
    `Biến động ngày: ${formatValue(market.change_percent, "%")}`,
    `Khối lượng: ${formatValue(market.volume)}`,
    `Dư mua: ${formatValue(market.bid_volume)}`,
    `Dư bán: ${formatValue(market.ask_volume)}`,
    "",
    "Yếu tố kích hoạt:",
    rules,
    "",
    `Nguồn: ${alert.source}`,
    "Đây là cảnh báo dữ liệu, không phải khuyến nghị mua hoặc bán."
  ].join("\n");
}

function formatValue(value, suffix) {
  const number = Number(value);
  return Number.isFinite(number) ? `${number}${suffix || ""}` : "--";
}

function jsonResponse(value) {
  return ContentService
    .createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
