(function (globalScope) {
  "use strict";

  const DEFAULT_POLICY = Object.freeze({
    emailMode: "smart",
    emailWatchlist: [],
    emailMinVolumeRatio: 3,
    emailMinPriceMovePct: 0.7,
    emailCooldownMinutes: 45,
    emailHourlyLimit: 3,
    emailDailyLimit: 8,
    emailGroupMinutes: 5
  });

  function normalizePolicy(settings = {}) {
    const merged = { ...DEFAULT_POLICY, ...(settings && typeof settings === "object" ? settings : {}) };
    return {
      emailMode: ["smart", "immediate", "in_app"].includes(merged.emailMode) ? merged.emailMode : "smart",
      emailWatchlist: normalizeWatchlist(merged.emailWatchlist),
      emailMinVolumeRatio: finiteWithin(merged.emailMinVolumeRatio, 1.5, 20, DEFAULT_POLICY.emailMinVolumeRatio),
      emailMinPriceMovePct: finiteWithin(merged.emailMinPriceMovePct, 0.1, 10, DEFAULT_POLICY.emailMinPriceMovePct),
      emailCooldownMinutes: finiteWithin(merged.emailCooldownMinutes, 5, 240, DEFAULT_POLICY.emailCooldownMinutes),
      emailHourlyLimit: Math.round(finiteWithin(merged.emailHourlyLimit, 1, 20, DEFAULT_POLICY.emailHourlyLimit)),
      emailDailyLimit: Math.round(finiteWithin(merged.emailDailyLimit, 1, 100, DEFAULT_POLICY.emailDailyLimit)),
      emailGroupMinutes: finiteWithin(merged.emailGroupMinutes, 1, 30, DEFAULT_POLICY.emailGroupMinutes)
    };
  }

  function normalizeWatchlist(value) {
    const values = Array.isArray(value) ? value : String(value || "").split(/[\s,;]+/);
    return [...new Set(values
      .map((symbol) => String(symbol || "").trim().toUpperCase())
      .filter((symbol) => /^[A-Z]{3}$/.test(symbol)))]
      .slice(0, 10);
  }

  function evaluateEmailEligibility(alert, settings = {}) {
    const policy = normalizePolicy(settings);
    const symbol = String(alert?.symbol || "").trim().toUpperCase();
    if (policy.emailMode === "in_app") {
      return { eligible: false, reason: "Chế độ chỉ thông báo trong ứng dụng" };
    }
    if (policy.emailMode === "immediate") {
      return { eligible: true, reason: "Chế độ gửi ngay", policy };
    }
    if (!policy.emailWatchlist.length) {
      return { eligible: false, reason: "Chưa có mã trong danh sách nhận email", policy };
    }
    if (!policy.emailWatchlist.includes(symbol)) {
      return { eligible: false, reason: `${symbol || "Mã này"} không nằm trong danh sách nhận email`, policy };
    }
    if (alert?.setup_plan_status || alert?.setup_review_status) {
      return {
        eligible: true,
        reason: "Setup Coach vừa chuyển trạng thái",
        policy,
        metrics: { lifecycle: true }
      };
    }
    const rules = Array.isArray(alert?.triggered_rules) ? alert.triggered_rules : [];
    const volumeRatio = numericRuleValue(rules, "volume_spike");
    const priceMove = Math.abs(numericRuleValue(rules, "price_move") || 0);
    if (volumeRatio < policy.emailMinVolumeRatio || priceMove < policy.emailMinPriceMovePct) {
      return {
        eligible: false,
        reason: `Chưa đủ ngưỡng email: KL x${formatNumber(volumeRatio)} · giá ${formatNumber(priceMove)}%`,
        policy,
        metrics: { volumeRatio, priceMove }
      };
    }
    return {
      eligible: true,
      reason: "Đủ điều kiện cảnh báo thông minh",
      policy,
      metrics: { volumeRatio, priceMove }
    };
  }

  function evaluateRateLimit(symbol, logEntries, settings = {}, now = Date.now()) {
    const policy = normalizePolicy(settings);
    const entries = (Array.isArray(logEntries) ? logEntries : [])
      .filter((entry) => Number.isFinite(Number(entry?.sent_at_ms)))
      .map((entry) => ({ ...entry, sent_at_ms: Number(entry.sent_at_ms) }));
    const normalizedSymbol = String(symbol || "").trim().toUpperCase();
    const lastSymbolSend = entries
      .filter((entry) => String(entry.symbol || "").toUpperCase() === normalizedSymbol)
      .sort((a, b) => b.sent_at_ms - a.sent_at_ms)[0];
    if (lastSymbolSend && now - lastSymbolSend.sent_at_ms < policy.emailCooldownMinutes * 60 * 1000) {
      return { limited: true, reason: `Mã ${normalizedSymbol} đang nghỉ ${policy.emailCooldownMinutes} phút` };
    }
    const hourCount = entries.filter((entry) => now - entry.sent_at_ms < 60 * 60 * 1000).length;
    if (hourCount >= policy.emailHourlyLimit) {
      return { limited: true, reason: `Đã đạt ${policy.emailHourlyLimit} email trong một giờ` };
    }
    const dayCount = entries.filter((entry) => now - entry.sent_at_ms < 24 * 60 * 60 * 1000).length;
    if (dayCount >= policy.emailDailyLimit) {
      return { limited: true, reason: `Đã đạt ${policy.emailDailyLimit} email trong 24 giờ` };
    }
    return { limited: false, reason: "Còn hạn mức gửi email" };
  }

  function compactLog(logEntries, now = Date.now()) {
    return (Array.isArray(logEntries) ? logEntries : [])
      .filter((entry) => Number.isFinite(Number(entry?.sent_at_ms)) && now - Number(entry.sent_at_ms) < 24 * 60 * 60 * 1000)
      .slice(-100);
  }

  function numericRuleValue(rules, type) {
    const value = Number(rules.find((rule) => rule?.type === type)?.value);
    return Number.isFinite(value) ? value : 0;
  }

  function finiteWithin(value, min, max, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
  }

  function formatNumber(value) {
    return Number.isFinite(Number(value)) ? Number(value).toFixed(1) : "0.0";
  }

  const api = {
    DEFAULT_POLICY,
    normalizePolicy,
    normalizeWatchlist,
    evaluateEmailEligibility,
    evaluateRateLimit,
    compactLog
  };

  globalScope.FinPilotAlertPolicy = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
