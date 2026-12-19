(function () {
  "use strict";

  const ROOT_ID = "finpilot-extension-root";
  const BUILD_VERSION = "0.13.2";
  const DATA_FILE = "mock_data.json";
  const AI_API_KEY_STORAGE_KEY = "finpilot_ai_api_key";
  const RADAR_SETTINGS_STORAGE_KEY = "finpilotAlertSettings";
  const RADAR_HISTORY_STORAGE_KEY = "finpilotAlertHistory";
  const RADAR_EMAIL_STATUS_STORAGE_KEY = "finpilotAlertEmailStatuses";
  const RADAR_ALERT_UI_STORAGE_KEY = "finpilotAlertUiState";
  const SETUP_PLANS_STORAGE_KEY = "finpilotSetupPlans";
  const SETUP_REVIEWS_STORAGE_KEY = "finpilotSetupReviews";
  const SETUP_QUALITY_STORAGE_KEY = "finpilotSetupQualityRecords";
  const SETUP_LIFECYCLE_HEALTH_STORAGE_KEY = "finpilotSetupLifecycleHealth";
  const ARENA_STATS_STORAGE_KEY = "finpilotArenaStats";
  const ARENA_RECORDS_STORAGE_KEY = "finpilotArenaRecords";
  const SETUP_STORAGE_LOCK_NAME = "finpilot-setup-plan-storage-v1";
  const WS_FEED_SOURCE = "finpilot-ws-main";
  const WS_FEED_FRAMES_TYPE = "FINPILOT_WS_FRAMES";
  const WS_FEED_BATCH_SCHEMA_VERSION = "finpilot-ws-frame-batch-v1";
  const WS_FEED_MAX_FRAMES_PER_BATCH = 40;
  const WS_FEED_ORIGIN = "https://iboard.ssi.com.vn";
  const WS_FEED_FRESH_MS = 15000;
  const WS_FEED_TICK_TTL_MS = 60000;
  const WS_FEED_REFERENCE_REFRESH_MS = 10000;
  const WS_FEED_REFERENCE_TTL_MS = 30000;
  const RADAR_DOM_SNAPSHOT_TTL_MS = 10000;
  const PRIVILEGED_ACTION_SELECTOR = [
    ".fp-open-workspace",
    ".fp-widget-next",
    ".fp-ai-retry",
    ".fp-chat-send",
    ".fp-watchlist-scan",
    ".fp-scan-row",
    ".fp-signal-track",
    ".fp-setup-track",
    ".fp-setup-feedback",
    ".fp-setup-quality-export",
    ".fp-setup-plan-save",
    ".fp-setup-plan-remove",
    ".fp-radar-toggle",
    ".fp-chat-mode",
    ".fp-open-options",
    ".fp-evidence-link",
    ".fp-chat-copy",
    ".fp-widget-copy",
    ".fp-arena-begin",
    ".fp-arena-decide",
    ".fp-arena-advance",
    ".fp-arena-exit",
    ".fp-arena-reset"
  ].join(",");
  const SENTIMENTS = new Set(["panic", "fomo", "neutral"]);
  const SENTIMENT_LABELS = {
    panic: "Hoảng loạn",
    fomo: "FOMO",
    neutral: "Lưỡng lự"
  };
  const WIDGET_SIZE = { width: 286, height: 180, gap: 14 };
  const SYMBOLS = ["FPT", "NVL", "LPB"];
  const DEFAULT_TIMEFRAME = "1D";
  const SIGNAL_CHART_CONTROL_LABELS = new Set([
    "1", "3", "5", "15", "30", "45", "60", "120", "240",
    "D", "W", "M", "1D", "5D", "1M", "3M", "6M", "1Y", "5Y", "ALL"
  ]);
  const AI_HISTORY_BARS = 180;
  const HISTORY_STORAGE_KEY = "finpilotAnalysisHistory";
  const EXPERIENCE_MODE_STORAGE_KEY = "finpilotExperienceMode";
  const F0_ONBOARDING_STORAGE_KEY = "finpilotF0Onboarding";
  const F0_ONBOARDING_VERSION = 1;
  const RADAR_SNOOZE_DURATION_MS = 60 * 60 * 1000;
  const EXPERIENCE_MODE_CAPABILITIES = Object.freeze({
    f0: Object.freeze({
      label: "F0",
      description: "Giải thích nhanh, ít thuật ngữ và tập trung vào điều cần quan sát.",
      clusterAnalysis: false,
      predictionScenarios: false,
      setupAnalytics: false,
      rawEvidence: false,
      detailedWidget: false
    }),
    advanced: Object.freeze({
      label: "Pro",
      description: "Phân tích nhiều nến, điều kiện đầy đủ và số liệu hậu kiểm.",
      clusterAnalysis: true,
      predictionScenarios: true,
      setupAnalytics: true,
      rawEvidence: true,
      detailedWidget: true
    })
  });
  const CHART_CLICK_DELAY_MS = 0;
  const CANDLE_HIT_RADIUS_PX = 12;
  const CANDLE_HIT_RADIUS_Y_PX = 26;
  const CHART_PRICE_PANE_RATIO = 0.74;
  const CHART_MIN_CANDLE_PIXELS = 4;
  const CHART_MIN_CANDLE_SPAN_PX = 3;
  const TV_RESPONSE_TIMEOUT_MS = 3800;
  const GLOSSARY_ENTRIES = [
    {
      term: "RSI",
      aliases: ["RSI", "độ nóng của giá"],
      meaning: "RSI là thước đo xem giá đang nóng hay lạnh. Gần 70 là hưng phấn, gần 30 là bị bán mạnh.",
      example: "Giống đồng hồ nhiệt: nóng quá dễ hạ nhiệt, lạnh quá dễ hồi lại.",
      watch: "Không dùng RSI một mình; hãy xem thêm xu hướng và vùng hỗ trợ/kháng cự."
    },
    {
      term: "MA20",
      aliases: ["MA20", "MA50", "đường giá trung bình", "đường trung bình"],
      meaning: "MA là đường giá trung bình. Giá nằm trên MA thường khỏe hơn, nằm dưới MA thì ngắn hạn yếu hơn.",
      example: "Giống mặt đường: giá chạy trên mặt đường thì dễ đi tiếp, rơi xuống dưới thì phải leo lại.",
      watch: "MA20 thiên về ngắn hạn, MA50 thiên về trung hạn."
    },
    {
      term: "hỗ trợ",
      aliases: ["hỗ trợ", "vùng hỗ trợ", "vùng mua đỡ", "HT"],
      meaning: "Hỗ trợ là vùng giá nhiều người có xu hướng mua đỡ, khiến giá khó rơi tiếp ngay.",
      example: "Giống cái sàn nhà: giá rơi xuống đó có thể bật lại.",
      watch: "Nếu thủng hỗ trợ kèm khối lượng cao, bên bán đang thắng rõ hơn."
    },
    {
      term: "kháng cự",
      aliases: ["kháng cự", "vùng cản", "vùng bán ra", "KC"],
      meaning: "Kháng cự là vùng giá nhiều người dễ bán ra, khiến giá khó vượt lên.",
      example: "Giống cái trần nhà: giá chạm lên đó có thể bị bật xuống.",
      watch: "Nếu vượt kháng cự kèm khối lượng cao, lực mua đáng tin hơn."
    },
    {
      term: "khối lượng",
      aliases: ["khối lượng", "volume", "thanh khoản", "KL"],
      meaning: "Khối lượng cho biết dòng tiền tham gia nhiều hay ít trong phiên.",
      example: "Giá tăng mà đông người tham gia thì đáng tin hơn giá tăng vắng vẻ.",
      watch: "So với trung bình 20 phiên để biết dòng tiền có thật sự mạnh không."
    },
    {
      term: "FOMO",
      aliases: ["FOMO", "mua đuổi"],
      meaning: "FOMO là tâm lý sợ lỡ cơ hội nên mua vội khi giá đã chạy mạnh.",
      example: "Giống thấy hàng xóm xếp hàng đông rồi lao vào mua dù chưa kịp xem giá.",
      watch: "F0 dễ mua đúng lúc người vào sớm bắt đầu chốt lời."
    },
    {
      term: "ép giá",
      aliases: ["ép giá", "đè giá", "bên bán đè", "đè bán"],
      meaning: "Ép giá là bên bán liên tục đặt bán hoặc bán chủ động khiến giá khó ngóc lên.",
      example: "Giống có người liên tục đặt vật nặng lên nắp nồi.",
      watch: "Xem thêm dư bán, tape bán và việc giá có thủng hỗ trợ không."
    },
    {
      term: "đỡ giá",
      aliases: ["đỡ giá", "kê mua", "bên mua đỡ", "hấp thụ"],
      meaning: "Đỡ giá là bên mua đặt lệnh/hấp thụ lượng bán để giữ một vùng giá.",
      example: "Giống có người kê tay dưới cái bàn để bàn không sập.",
      watch: "Nếu bán lớn mà giá không giảm thêm, có thể đang có lực hấp thụ."
    },
    {
      term: "giao dịch thỏa thuận",
      aliases: ["giao dịch thỏa thuận", "thỏa thuận", "block deal"],
      meaning: "Giao dịch thỏa thuận là lệnh mua bán lớn do hai bên tự thỏa thuận giá và khối lượng.",
      example: "Giống sang tay cả lô hàng lớn, không phải từng người mua bán lẻ ngoài chợ.",
      watch: "Nếu đi cùng giá tăng và tin cổ đông lớn, thị trường thường hiểu là có dòng tiền lớn tham gia."
    },
    {
      term: "cổ đông lớn",
      aliases: ["cổ đông lớn", "cổ đông mới", "đại cổ đông"],
      meaning: "Cổ đông lớn là người/tổ chức nắm tỷ lệ đáng kể, có thể ảnh hưởng kỳ vọng thị trường.",
      example: "Giống một người có tiếng bước vào cùng làm ăn, đám đông sẽ chú ý hơn.",
      watch: "Tin cổ đông mới thường tác động tâm lý, nhưng vẫn phải xem giá và khối lượng xác nhận."
    },
    {
      term: "tăng trần",
      aliases: ["tăng trần", "kịch trần", "giá trần"],
      meaning: "Tăng trần là giá tăng hết biên độ tối đa được phép trong một phiên.",
      example: "Giống xe đạp hết số cao nhất, muốn nhanh hơn phải chờ phiên sau.",
      watch: "Nếu tăng trần kèm thanh khoản cao, dòng tiền đang rất hưng phấn."
    },
    {
      term: "vượt đỉnh",
      aliases: ["vượt đỉnh", "đỉnh lịch sử", "break đỉnh"],
      meaning: "Vượt đỉnh là giá đi qua vùng cao cũ, nơi trước đây nhiều người từng bán ra.",
      example: "Giống leo qua một cái dốc cũ; qua được thì đường phía trước thoáng hơn.",
      watch: "Cần khối lượng xác nhận để tránh vượt đỉnh giả."
    }
  ];

  if (window.top !== window.self) {
    return;
  }

  const staleRoot = document.getElementById(ROOT_ID);
  if (staleRoot) {
    staleRoot.remove();
  }
  document.documentElement.dataset.finpilotBuildVersion = BUILD_VERSION;

  function createEmptyChatMemory() {
    return {
      lastSymbol: null,
      lastDateKey: null,
      lastTimestamp: null,
      lastTimeframe: null,
      lastIntent: null,
      lastTopic: null,
      lastSummary: null,
      lastSource: null,
      lastPayloadType: null,
      updatedAt: null
    };
  }

  function createEmptyArenaStats() {
    return {
      plays: 0,
      total_score: 0,
      best_score: 0,
      last_score: null,
      streak: 0,
      best_streak: 0,
      by_symbol: {},
      recent: []
    };
  }

  const state = {
    data: null,
    enabled: true,
    activeSymbol: "FPT",
    selectedTimestamp: null,
    overlayTimer: null,
    dockTimer: null,
    dockObserver: null,
    dockRefreshTimer: null,
    dockObserversWired: false,
    lastOverlayEventAt: 0,
    lastClusterDragAt: 0,
    lastModifiedClickAt: 0,
    lastOverlayRect: null,
    signalHeatmapEnabled: false,
    signalPayload: null,
    signalMarkers: [],
    signalRequestId: null,
    signalRequestInFlight: false,
    signalRequestTimer: null,
    signalResponseTimer: null,
    signalRefreshQueued: false,
    signalBestPayload: null,
    signalBestScore: Number.NEGATIVE_INFINITY,
    signalBridgeUnsubscribe: null,
    signalInterval: null,
    signalRefreshTimer: null,
    setupBarRequestId: null,
    setupBarRequestTimer: null,
    setupBarInterval: null,
    signalLastRequestAt: 0,
    signalObserversWired: false,
    signalStatus: "",
    dockHost: null,
    lastIboardContext: null,
    altCaptureActive: false,
    captureLocked: false,
    pendingTvRequests: new Map(),
    requestSeq: 0,
    activeRequestId: null,
    dataReady: false,
    demoFixtureStatus: "loading",
    lastTvPayload: null,
    lastAiPayload: null,
    lastTvSuccess: null,
    loadingTimer: null,
    currentWidget: null,
    widgetAiRequestSeq: 0,
    activeWidgetAiRequestId: null,
    clusterDrag: null,
    lookupSelection: null,
    chatOpen: false,
    chatPending: false,
    chatMessages: [],
    chatSeq: 0,
    chatMode: "f0",
    chatView: "chat",
    scanPending: false,
    scanError: "",
    scanExpanded: false,
    panelMenuOpen: false,
    panelReturnFocus: null,
    onboarding: {
      loaded: false,
      open: false,
      step: 0,
      completed: false
    },
    chatMemory: createEmptyChatMemory(),
    analysisHistory: [],
    historyOpen: false,
    settingsOpen: false,
    toastTimer: null,
    launcherReadyTimer: null,
    lastWatchlistScan: null,
    radarSettings: globalThis.FinPilotRadarEngine?.normalizeSettings?.({}) || { enabled: false },
    radarAlerts: [],
    radarAlertHistory: [],
    radarEmailStatuses: {},
    radarAlertUi: {
      readEventIds: [],
      snoozedUntil: {},
      filter: "all"
    },
    radarSnoozeTimer: null,
    setupPlans: [],
    setupReviews: [],
    setupQualityRecords: [],
    setupLifecycleHealth: null,
    setupPlanMutation: Promise.resolve(),
    radarUnread: 0,
    radarController: null,
    radarObserver: null,
    radarObserverHost: null,
    radarObserverTimer: null,
    radarDirty: true,
    radarLastSampleAt: 0,
    radarSampleAttemptCount: 0,
    radarSnapshotCount: 0,
    wsFeedTicksBySymbol: new Map(),
    wsFeedChannelStates: new WeakMap(),
    wsFeedPriceRefBySymbol: new Map(),
    wsFeedPriceRefAtBySymbol: new Map(),
    wsCandleAggregatorsByTimeframe: new Map(),
    wsCandleLastFinalizedByKey: new Map(),
    radarDomTicksBySymbol: new Map(),
    radarLastSnapshotSignatureBySymbol: new Map(),
    wsFeedLastTickAt: 0,
    wsFeedLastEmitAt: 0,
    wsFeedLastReferenceScanAt: 0,
    wsFeedTickCount: 0,
    arena: {
      status: "idle",
      symbolInput: "",
      pending: false,
      error: "",
      session: null,
      revealPending: false,
      invalidationSet: false,
      entryMode: "next_open",
      bothHitPolicy: "conservative",
      invalidationPrice: "",
      targetPrice: "",
      feeBpsPerSide: "15",
      slippageBpsPerSide: "5",
      recorded: false,
      stats: createEmptyArenaStats(),
      records: []
    },
    radarLastSnapshotSymbol: "",
    radarMailStatus: "",
    radarStorageSyncWired: false,
    debugOpen: false,
    sourceBadge: {
      label: "Ready",
      source: "ready",
      detail: "FinPilot đã nạp"
    }
  };

  const panelUiByView = new Map();
  installEventShield();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }

  async function boot() {
    try {
      renderShell();
      await loadExperienceMode();
      await loadF0Onboarding();
      void loadStoredAnalysisHistory();
      void loadArenaStats();
      await loadRadarState();
      await loadSetupPlans();
      wireRadarStorageSync();
      wireWsFeed();
      startRadarMonitoring();
      startDockTracking();
      wireGlobalDismiss();
      wireAltCapture();
      wireFrameBridge();
      wireTradingViewBars();
      startSetupBarCloseMonitoring();
      await installDebugHooks();
      syncToggleState();
      refreshSymbolChip();
      await loadDemoFixture();
    } catch (error) {
      console.error("[FinPilot] Failed to initialize extension UI", error);
      setDataState("error", error?.message || "FinPilot chưa khởi tạo đầy đủ");
    }
  }

  async function loadDemoFixture() {
    setDataState("loading");
    try {
      const data = await loadMockData();
      validateData(data);
      state.data = data;
      state.dataReady = true;
      state.demoFixtureStatus = "ready";
      setDataState("ready");
      return true;
    } catch (error) {
      state.data = null;
      state.dataReady = false;
      state.demoFixtureStatus = "unavailable";
      setDataState("error", error?.message || "Fixture demo không hợp lệ");
      console.warn("[FinPilot] Demo fixture disabled; live SSI paths remain available", error);
      return false;
    }
  }

  async function loadMockData() {
    const url = chrome.runtime.getURL(DATA_FILE);
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Cannot load ${DATA_FILE}: ${response.status}`);
    }
    return response.json();
  }

  function normalizeE2eDebugConfig(value, now = Date.now()) {
    const token = String(value?.token || "").trim();
    const expiresAt = Number(value?.expires_at);
    if (
      value?.enabled !== true
      || !/^[a-f0-9]{64}$/i.test(token)
      || !Number.isFinite(expiresAt)
      || expiresAt <= now
      || expiresAt > now + 30 * 60 * 1000
    ) {
      return null;
    }
    return { token, expires_at: expiresAt };
  }

  async function installDebugHooks() {
    try {
      const stored = await chrome.storage.local.get(["finpilotE2eDebug"]);
      const config = normalizeE2eDebugConfig(stored?.finpilotE2eDebug);
      if (!config) {
        delete document.documentElement.dataset.finpilotDebug;
        return false;
      }
      document.documentElement.dataset.finpilotDebug = "ready";
      window.addEventListener("message", async (event) => {
        const message = event.data;
        if (
          event.source !== window
          || !message
          || message.source !== "finpilot-debug-request"
          || message.token !== config.token
          || Date.now() >= config.expires_at
        ) {
          return;
        }
        try {
          if (message.type === "classify-intent") {
            const intent = parseChatIntent(message.query || "");
            window.postMessage({
              source: "finpilot-debug-response",
              request_id: message.request_id,
              ok: true,
              result: {
                intent,
                glossary: Boolean(buildGlossaryAnswer(message.query || "")),
                ticker: extractTickerFromQuery(message.query || "")
              }
            }, "*");
          }
          if (message.type === "scan-watchlist") {
            const scan = await scanVisibleWatchlistV2();
            window.postMessage({
              source: "finpilot-debug-response",
              request_id: message.request_id,
              ok: true,
              result: scan
            }, "*");
          }
          if (message.type === "ws-feed-status") {
            refreshWsFeedPriceReferences(Date.now());
            window.postMessage({
              source: "finpilot-debug-response",
              request_id: message.request_id,
              ok: true,
              result: {
                tick_count: state.wsFeedTickCount,
                last_tick_at: state.wsFeedLastTickAt,
                buffered_symbols: [...state.wsFeedTicksBySymbol.keys()],
                reference_symbols: state.wsFeedPriceRefBySymbol.size,
                reference_sample: [...state.wsFeedPriceRefBySymbol.entries()].slice(0, 5),
                aggregate_timeframes: [...state.wsCandleAggregatorsByTimeframe.keys()]
              }
            }, "*");
          }
          if (message.type === "render-signal-payload") {
            const payload = message.payload && typeof message.payload === "object" ? message.payload : null;
            const engine = globalThis.FinPilotSignalEngine;
            if (!payload || !hasValidSignalVisualMapping(payload) || !engine?.buildSignalMarkers) {
              throw new Error("Signal renderer debug payload is invalid");
            }
            const originalBuildSignalMarkers = engine.buildSignalMarkers;
            try {
              if (state.signalInterval) {
                window.clearInterval(state.signalInterval);
                state.signalInterval = null;
              }
              if (state.signalRefreshTimer) {
                window.clearTimeout(state.signalRefreshTimer);
                state.signalRefreshTimer = null;
              }
              abortSignalSnapshotRequest();
              state.signalRefreshQueued = false;
              engine.buildSignalMarkers = (input, chartWidth, options = {}) => originalBuildSignalMarkers(
                input,
                chartWidth,
                { ...options, minScore: -999 }
              );
              state.signalHeatmapEnabled = true;
              state.signalPayload = payload;
              renderSignalHeatmap();
            } finally {
              engine.buildSignalMarkers = originalBuildSignalMarkers;
            }
            const markerCount = getRoot()?.querySelectorAll(".fp-signal-marker")?.length || 0;
            window.postMessage({
              source: "finpilot-debug-response",
              request_id: message.request_id,
              ok: markerCount > 0,
              result: {
                marker_count: markerCount,
                request_id: payload.request_id || null,
                snapshot_id: payload.visual_mapping?.snapshot_id || null,
                source: "live_chart_snapshot"
              }
            }, "*");
          }
        } catch (error) {
          window.postMessage({
            source: "finpilot-debug-response",
            request_id: message.request_id,
            ok: false,
            error: error?.message || String(error)
          }, "*");
        }
      });
      return true;
    } catch (error) {
      console.warn("[FinPilot] Debug hook unavailable", error);
      return false;
    }
  }

  function validateData(data) {
    if (
      !data
      || typeof data !== "object"
      || !data.meta
      || typeof data.meta !== "object"
      || !String(data.meta.data_version || "").trim()
      || !data.historical_candles
      || typeof data.historical_candles !== "object"
      || Array.isArray(data.historical_candles)
      || !data.ai_cache
      || typeof data.ai_cache !== "object"
      || Array.isArray(data.ai_cache)
    ) {
      throw new Error("mock_data.json is missing required sections");
    }

    for (const [cacheKey, item] of Object.entries(data.ai_cache)) {
      if (!SENTIMENTS.has(item.sentiment)) {
        throw new Error(`Invalid sentiment in ai_cache ${cacheKey}: ${item.sentiment}`);
      }
    }
  }

  function renderShell() {
    const root = document.createElement("div");
    root.id = ROOT_ID;
    root.innerHTML = `
      <button class="fp-launcher" type="button" aria-label="Mở FinPilot" aria-expanded="false">
        <span class="fp-launcher-mark" aria-hidden="true">AI</span>
        <span class="fp-launcher-label">Hỏi FinPilot</span>
        <span class="fp-launcher-alert-count fp-hidden" aria-label="Cảnh báo chưa đọc">0</span>
      </button>
      <span class="fp-launcher-ready-tip fp-hidden" role="status">Sẵn sàng phân tích nến</span>
      <section class="fp-chat-panel fp-hidden" role="dialog" aria-modal="false" aria-labelledby="fp-chat-dialog-title" aria-hidden="true"></section>
      <section class="fp-debug-panel fp-hidden" aria-label="FinPilot debug"></section>
      <div class="fp-signal-layer fp-hidden" aria-label="Tín hiệu lịch sử trên biểu đồ"></div>
      <div class="fp-chart-overlay fp-hidden" aria-label="FinPilot chart click layer"></div>
      <div class="fp-cluster-selection fp-hidden"></div>
      <button class="fp-lookup-button fp-hidden" type="button">Tra nghĩa</button>
      <aside class="fp-glossary-popover fp-hidden" aria-live="polite"></aside>
      <div class="fp-toast fp-hidden" role="status" aria-live="polite"></div>
      <div class="fp-ripple fp-hidden"></div>
      <article class="fp-widget fp-hidden" aria-live="polite"></article>
      <div class="fp-onboarding-layer fp-hidden"></div>
    `;
    document.documentElement.appendChild(root);
    root.dataset.buildVersion = BUILD_VERSION;
    root.dataset.dataState = state.dataReady ? "ready" : "loading";

    root.querySelector(".fp-chart-overlay").addEventListener("click", handleOverlayClick, true);
    renderChatPanel();
    updateSourceBadge("FinPilot", "runtime", "Giao diện đã nạp; đang chờ nguồn dữ liệu");
    ["pointerdown", "pointermove", "mousedown", "mouseup", "click", "contextmenu", "touchstart", "touchend"].forEach((eventName) => {
      root.addEventListener(eventName, (event) => {
        event.stopPropagation();
      });
    });
  }

  function installEventShield() {
    ["click"].forEach((eventName) => {
      document.addEventListener(eventName, handleChartModifiedClick, true);
    });
    document.addEventListener("pointerdown", handleClusterPointerDown, true);
    document.addEventListener("pointermove", handleClusterPointerMove, true);
    document.addEventListener("pointerup", handleClusterPointerUp, true);
    document.addEventListener("pointercancel", cancelClusterDrag, true);
    document.addEventListener("mouseup", handleFinPilotTextSelection, true);

    ["pointerdown", "pointermove", "mousedown", "mouseup", "click", "contextmenu", "touchstart", "touchend"].forEach((eventName) => {
      document.addEventListener(eventName, (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const root = document.getElementById(ROOT_ID);
        if (!target || !root || !root.contains(target)) {
          return;
        }

        if (target.closest(".fp-chat-input")) {
          // Let the textarea keep its native focus/caret behavior, but do not
          // let SSI's modal outside-click handler see this interaction.
          event.stopPropagation();
          if (typeof event.stopImmediatePropagation === "function") {
            event.stopImmediatePropagation();
          }
          return;
        }

        const selectableTarget = target.closest(".fp-chat-messages, .fp-widget, .fp-glossary-popover");
        if (selectableTarget && ["pointerdown", "pointermove", "mousedown", "mouseup"].includes(eventName)) {
          event.stopPropagation();
          if (typeof event.stopImmediatePropagation === "function") {
            event.stopImmediatePropagation();
          }
          return;
        }

        const overlayTarget = target.closest(".fp-chart-overlay");

        if (eventName === "pointerdown" && target.closest(".fp-chat-close")) {
          closeChatPanel();
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }

        if (eventName === "contextmenu") {
          event.preventDefault();
        } else if ((eventName === "pointerdown" || eventName === "mousedown") && overlayTarget) {
          state.lastOverlayEventAt = Date.now();
          handleClusterPointerDown(event);
        } else if (eventName === "click") {
          if (!event.isTrusted && target.closest(PRIVILEGED_ACTION_SELECTOR)) {
            return;
          }
          if (target.closest(".fp-alert-config > summary")) {
            const details = target.closest(".fp-alert-config");
            details.open = !details.open;
          } else if (target.closest(".fp-widget-close")) {
            hideWidget();
          } else if (target.closest(".fp-widget-copy")) {
            void copyCurrentWidget(target.closest(".fp-widget-copy"));
          } else if (target.closest(".fp-widget-details-toggle")) {
            toggleWidgetDetails(target.closest(".fp-widget-details-toggle"));
          } else if (target.closest(".fp-widget-next")) {
            showAiWidgetPage();
          } else if (target.closest(".fp-widget-back")) {
            showLocalWidgetPage();
          } else if (target.closest(".fp-glossary-term")) {
            showGlossaryForTerm(target.closest(".fp-glossary-term")?.dataset.term || "", event);
          } else if (target.closest(".fp-lookup-button")) {
            void handleLookupSelection();
          } else if (target.closest(".fp-glossary-close")) {
            hideGlossaryPopover();
          } else if (target.closest(".fp-ai-retry")) {
            showAiWidgetPage({ force: true });
          } else if (target.closest(".fp-chat-close")) {
            closeChatPanel();
          } else if (target.closest(".fp-launcher")) {
            toggleChatPanel();
          } else if (target.closest(".fp-onboarding-next")) {
            void advanceF0Onboarding(1);
          } else if (target.closest(".fp-onboarding-back")) {
            void advanceF0Onboarding(-1);
          } else if (target.closest(".fp-onboarding-skip, .fp-onboarding-close")) {
            void completeF0Onboarding("skipped");
          } else if (target.closest(".fp-onboarding-restart")) {
            openF0Onboarding();
          } else if (target.closest(".fp-chat-menu-toggle")) {
            togglePanelMenu();
          } else if (target.closest(".fp-signal-chart-toggle, .fp-signal-toggle")) {
            toggleSignalHeatmap();
          } else if (target.closest(".fp-signal-track")) {
            void trackSignalMarkerSetup(target.closest(".fp-signal-track"));
          } else if (target.closest(".fp-signal-marker")) {
            handleSignalMarkerClick(target.closest(".fp-signal-marker"));
          } else if (target.closest(".fp-setup-track")) {
            void trackCurrentWidgetSetup(target.closest(".fp-setup-track"));
          } else if (target.closest(".fp-setup-feedback")) {
            const feedbackButton = target.closest(".fp-setup-feedback");
            void updateSetupQualityFeedback(feedbackButton?.dataset?.planId, feedbackButton?.dataset?.feedback);
          } else if (target.closest(".fp-setup-quality-export")) {
            void exportSetupQualityData();
          } else if (target.closest(".fp-setup-plan-save")) {
            void updateSetupPlanJournal(target.closest(".fp-setup-plan-save"));
          } else if (target.closest(".fp-setup-plan-remove")) {
            void removeSetupPlan(target.closest(".fp-setup-plan-remove")?.dataset?.planId);
          } else if (target.closest(".fp-chat-menu-item, .fp-main-nav-button")) {
            switchChatView(target.closest(".fp-chat-menu-item, .fp-main-nav-button")?.dataset?.view);
          } else if (target.closest(".fp-open-workspace")) {
            void sendRuntimeMessage({ type: "FINPILOT_WORKSPACE_OPEN", symbol: state.chatMemory?.lastSymbol || state.lastTvPayload?.symbol || state.activeSymbol, symbols: (state.lastWatchlistScan?.items || []).map((item) => item.symbol) });
          } else if (target.closest(".fp-panel-expand")) {
            root.classList.toggle("fp-panel-expanded");
            renderChatPanel();
          } else if (target.closest(".fp-open-options")) {
            void chrome.runtime.openOptionsPage();
          } else if (target.closest(".fp-chat-back")) {
            switchChatView("chat");
          } else if (target.closest(".fp-radar-toggle")) {
            void toggleRadarEnabled();
          } else if (target.closest(".fp-alert-filter")) {
            void setRadarAlertFilter(target.closest(".fp-alert-filter")?.dataset?.filter);
          } else if (target.closest(".fp-alert-mark-all")) {
            void markAllRadarAlertsRead();
          } else if (target.closest(".fp-alert-read")) {
            const action = target.closest(".fp-alert-read");
            void setRadarAlertRead(action?.dataset?.eventId, action?.dataset?.read !== "true");
          } else if (target.closest(".fp-alert-snooze")) {
            const action = target.closest(".fp-alert-snooze");
            void setRadarAlertSnoozed(action?.dataset?.eventId, action?.dataset?.snoozed !== "true");
          } else if (target.closest(".fp-chat-tab")) {
            switchChatView(target.closest(".fp-chat-tab")?.dataset?.view);
          } else if (target.closest(".fp-chat-settings")) {
            void toggleSettingsPanel();
          } else if (target.closest(".fp-toggle")) {
            toggleFinPilot();
          } else if (target.closest(".fp-source-badge")) {
            void handleWatchlistScan();
          } else if (target.closest(".fp-settings-button")) {
            void toggleSettingsPanel();
          } else if (target.closest(".fp-settings-close")) {
            closeSettingsPanel();
          } else if (target.closest(".fp-debug-close")) {
            closeDebugPanel();
          } else if (target.closest(".fp-chat-fab")) {
            toggleChatPanel();
          } else if (target.closest(".fp-chat-memory-clear")) {
            clearChatMemory();
          } else if (target.closest(".fp-chat-mode")) {
            void toggleChatMode(target.closest(".fp-chat-mode"));
          } else if (target.closest(".fp-watchlist-scan")) {
            void handleWatchlistScan();
          } else if (target.closest(".fp-scan-expand")) {
            state.scanExpanded = !state.scanExpanded;
            renderChatPanel();
          } else if (target.closest(".fp-scan-row")) {
            void investigateWatchlistRow(target.closest(".fp-scan-row"));
          } else if (target.closest(".fp-chat-history-toggle")) {
            toggleAnalysisHistory();
          } else if (target.closest(".fp-chat-history-item")) {
            showAnalysisHistoryItem(target.closest(".fp-chat-history-item"));
          } else if (target.closest(".fp-chat-copy")) {
            void copyChatMessage(target.closest(".fp-chat-copy"));
          } else if (target.closest(".fp-chat-evidence")) {
            toggleChatEvidence(target.closest(".fp-chat-evidence"));
          } else if (target.closest(".fp-evidence-link")) {
            openEvidenceLink(target.closest(".fp-evidence-link"));
          } else if (target.closest(".fp-chat-send")) {
            void handleChatSubmit();
          } else if (target.closest(".fp-chat-example")) {
            handleChatExample(target.closest(".fp-chat-example"));
          } else if (target.closest(".fp-arena-begin")) {
            void startReplayArena();
          } else if (target.closest(".fp-arena-decide")) {
            submitArenaDecision(target.closest(".fp-arena-decide")?.dataset?.direction);
          } else if (target.closest(".fp-arena-advance")) {
            advanceReplayArena();
          } else if (target.closest(".fp-arena-exit")) {
            exitReplayArena();
          } else if (target.closest(".fp-arena-invalidation-toggle")) {
            toggleArenaInvalidation();
          } else if (target.closest(".fp-arena-reset")) {
            resetReplayArena();
          } else if (overlayTarget && Date.now() - state.lastOverlayEventAt > 350) {
            handleOverlayClick(event);
          }
        }

        event.preventDefault();
        event.stopImmediatePropagation();
      }, true);
    });
  }

  function wireFrameBridge() {
    window.addEventListener("message", (event) => {
      const message = event.data;
      if (!message || message.source !== "finpilot-frame") {
        return;
      }

      const frame = findFrameByWindow(event.source);
      if (!frame) {
        return;
      }

      if (message.type === "alt-state") {
        if (message.active) {
          startAltCapture();
        } else {
          stopAltCapture();
        }
        return;
      }

      if (message.type === "chart-control") {
        if (state.signalHeatmapEnabled) {
          invalidateSignalHeatmap("Đang đổi khung biểu đồ...");
          scheduleSignalHeatmapRefresh(220);
        }
        return;
      }

      if (message.type === "chart-geometry-change") {
        if (state.signalHeatmapEnabled) {
          invalidateSignalHeatmap("Đang cập nhật vị trí tín hiệu...");
          scheduleSignalHeatmapRefresh(140);
        }
        return;
      }

      if (message.type !== "chart-click") {
        return;
      }

      const host = resolveDockHost();
      if (!host) {
        return;
      }

      const frameRect = frame.getBoundingClientRect();
      const clientX = frameRect.left + Number(message.clientX || 0);
      const clientY = frameRect.top + Number(message.clientY || 0);
      const chartRect = getInteractiveChartRect(frameRect);

      if (!message.hasCandle || !pointInRect(clientX, clientY, chartRect)) {
        showToast("Chưa trúng vùng nến", "Bấm trong vùng giá và sát thân/râu nến để FinPilot đọc OHLCV.");
        return;
      }

      state.dockHost = host;
      state.lastOverlayRect = chartRect;
      const clickEvent = {
        clientX,
        clientY,
        altKey: true,
        button: 0
      };
      const requestId = beginAnalysisRequest(clickEvent, "frame-click");

      const fallbackOptions = {
        frameSymbol: message.symbol,
        frameChartContext: message.chartContext
      };

      if (requestTradingViewExtraction(clickEvent, chartRect, "frame-click", requestId, fallbackOptions)) {
        return;
      }

      completeAnalysisRequest(requestId);
    });
  }

  function wireTradingViewBars() {
    const bridge = window.FinPilotTradingViewBridge;
    if (bridge?.subscribe && !state.signalBridgeUnsubscribe) {
      state.signalBridgeUnsubscribe = bridge.subscribe((event) => {
        if (event?.type === "bars") {
          handleTradingViewBars(event.payload);
        } else if (event?.type === "signals") {
          handleSignalHeatmapPayload(event.payload);
          handleSetupBarClosePayload(event.payload);
        }
      });
    } else if (!bridge?.subscribe) {
      window.addEventListener("finpilot:tradingview-bars", (event) => {
        handleTradingViewBars(event.detail);
      });
      window.addEventListener("finpilot:tradingview-signals", (event) => {
        handleSignalHeatmapPayload(event.detail);
        handleSetupBarClosePayload(event.detail);
      });
    }
    window.addEventListener("finpilot:tradingview-miss", (event) => {
      handleTradingViewMiss(event.detail);
    });
  }

  function toggleSignalHeatmap() {
    state.signalHeatmapEnabled = !state.signalHeatmapEnabled;
    state.panelMenuOpen = false;
    if (state.signalHeatmapEnabled) {
      startSignalHeatmap();
      showToast("Đang đánh dấu tối đa 3 nến đáng chú ý trên chart");
      return;
    }
    stopSignalHeatmap();
    showToast("Đã tắt tín hiệu trên chart");
  }

  function startSignalHeatmap() {
    wireSignalHeatmapObservers();
    showSignalHeatmapStatus("Đang đọc biểu đồ...");
    if (!state.signalInterval) {
      state.signalInterval = window.setInterval(() => {
        if (document.visibilityState === "visible") {
          scheduleSignalHeatmapRefresh(0);
        }
      }, 5000);
    }
    scheduleSignalHeatmapRefresh(0);
  }

  function stopSignalHeatmap() {
    if (state.signalInterval) {
      window.clearInterval(state.signalInterval);
      state.signalInterval = null;
    }
    if (state.signalRefreshTimer) {
      window.clearTimeout(state.signalRefreshTimer);
      state.signalRefreshTimer = null;
    }
    abortSignalSnapshotRequest();
    state.signalPayload = null;
    state.signalMarkers = [];
    state.signalStatus = "";
    renderSignalControlsOnly();
  }

  function invalidateSignalHeatmap(message = "Đang cập nhật tín hiệu...") {
    abortSignalSnapshotRequest();
    state.signalPayload = null;
    state.signalMarkers = [];
    if (state.signalHeatmapEnabled && document.visibilityState === "visible") {
      showSignalHeatmapStatus(message);
      return;
    }
    renderSignalControlsOnly();
  }

  function isSignalChartInteraction(event) {
    if (!event || getRoot()?.contains(event.target)) {
      return false;
    }
    const clientX = Number(event.clientX);
    const clientY = Number(event.clientY);
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
      return false;
    }
    const host = resolveDockHost();
    const rect = getInteractiveChartRect(findChartRect(host || document.body, { allowFallback: false }));
    return Boolean(rect
      && clientX >= rect.left
      && clientX <= rect.right
      && clientY >= rect.top
      && clientY <= rect.bottom);
  }

  function isSignalChartControlInteraction(event) {
    const target = event?.target instanceof Element ? event.target : null;
    const root = getRoot();
    const host = resolveDockHost();
    if (!target || !host || root?.contains(target) || !host.contains(target)) {
      return false;
    }

    if (!isCompactSignalChartControlTarget(target)) {
      return false;
    }
    const rect = target.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    return rect.left < hostRect.left + hostRect.width * 0.72;
  }

  function isCompactSignalChartControlTarget(target) {
    let candidate = target instanceof Element ? target : null;
    for (let depth = 0; candidate && depth < 5; depth += 1) {
      const text = String(candidate.textContent || "").trim().replace(/\s+/g, "").toUpperCase();
      if (SIGNAL_CHART_CONTROL_LABELS.has(text)) {
        const rect = candidate.getBoundingClientRect();
        return rect.width > 8 && rect.width <= 110 && rect.height > 8 && rect.height <= 64;
      }
      candidate = candidate.parentElement;
    }
    return false;
  }

  function wireSignalHeatmapObservers() {
    if (state.signalObserversWired) {
      return;
    }
    state.signalObserversWired = true;
    const refreshAfterGeometryChange = () => {
      invalidateSignalHeatmap();
      scheduleSignalHeatmapRefresh(160);
    };
    const refreshAfterChartInteraction = (event) => {
      if (isSignalChartInteraction(event)) {
        refreshAfterGeometryChange();
      }
    };
    const refreshAfterChartControl = (event) => {
      if (isSignalChartControlInteraction(event)) {
        invalidateSignalHeatmap("Đang đổi khung biểu đồ...");
        scheduleSignalHeatmapRefresh(220);
      }
    };
    window.addEventListener("resize", refreshAfterGeometryChange, { passive: true });
    document.addEventListener("pointerdown", refreshAfterChartControl, true);
    document.addEventListener("wheel", refreshAfterChartInteraction, { passive: true, capture: true });
    document.addEventListener("pointerup", refreshAfterChartInteraction, true);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        invalidateSignalHeatmap();
        scheduleSignalHeatmapRefresh(0);
      } else {
        hideSignalHeatmap();
      }
    });
  }

  function scheduleSignalHeatmapRefresh(delayMs = 120) {
    if (!state.signalHeatmapEnabled) {
      return;
    }
    window.clearTimeout(state.signalRefreshTimer);
    state.signalRefreshTimer = window.setTimeout(() => {
      state.signalRefreshTimer = null;
      requestSignalHeatmapSnapshot();
    }, Math.max(0, delayMs));
  }

  function requestSignalHeatmapSnapshot() {
    if (!state.signalHeatmapEnabled || document.visibilityState !== "visible") {
      return;
    }
    const bridge = window.FinPilotTradingViewBridge;
    if (!bridge?.requestSignalSnapshot || !positionSignalHeatmapLayer()) {
      showSignalHeatmapStatus("Chưa thấy biểu đồ để đọc tín hiệu");
      return;
    }
    if (state.signalRequestInFlight) {
      state.signalRefreshQueued = true;
      return;
    }
    syncActiveSymbolFromPage();
    state.signalLastRequestAt = Date.now();
    state.signalRequestId = bridge.requestSignalSnapshot();
    if (!state.signalRequestId) {
      showSignalHeatmapStatus("Không tạo được yêu cầu đọc biểu đồ");
      return;
    }
    state.signalRequestInFlight = Boolean(state.signalRequestId);
    state.signalBestPayload = null;
    state.signalBestScore = Number.NEGATIVE_INFINITY;
    state.signalStatus = "";
    state.signalRequestTimer = window.setTimeout(() => {
      finishSignalSnapshotRequest(
        state.signalBestPayload,
        state.signalBestPayload ? "" : (state.signalStatus || "Biểu đồ phản hồi quá chậm")
      );
    }, 2600);
  }

  function handleSignalHeatmapPayload(payload) {
    if (!state.signalHeatmapEnabled || !payload || payload.request_id !== state.signalRequestId) {
      return;
    }
    const responseSymbol = normalizeTicker(payload.symbol);
    const expectedSymbol = normalizeTicker(state.activeSymbol);
    if (responseSymbol && expectedSymbol && responseSymbol !== expectedSymbol) {
      return;
    }
    if (payload?.frame_context?.visible === false) {
      return;
    }
    if (!Array.isArray(payload.bars) || payload.bars.length < 21) {
      state.signalStatus = "Chưa đủ dữ liệu để đánh dấu";
      return;
    }
    if (!hasValidSignalVisualMapping(payload)) {
      state.signalStatus = "Biểu đồ chưa cung cấp vị trí nến";
      return;
    }
    const score = scoreSignalFrameCandidate(payload);
    if (score > state.signalBestScore) {
      state.signalBestScore = score;
      state.signalBestPayload = payload;
    }
    window.clearTimeout(state.signalResponseTimer);
    state.signalResponseTimer = window.setTimeout(() => {
      finishSignalSnapshotRequest(state.signalBestPayload);
    }, payload.frame_kind === "tradingview-frame" ? 140 : 240);
  }

  function scoreSignalFrameCandidate(payload) {
    let score = payload?.frame_kind === "tradingview-frame" ? 20 : 0;
    if (payload?.frame_context?.visible) {
      score += 8;
    }
    if (payload?.frame_context?.is_top) {
      score -= 4;
    }
    const frameRect = payload?.frame_context?.rect;
    const host = resolveDockHost();
    const targetRect = getInteractiveChartRect(findChartRect(host || document.body, { allowFallback: false }));
    if (frameRect && targetRect) {
      const overlapWidth = Math.max(0, Math.min(frameRect.left + frameRect.width, targetRect.right) - Math.max(frameRect.left, targetRect.left));
      const overlapHeight = Math.max(0, Math.min(frameRect.top + frameRect.height, targetRect.bottom) - Math.max(frameRect.top, targetRect.top));
      const targetArea = Math.max(1, targetRect.width * targetRect.height);
      score += Math.min(12, (overlapWidth * overlapHeight / targetArea) * 12);
    }
    score += Math.min(3, (payload?.visual_mapping?.positions?.length || 0) / 100);
    return score;
  }

  function finishSignalSnapshotRequest(payload = null, emptyStatus = "Chưa có snapshot tín hiệu hợp lệ") {
    const requestId = state.signalRequestId;
    window.clearTimeout(state.signalRequestTimer);
    window.clearTimeout(state.signalResponseTimer);
    state.signalRequestTimer = null;
    state.signalResponseTimer = null;
    state.signalRequestId = null;
    state.signalRequestInFlight = false;
    state.signalBestPayload = null;
    state.signalBestScore = Number.NEGATIVE_INFINITY;
    window.FinPilotTradingViewBridge?.releaseRequest?.(requestId);
    if (payload && state.signalHeatmapEnabled) {
      state.signalPayload = payload;
      renderSignalHeatmap();
    } else if (state.signalHeatmapEnabled && emptyStatus) {
      showSignalHeatmapStatus(emptyStatus);
    }
    if (state.signalRefreshQueued && state.signalHeatmapEnabled) {
      state.signalRefreshQueued = false;
      scheduleSignalHeatmapRefresh(0);
    }
  }

  function startSetupBarCloseMonitoring() {
    if (state.setupBarInterval) {
      return;
    }
    state.setupBarInterval = window.setInterval(requestSetupBarCloseSnapshot, 12000);
    window.setTimeout(requestSetupBarCloseSnapshot, 600);
  }

  function requestSetupBarCloseSnapshot() {
    if (
      state.setupBarRequestId
      || state.signalRequestInFlight
      || document.visibilityState !== "visible"
      || !state.radarSettings?.enabled
      || !hasWatchingBarCloseSetupForActiveSymbol()
    ) {
      return;
    }
    const bridge = window.FinPilotTradingViewBridge;
    if (!bridge?.requestSignalSnapshot || !positionSignalHeatmapLayer()) {
      return;
    }
    const requestId = bridge.requestSignalSnapshot();
    if (!requestId) {
      return;
    }
    state.setupBarRequestId = requestId;
    window.clearTimeout(state.setupBarRequestTimer);
    state.setupBarRequestTimer = window.setTimeout(() => {
      bridge.releaseRequest?.(requestId);
      if (state.setupBarRequestId === requestId) {
        state.setupBarRequestId = null;
      }
    }, 4200);
  }

  function handleSetupBarClosePayload(payload) {
    if (!payload || payload.request_id !== state.setupBarRequestId) {
      return;
    }
    const requestId = state.setupBarRequestId;
    state.setupBarRequestId = null;
    window.clearTimeout(state.setupBarRequestTimer);
    state.setupBarRequestTimer = null;
    window.FinPilotTradingViewBridge?.releaseRequest?.(requestId);

    const snapshot = buildLatestClosedBarSnapshot(payload);
    if (!snapshot) {
      return;
    }
    void handleRadarSnapshot(snapshot).catch((error) => {
      console.warn("[FinPilot] Could not evaluate closed-bar setup snapshot", error);
    });
  }

  function hasWatchingBarCloseSetupForActiveSymbol() {
    const activeSymbol = normalizeTicker(state.activeSymbol);
    return Boolean(activeSymbol) && (state.setupPlans || []).some((plan) => (
      plan?.status === "watching"
      && plan.evaluation_mode === "bar_close"
      && normalizeTicker(plan.symbol) === activeSymbol
    ));
  }

  function buildLatestClosedBarSnapshot(payload) {
    const symbol = normalizeTicker(payload?.symbol);
    const bars = (Array.isArray(payload?.bars) ? payload.bars : [])
      .map((bar) => normalizeTradingViewBar(bar, payload))
      .filter(Boolean)
      .sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
    // The last TradingView bar can still be forming, so only the previous bar
    // is eligible for a close-based setup transition.
    const closedBar = bars.length >= 2 ? bars[bars.length - 2] : null;
    const capturedAt = Date.parse(payload?.extracted_at || "");
    if (!symbol || !closedBar || !Number.isFinite(capturedAt)) {
      return null;
    }
    return {
      symbol,
      timeframe: normalizeSetupTimeframeIdentity(payload?.timeframe || closedBar.timeframe),
      price: closedBar.close,
      capturedAt,
      isBarClosed: true,
      barTimestamp: closedBar.timestamp
    };
  }

  function isLatestClosedSignalMarker(marker, payload = state.signalPayload) {
    const snapshot = buildLatestClosedBarSnapshot(payload);
    const markerTime = Date.parse(marker?.selectedBar?.timestamp || "");
    return Boolean(snapshot)
      && Number.isFinite(markerTime)
      && markerTime === Date.parse(snapshot.barTimestamp);
  }

  function abortSignalSnapshotRequest() {
    const requestId = state.signalRequestId;
    window.clearTimeout(state.signalRequestTimer);
    window.clearTimeout(state.signalResponseTimer);
    state.signalRequestTimer = null;
    state.signalResponseTimer = null;
    state.signalRequestId = null;
    state.signalRequestInFlight = false;
    state.signalRefreshQueued = false;
    state.signalBestPayload = null;
    state.signalBestScore = Number.NEGATIVE_INFINITY;
    window.FinPilotTradingViewBridge?.releaseRequest?.(requestId);
  }

  function hasValidSignalVisualMapping(payload) {
    const mapping = payload?.visual_mapping;
    if (!mapping
      || mapping.schema_version !== "finpilot-signal-coordinate-v1"
      || String(mapping.snapshot_id || "") !== String(payload.request_id || "")
      || !Number.isFinite(Number(mapping.plot_width_px))
      || Number(mapping.plot_width_px) <= 1
      || !Array.isArray(mapping.positions)
      || mapping.positions.length === 0) {
      return false;
    }
    return mapping.positions.some((position) => (
      Number.isFinite(Number(position?.x_ratio))
      && Number(position.x_ratio) >= 0
      && Number(position.x_ratio) <= 1
      && (Number.isInteger(Number(position?.index)) || Boolean(position?.timestamp))
    ));
  }

  function positionSignalHeatmapLayer(hostOverride = undefined, payloadOverride = state.signalPayload) {
    const root = getRoot();
    const layer = root?.querySelector(".fp-signal-layer");
    if (!layer) {
      return null;
    }
    const host = hostOverride === undefined ? resolveDockHost() : hostOverride;
    const fallbackRect = getInteractiveChartRect(findChartRect(host, { allowFallback: false }));
    const rect = resolveSignalSnapshotRect(payloadOverride, fallbackRect);
    if (!rect || rect.width < 300 || rect.height < 180) {
      return null;
    }
    layer.style.left = `${Math.round(rect.left)}px`;
    layer.style.top = `${Math.round(rect.top)}px`;
    layer.style.width = `${Math.round(rect.width)}px`;
    layer.style.height = `${Math.round(rect.height)}px`;
    return rect;
  }

  function resolveSignalSnapshotRect(payload, fallbackRect) {
    const mapping = payload?.visual_mapping;
    const chartRect = payload?.chart_rect;
    const frameContext = payload?.frame_context;
    const frameRect = frameContext?.rect;
    const plotLeft = Number(mapping?.plot_left_px);
    const plotWidth = Number(mapping?.plot_width_px);
    const chartLeft = Number(chartRect?.left);
    const chartTop = Number(chartRect?.top);
    const chartHeight = Number(chartRect?.height);
    if (
      !frameRect
      || !Number.isFinite(plotLeft)
      || !Number.isFinite(plotWidth)
      || plotWidth < 300
      || !Number.isFinite(chartTop)
      || !Number.isFinite(chartHeight)
      || chartHeight < 180
    ) {
      return fallbackRect;
    }
    const frameLeft = frameContext.is_top ? 0 : Number(frameRect.left || 0);
    const frameTop = frameContext.is_top ? 0 : Number(frameRect.top || 0);
    const frameWidth = Number(frameRect.width);
    const frameHeight = Number(frameRect.height);
    if (
      !Number.isFinite(frameLeft)
      || !Number.isFinite(frameTop)
      || !Number.isFinite(frameWidth)
      || !Number.isFinite(frameHeight)
      || frameWidth <= 1
      || frameHeight <= 1
    ) {
      return fallbackRect;
    }
    const leftWithChartOffset = frameLeft + (Number.isFinite(chartLeft) ? chartLeft : 0) + plotLeft;
    const leftWithoutChartOffset = frameLeft + plotLeft;
    const frameRight = frameLeft + frameWidth;
    const frameBottom = frameTop + frameHeight;
    const fitsHorizontally = (left) => Number.isFinite(left)
      && left >= frameLeft - 4
      && left + plotWidth <= frameRight + 4
      && left >= -4
      && left + plotWidth <= window.innerWidth + 4;
    const left = [leftWithChartOffset, leftWithoutChartOffset].find(fitsHorizontally);
    const top = frameTop + chartTop;
    if (
      !Number.isFinite(left)
      || !Number.isFinite(top)
      || top < frameTop - 4
      || top + chartHeight > frameBottom + 4
      || top < -4
      || top + chartHeight > window.innerHeight + 4
    ) {
      return fallbackRect;
    }
    const rect = {
      left,
      top,
      width: plotWidth,
      height: chartHeight
    };
    rect.right = rect.left + rect.width;
    rect.bottom = rect.top + rect.height;
    return rect;
  }

  function renderSignalHeatmap() {
    const layer = getRoot()?.querySelector(".fp-signal-layer");
    const rect = positionSignalHeatmapLayer();
    const engine = globalThis.FinPilotSignalEngine;
    if (!layer || !rect || !engine?.buildSignalMarkers || !state.signalPayload) {
      hideSignalHeatmap();
      return;
    }
    const markers = engine.buildSignalMarkers(state.signalPayload, rect.width, { maxMarkers: 3 });
    state.signalMarkers = markers;
    if (!markers.length) {
      showSignalHeatmapStatus("Chưa có tín hiệu đủ rõ");
      return;
    }

    state.signalStatus = "";
    layer.innerHTML = `
      ${renderSignalToolbarHtml(true)}
      ${markers.map((marker, index) => {
        const priority = Number.isInteger(marker.priority) ? marker.priority : index + 1;
        const label = marker.label || (marker.type === "support"
          ? "Lực mua nổi bật"
          : marker.type === "pressure"
            ? "Lực bán nổi bật"
            : "Giằng co đáng chú ý");
        const date = formatCandleTimestamp(marker.selectedBar.timestamp, state.signalPayload.timeframe);
        const range = marker.clustered && marker.startTimestamp !== marker.endTimestamp
          ? `${formatCandleTimestamp(marker.startTimestamp, state.signalPayload.timeframe)} - ${formatCandleTimestamp(marker.endTimestamp, state.signalPayload.timeframe)}`
          : date;
        const title = `${label} · ${range} · ${marker.reason}`;
        const trackedPlan = findWatchingSetupPlan(
          state.signalPayload.symbol || marker.selectedBar?.symbol,
          state.signalPayload.timeframe || marker.selectedBar?.timeframe,
          marker.selectedBar?.timestamp
        );
        const canTrackLive = isLatestClosedSignalMarker(marker, state.signalPayload);
        return `
          <div class="fp-signal-marker-wrap${trackedPlan ? " fp-setup-tracked" : ""}"
            style="left:${(marker.xRatio * 100).toFixed(3)}%;--fp-signal-strength:${Math.max(0.35, marker.score / 8).toFixed(2)};--fp-signal-rail-height:${Math.round(Math.max(120, Math.min(320, rect.height * 0.58)))}px">
            <button class="fp-signal-marker fp-signal-marker-${marker.type}${marker.isPrimary ? " fp-signal-marker-primary" : ""}" type="button"
              data-marker-index="${index}"
              data-priority="${priority}"
              aria-label="${escapeHtml(title)}"
              title="${escapeHtml(title)}">
              <span class="fp-signal-rail" aria-hidden="true"></span>
              <span class="fp-signal-stem" aria-hidden="true"></span>
              <span class="fp-signal-beacon" aria-hidden="true"><b class="fp-signal-rank">${priority}</b></span>
            </button>
            <button class="fp-signal-track${trackedPlan ? " fp-active" : ""}" type="button"
              data-marker-index="${index}"
              aria-label="${trackedPlan ? "Setup đang được theo dõi" : canTrackLive ? "Theo dõi setup này" : "Tín hiệu lịch sử chỉ để xem lại"}"
              title="${trackedPlan ? "Đang theo dõi" : canTrackLive ? "Theo dõi setup" : "Không theo dõi lại tín hiệu lịch sử"}"
              ${trackedPlan || !canTrackLive ? "disabled" : ""}>${trackedPlan ? "✓" : canTrackLive ? "+" : "·"}</button>
          </div>
        `;
      }).join("")}
    `;
    layer.classList.remove("fp-hidden");
  }

  function showSignalHeatmapStatus(message) {
    const layer = getRoot()?.querySelector(".fp-signal-layer");
    const rect = positionSignalHeatmapLayer();
    if (!state.signalHeatmapEnabled || !layer || !rect) {
      hideSignalHeatmap();
      return;
    }
    state.signalStatus = String(message || "");
    state.signalMarkers = [];
    layer.innerHTML = `${renderSignalToolbarHtml(true)}<div class="fp-signal-status" role="status">${escapeHtml(state.signalStatus)}</div>`;
    layer.classList.remove("fp-hidden");
  }

  function renderSignalToolbarHtml(showLegend = state.signalHeatmapEnabled) {
    return `
      <div class="fp-signal-toolbar${showLegend ? " fp-signal-toolbar-active" : ""}">
        <button class="fp-signal-chart-toggle" type="button" aria-pressed="${state.signalHeatmapEnabled}" aria-label="${state.signalHeatmapEnabled ? "Tắt tín hiệu trên chart" : "Bật tín hiệu trên chart"}">
          <i aria-hidden="true"></i>
          <span>Tín hiệu</span>
          <strong>${state.signalHeatmapEnabled ? "ON" : "OFF"}</strong>
        </button>
        ${showLegend ? `
          <div class="fp-signal-legend" aria-label="Chú giải tín hiệu">
            <span title="Lực mua nổi bật"><i class="fp-signal-dot fp-signal-dot-support"></i>Mua</span>
            <span title="Lực bán nổi bật"><i class="fp-signal-dot fp-signal-dot-pressure"></i>Bán</span>
            <span title="Giằng co đáng chú ý"><i class="fp-signal-dot fp-signal-dot-contested"></i>Giằng co</span>
            <em>1 xem trước</em>
          </div>
        ` : ""}
      </div>
    `;
  }

  function renderSignalControlsOnly(hostOverride = null) {
    const layer = getRoot()?.querySelector(".fp-signal-layer");
    const rect = positionSignalHeatmapLayer(hostOverride);
    if (!layer || !rect || document.visibilityState !== "visible") {
      hideSignalHeatmap();
      return;
    }
    layer.innerHTML = renderSignalToolbarHtml(false);
    layer.classList.remove("fp-hidden");
  }

  function syncSignalChartControls(host) {
    const layer = getRoot()?.querySelector(".fp-signal-layer");
    if (!layer || document.visibilityState !== "visible") {
      hideSignalHeatmap();
      return;
    }
    let signalHost = host || null;
    let signalRect = positionSignalHeatmapLayer(signalHost);
    if (!signalRect && signalHost !== null) {
      signalHost = null;
      signalRect = positionSignalHeatmapLayer(signalHost);
    }
    if (!signalRect) {
      hideSignalHeatmap();
      return;
    }
    if (state.signalHeatmapEnabled) {
      const toggle = layer.querySelector(".fp-signal-chart-toggle");
      if (toggle) {
        toggle.setAttribute("aria-pressed", "true");
        toggle.querySelector("strong").textContent = "ON";
        layer.classList.remove("fp-hidden");
      }
      return;
    }
    const toggle = layer.querySelector(".fp-signal-chart-toggle");
    if (!toggle || toggle.getAttribute("aria-pressed") !== "false" || layer.querySelector(".fp-signal-legend")) {
      renderSignalControlsOnly(signalHost);
      return;
    }
    layer.classList.remove("fp-hidden");
  }

  function hideSignalHeatmap() {
    const layer = getRoot()?.querySelector(".fp-signal-layer");
    if (layer) {
      layer.classList.add("fp-hidden");
    }
  }

  function resolveSignalMarkerSelection(markerIndex) {
    const marker = Number.isInteger(markerIndex) ? state.signalMarkers[markerIndex] : null;
    const payload = state.signalPayload;
    if (!marker || !payload) {
      return null;
    }
    const normalizedBars = (payload.bars || [])
      .map((bar) => normalizeTradingViewBar(bar, payload))
      .filter(Boolean)
      .sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
    const selectedTime = Date.parse(marker.selectedBar?.timestamp);
    const selected = normalizedBars.find((bar) => (
      Number.isInteger(marker.selectedBar?.index) && bar.index === marker.selectedBar.index
    )) || normalizedBars.find((bar) => Date.parse(bar.timestamp) === selectedTime);
    if (!selected || !Number.isFinite(selectedTime)) {
      return null;
    }
    const historicalBars = normalizedBars.filter((bar) => Date.parse(bar.timestamp) <= selectedTime);
    const symbol = normalizeTicker(payload.symbol || selected.symbol) || state.activeSymbol;
    const syntheticPayload = {
      ...payload,
      request_id: `signal-marker-${Date.now()}`,
      symbol,
      clicked_candle: { ...selected, symbol },
      sliding_window: historicalBars.slice(-15).map((bar) => ({ ...bar, symbol })),
      analysis_history: historicalBars.map((bar) => ({ ...bar, symbol })),
      all_returned_bars_count: historicalBars.length,
      diagnostics: {
        ...(payload.diagnostics || {}),
        signalMarker: true,
        signalType: marker.type,
        battleState: marker.battleState || null,
        noFutureData: true
      }
    };
    const context = buildTradingViewCandleContext(syntheticPayload);
    if (!context.selected) {
      return null;
    }
    const news = getRelevantNews(symbol, context.selected.timestamp);
    const iboardContext = collectIboardContext(resolveDockHost());
    const analysis = buildTradingViewCandleAnalysis(symbol, context, syntheticPayload, news);
    const aiPayload = buildTradingViewAiPayload(symbol, context, news);
    return { marker, payload, context, news, iboardContext, analysis, aiPayload, syntheticPayload, symbol };
  }

  function handleSignalMarkerClick(markerElement) {
    const markerIndex = Number(markerElement?.dataset?.markerIndex);
    const selection = resolveSignalMarkerSelection(markerIndex);
    if (!selection) {
      showToast("Chưa đọc được setup trong vùng này");
      return;
    }
    const { context, news, iboardContext, analysis, aiPayload, syntheticPayload, symbol } = selection;
    const markerRect = markerElement.getBoundingClientRect();
    const markerCenterX = markerRect.left + markerRect.width / 2;
    const openToLeft = markerCenterX > window.innerWidth * 0.62;
    const eventPoint = {
      clientX: openToLeft
        ? markerRect.left - WIDGET_SIZE.width - WIDGET_SIZE.gap * 2
        : markerRect.right,
      clientY: markerRect.top - WIDGET_SIZE.height - WIDGET_SIZE.gap * 2,
      altKey: false,
      button: 0
    };
    state.activeSymbol = symbol;
    state.selectedTimestamp = context.selected.timestamp;
    state.lastTvPayload = syntheticPayload;
    state.lastIboardContext = iboardContext;
    state.lastAiPayload = aiPayload;
    window.__finpilotLastAiPayload = aiPayload;
    refreshSymbolChip();
    showRipple(markerCenterX, markerRect.top + markerRect.height / 2);
    showWidget(eventPoint, analysis, context, news, iboardContext, null);
    state.currentWidget.signalMarkerRect = {
      left: markerRect.left,
      right: markerRect.right,
      top: markerRect.top,
      bottom: markerRect.bottom
    };
    positionWidgetNearSignalMarker(getRoot()?.querySelector(".fp-widget"), state.currentWidget.signalMarkerRect);
  }

  function handleTradingViewMiss(payload) {
    const requestId = payload?.request_id;
    if (!requestId || !state.pendingTvRequests.has(requestId)) {
      return;
    }

    const pending = state.pendingTvRequests.get(requestId);
    if (!isActiveAnalysisRequest(pending.analysisRequestId)) {
      return;
    }
    // Ignore miss responses. SSI can send empty/miss events from outer frames
    // before the blob TradingView frame returns the real OHLCV payload.
  }

  function handleTradingViewBars(payload) {
    if (!payload || !payload.clicked_candle) {
      return;
    }

    const pendingCandidate = peekPendingTvRequest(payload.request_id);
    if (!pendingCandidate) {
      return;
    }

    const responseSymbol = normalizeTicker(payload.symbol || payload.clicked_candle?.symbol);
    const expectedSymbol = normalizeTicker(pendingCandidate.expectedSymbol);
    if (responseSymbol && expectedSymbol && responseSymbol !== expectedSymbol) {
      return;
    }

    const pending = resolvePendingTvRequest(payload.request_id);
    if (!pending) {
      return;
    }

    const analysisRequestId = pending?.analysisRequestId || null;
    if (pending.isCluster) {
      void handleTradingViewClusterBars(payload, pending, analysisRequestId);
      return;
    }

    const eventPoint = payload.top_click || pending?.event || payload.click || null;
    const clickEvent = {
      clientX: Number(eventPoint?.x ?? eventPoint?.clientX ?? window.innerWidth / 2),
      clientY: Number(eventPoint?.y ?? eventPoint?.clientY ?? window.innerHeight / 2),
      altKey: true,
      button: 0
    };

    const context = buildTradingViewCandleContext(payload);
    if (!context.selected) {
      return;
    }

    const host = resolveDockHost();
    const iboardContext = collectIboardContext(host);
    const symbol = context.selected.symbol || payload.symbol || iboardContext?.symbol || state.activeSymbol;
    state.activeSymbol = symbol;
    state.selectedTimestamp = context.selected.timestamp;
    state.lastTvPayload = payload;
    state.lastIboardContext = iboardContext;
    refreshSymbolChip();

    const news = getRelevantNews(symbol, context.selected.timestamp);
    const aiPayload = buildTradingViewAiPayload(symbol, context, news);
    const analysis = buildTradingViewCandleAnalysis(symbol, context, payload, news);
    state.lastAiPayload = aiPayload;
    state.lastTvSuccess = {
      at: Date.now(),
      x: clickEvent.clientX,
      y: clickEvent.clientY
    };
    window.__finpilotLastAiPayload = aiPayload;
    showRipple(clickEvent.clientX, clickEvent.clientY);
    showWidget(clickEvent, analysis, context, news, iboardContext, null);
    completeAnalysisRequest(analysisRequestId);
  }

  function resolvePendingTvRequest(requestId) {
    let pending = requestId ? state.pendingTvRequests.get(requestId) : null;

    if (!pending && state.pendingTvRequests.size > 0) {
      const entries = Array.from(state.pendingTvRequests.entries())
        .sort((a, b) => b[1].createdAt - a[1].createdAt);
      const [fallbackId, fallback] = entries[0];
      if (Date.now() - fallback.createdAt < TV_RESPONSE_TIMEOUT_MS + 6000) {
        pending = fallback;
        requestId = fallbackId;
      }
    }

    if (pending) {
      window.clearTimeout(pending.timer);
      window.clearTimeout(pending.cleanupTimer);
      window.FinPilotTradingViewBridge?.releaseRequest?.(requestId);
      state.pendingTvRequests.delete(requestId);
    }

    return pending;
  }

  function peekPendingTvRequest(requestId) {
    const exact = requestId ? state.pendingTvRequests.get(requestId) : null;
    if (exact) {
      return exact;
    }

    const latest = Array.from(state.pendingTvRequests.values())
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!latest || Date.now() - latest.createdAt >= TV_RESPONSE_TIMEOUT_MS + 6000) {
      return null;
    }

    const requestTimestamp = parseRequestTimestamp(requestId);
    if (requestTimestamp !== null && Math.abs(requestTimestamp - latest.createdAt) > 800) {
      return null;
    }
    return latest;
  }

  function parseRequestTimestamp(requestId) {
    const match = String(requestId || "").match(/^[a-z-]+-(\d{13})-/i);
    const timestamp = match ? Number(match[1]) : NaN;
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  function isDuplicateTvMiss(clientX, clientY) {
    const success = state.lastTvSuccess;
    if (!success || Date.now() - success.at > 700) {
      return false;
    }
    if (!isFiniteNumber(clientX) || !isFiniteNumber(clientY)) {
      return false;
    }
    return Math.hypot(clientX - success.x, clientY - success.y) <= 20;
  }

  function beginAnalysisRequest(event, trigger) {
    const requestId = `analysis-${Date.now()}-${++state.requestSeq}`;
    state.activeRequestId = requestId;
    syncActiveSymbolFromPage();
    // Do not show a loading card until a real candle has been captured.
    // A blank chart click must stay silent instead of flashing "analyzing".
    return requestId;
  }

  function isActiveAnalysisRequest(requestId) {
    return !requestId || state.activeRequestId === requestId;
  }

  function completeAnalysisRequest(requestId) {
    if (requestId && state.activeRequestId === requestId) {
      state.activeRequestId = null;
    }
    window.clearTimeout(state.loadingTimer);
    state.loadingTimer = null;
  }

  function syncActiveSymbolFromPage() {
    const host = state.dockHost || findDetailModalHost(getRoot());
    const symbol = inferSymbolFromTradingViewFrame()
      || inferSymbolFromText(host?.textContent || "")
      || inferSymbolFromPage();
    if (!symbol) {
      return;
    }
    state.activeSymbol = symbol;
    refreshSymbolChip();
  }

  function buildTradingViewCandleContext(payload) {
    const selected = normalizeTradingViewBar(payload.clicked_candle, payload);
    const candles = (payload.sliding_window || [])
      .map((bar) => normalizeTradingViewBar(bar, payload))
      .filter(Boolean);
    const analysisHistory = (payload.analysis_history || payload.sliding_window || [])
      .map((bar) => normalizeTradingViewBar(bar, payload))
      .filter(Boolean)
      .filter((bar) => !selected || Date.parse(bar.timestamp) <= Date.parse(selected.timestamp));
    const selectedIndex = candles.findIndex((candle) => candle.timestamp === selected?.timestamp);
    const marketContext = calculateMarketContext(analysisHistory, selected);

    return {
      selected,
      candles,
      analysisHistory,
      marketContext,
      selectedIndex: selectedIndex >= 0 ? selectedIndex : 0,
      windowStartIndex: 0,
      windowEndIndex: Math.max(0, candles.length - 1),
      source: "tv-memory",
      timeframe: payload.timeframe || DEFAULT_TIMEFRAME,
      diagnostics: payload.diagnostics || {}
    };
  }

  function buildTradingViewClusterContext(payload) {
    const rawClusterBars = Array.isArray(payload.cluster_bars) ? payload.cluster_bars : [];
    const symbol = normalizeTicker(payload.symbol || payload.cluster_end_candle?.symbol || payload.clicked_candle?.symbol)
      || state.activeSymbol;
    const timeframe = payload.timeframe || payload.cluster_end_candle?.timeframe || DEFAULT_TIMEFRAME;
    const clusterBars = rawClusterBars
      .map((bar) => normalizeTradingViewBar({ ...bar, symbol, timeframe }, payload))
      .filter(Boolean)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

    if (clusterBars.length < 2) {
      return null;
    }

    const start = normalizeTradingViewBar(payload.cluster_start_candle, payload) || clusterBars[0];
    const end = normalizeTradingViewBar(payload.cluster_end_candle, payload) || clusterBars[clusterBars.length - 1];
    const endTime = Date.parse(end.timestamp);
    const analysisHistory = (payload.analysis_history || payload.sliding_window || [])
      .map((bar) => normalizeTradingViewBar({ ...bar, symbol, timeframe }, payload))
      .filter(Boolean)
      .filter((bar) => Date.parse(bar.timestamp) <= endTime)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
      .slice(-AI_HISTORY_BARS);
    const marketContext = calculateMarketContext(analysisHistory, end);
    const battleContext = buildClusterBattleContext(clusterBars, analysisHistory, marketContext);
    const news = getRelevantNewsForRange(symbol, start.timestamp, end.timestamp);

    return {
      symbol,
      timeframe,
      start,
      end,
      clusterBars,
      battleContext,
      context: {
        selected: end,
        candles: clusterBars,
        analysisHistory,
        marketContext,
        battleContext,
        source: "tv-cluster",
        timeframe,
        diagnostics: payload.diagnostics || {}
      },
      news,
      meta: news.length > 0
        ? `Nguồn: TradingView chart memory · cụm nến · ${getUsableNewsForAi(news, symbol).length} tin đủ điều kiện`
        : "Nguồn: TradingView chart memory · cụm nến"
    };
  }

  function normalizeTradingViewBar(bar, payload) {
    if (!bar) {
      return null;
    }

    const timestamp = bar.timestamp || null;
    const open = firstFinite(bar.open);
    const high = firstFinite(bar.high);
    const low = firstFinite(bar.low);
    const close = firstFinite(bar.close);
    const volume = firstFinite(bar.volume);

    if (!timestamp || open === null || high === null || low === null || close === null) {
      return null;
    }

    return {
      symbol: bar.symbol || payload.symbol || state.activeSymbol,
      timeframe: bar.timeframe || payload.timeframe || DEFAULT_TIMEFRAME,
      timestamp,
      open,
      high,
      low,
      close,
      volume,
      index: Number.isInteger(bar.index) ? bar.index : null,
      mappingMethod: bar.mapping_method || null
    };
  }

  function buildCandleBattleContext(context) {
    const engine = globalThis.FinPilotCandleBattleEngine;
    if (!engine?.analyzeCandle || !context?.selected) {
      return null;
    }
    return engine.analyzeCandle(
      context.selected,
      context.analysisHistory || context.candles || [],
      { marketContext: context.marketContext || createEmptyMarketContext() }
    );
  }

  function buildClusterBattleContext(clusterBars, historyBars, marketContext) {
    const engine = globalThis.FinPilotCandleBattleEngine;
    if (!engine?.analyzeCluster || !Array.isArray(clusterBars) || clusterBars.length < 2) {
      return null;
    }
    return engine.analyzeCluster(clusterBars, historyBars || [], { marketContext: marketContext || {} });
  }

  function buildTradingViewAiPayload(symbol, context, news) {
    const selectedTimestamp = context.selected?.timestamp || null;
    const payloadSymbol = normalizeTicker(symbol) || symbol;
    const normalizePayloadBar = (bar) => bar ? { ...bar, symbol: payloadSymbol } : bar;
    return {
      schema_version: "finpilot-context-v2",
      symbol: payloadSymbol,
      timeframe: context.timeframe || DEFAULT_TIMEFRAME,
      conversation_context: buildConversationContextForAi(),
      clicked_candle: normalizePayloadBar(context.selected),
      battle_context: context.battleContext || buildCandleBattleContext(context),
      local_bars: (context.candles || []).filter(
        (bar) => !selectedTimestamp || Date.parse(bar.timestamp) <= Date.parse(selectedTimestamp)
      ).map(normalizePayloadBar),
      market_context: context.marketContext || createEmptyMarketContext(),
      historical_news: (news || []).filter(
        (item) => {
          const publishedAt = Date.parse(item.published_at || item.timestamp);
          return !selectedTimestamp || (Number.isFinite(publishedAt) && publishedAt <= Date.parse(selectedTimestamp));
        }
      ),
      audit: {
        no_future_data: true,
        latest_allowed_timestamp: selectedTimestamp,
        timezone: "Asia/Ho_Chi_Minh",
        clicked_time_local: selectedTimestamp
          ? formatCandleTimestamp(selectedTimestamp, context.timeframe || DEFAULT_TIMEFRAME)
          : null,
        detailed_bar_count: context.candles?.length || 0,
        indicator_lookback_bars: context.marketContext?.lookback_bars || 0,
        source: "tradingview-chart-memory"
      }
    };
  }

  function buildCandleBattleHistoryEvidence(analysis, context, news, captureMethod) {
    const selected = context?.selected || null;
    if (!selected?.timestamp) {
      return null;
    }

    const sourcePayload = buildTradingViewAiPayload(
      selected.symbol || analysis?.symbol,
      context,
      news
    );
    const selectedTimestamp = sourcePayload.clicked_candle?.timestamp || null;
    const cutoffTime = Date.parse(selectedTimestamp);
    if (!selectedTimestamp || !Number.isFinite(cutoffTime)) {
      return null;
    }

    const symbol = normalizeTicker(sourcePayload.symbol || selected.symbol)
      || sourcePayload.symbol
      || selected.symbol;
    const timeframe = sourcePayload.timeframe || selected.timeframe || DEFAULT_TIMEFRAME;
    const isAtOrBeforeCutoff = (bar) => {
      const timestamp = Date.parse(bar?.timestamp);
      return Number.isFinite(timestamp) && timestamp <= cutoffTime;
    };
    const compactBar = (bar) => compactCandle({ ...bar, timeframe: bar?.timeframe || timeframe }, symbol);
    const availableHistory = (context.analysisHistory || context.candles || [])
      .filter(Boolean)
      .filter(isAtOrBeforeCutoff)
      .slice()
      .sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
    const historyBars = availableHistory.slice(-40);
    const localBars = (sourcePayload.local_bars || [])
      .filter(Boolean)
      .filter(isAtOrBeforeCutoff)
      .slice()
      .sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp))
      .slice(-15);
    const market = analysis?.market_context || sourcePayload.market_context || createEmptyMarketContext();
    const battle = analysis?.battle_context || sourcePayload.battle_context || {};
    const battleShift = battle?.battle_shift || null;
    const clipText = (value, maxLength) => String(value || "").trim().slice(0, maxLength);
    const newsItems = getUsableNewsForAi(sourcePayload.historical_news, symbol)
      .filter((item) => {
        const publishedAt = Date.parse(item?.published_at || item?.timestamp);
        return Number.isFinite(publishedAt) && publishedAt <= cutoffTime;
      })
      .slice(0, 3)
      .map((item) => ({
        published_at: item.published_at || item.timestamp || null,
        source_name: clipText(item.source_name || "Nguồn tin", 80),
        title: clipText(item.title, 240),
        summary: clipText(item.summary, 500),
        category: clipText(item.category || "unknown", 60),
        relevance: clipText(item.relevance || "unknown", 60),
        source_url: clipText(item.source_url, 800) || null
      }));
    const payload = {
      schema_version: "finpilot-chat-deep-dive-v1",
      symbol,
      timeframe,
      selected_candle: compactBar(sourcePayload.clicked_candle),
      battle_context: {
        available: Boolean(battle.available),
        state: battle.state || null,
        side: battle.side || null,
        label: battle.label || null,
        intensity: battle.intensity || null,
        intensity_label: battle.intensity_label || null,
        observation: battle.observation || null,
        interpretation: battle.interpretation || null,
        battle_shift: battleShift ? {
          available: Boolean(battleShift.available),
          actionable: Boolean(battleShift.actionable),
          status: battleShift.status || "unavailable",
          prior_side: battleShift.prior_side || null,
          current_side: battleShift.current_side || null,
          lookback_bars: Number.isFinite(battleShift.lookback_bars) ? battleShift.lookback_bars : 0,
          prior_streak: Number.isFinite(battleShift.prior_streak) ? battleShift.prior_streak : 0,
          current_streak: Number.isFinite(battleShift.current_streak) ? battleShift.current_streak : 0,
          confidence: battleShift.confidence || "low",
          label: clipText(battleShift.label, 180),
          interpretation: clipText(battleShift.interpretation, 420)
        } : null,
        evidence: (Array.isArray(battle.evidence) ? battle.evidence : []).slice(0, 4).map((item) => ({
          code: item.code || null,
          label: item.label || null,
          direction: item.direction || null
        })),
        confirmation: battle.confirmation?.label ? { label: battle.confirmation.label } : null,
        invalidation: battle.invalidation?.label ? { label: battle.invalidation.label } : null
      },
      local_window: localBars.map(compactBar),
      history_context: {
        bars: historyBars.map(compactBar),
        summary: buildHistorySummary(historyBars, sourcePayload.clicked_candle, market),
        available_bars: availableHistory.length,
        stored_bars: historyBars.length
      },
      computed_context: {
        ...market,
        selected_stats: buildSelectedCandleStats(historyBars, sourcePayload.clicked_candle)
      },
      news_context: {
        status: newsItems.length > 0 ? "available_news" : "disabled_demo",
        available_items: newsItems.length,
        items: newsItems,
        instruction: "Chỉ gồm tin hợp lệ có thời điểm xuất bản không sau selected_candle."
      },
      provenance: {
        primary_source: sourcePayload.audit?.source || "tradingview-chart-memory",
        analysis_source: analysis?.source || "tv-memory",
        capture_method: captureMethod || "chart-selection"
      },
      audit: {
        no_future_data: true,
        latest_allowed_timestamp: selectedTimestamp,
        timezone: sourcePayload.audit?.timezone || "Asia/Ho_Chi_Minh",
        clicked_time_local: sourcePayload.audit?.clicked_time_local || null,
        local_bar_count: localBars.length,
        history_bar_count: historyBars.length,
        history_available_bar_count: availableHistory.length,
        history_truncated: availableHistory.length > historyBars.length,
        source: sourcePayload.audit?.source || "tradingview-chart-memory"
      }
    };

    return buildChatEvidence({
      type: "local_historical_candle_payload",
      source: "TradingView chart memory",
      question: null,
      payload
    });
  }

  function findFrameByWindow(sourceWindow) {
    return Array.from(document.querySelectorAll("iframe"))
      .find((iframe) => iframe.contentWindow === sourceWindow) || null;
  }

  function startDockTracking() {
    syncDockHost();
    if (!state.dockObserver && document.body) {
      state.dockObserver = new MutationObserver(() => scheduleDockSync(500));
      state.dockObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style", "hidden", "aria-hidden"]
      });
    }
    if (!state.dockObserversWired) {
      state.dockObserversWired = true;
      window.addEventListener("resize", () => scheduleDockSync(60), { passive: true });
      window.addEventListener("scroll", () => scheduleDockSync(80), { passive: true, capture: true });
    }
    window.clearInterval(state.dockTimer);
    state.dockTimer = window.setInterval(() => scheduleDockSync(0), 5000);
  }

  function scheduleDockSync(delayMs = 100) {
    if (state.dockRefreshTimer) {
      return;
    }
    state.dockRefreshTimer = window.setTimeout(() => {
      state.dockRefreshTimer = null;
      syncDockHost();
    }, Math.max(0, Number(delayMs) || 0));
  }

  function syncDockHost() {
    const root = getRoot();
    if (!root) {
      return;
    }

    const previousHost = state.dockHost;
    const host = findDetailModalHost(root);
    state.dockHost = host;
    updateDockPosition(host);
    syncSignalChartControls(host);
    if (state.signalHeatmapEnabled && host && host !== previousHost) {
      invalidateSignalHeatmap("Đang đọc biểu đồ...");
      scheduleSignalHeatmapRefresh(120);
    }
  }

  function resolveDockHost() {
    const root = getRoot();
    if (!root) {
      return null;
    }
    if (state.dockHost?.isConnected) {
      updateDockPosition(state.dockHost);
      return state.dockHost;
    }
    syncDockHost();
    return state.dockHost;
  }

  function findDetailModalHost(root) {
    if (!document.body) {
      return null;
    }

    const candidates = Array.from(document.body.querySelectorAll("div,section,article,[role='dialog']"))
      .filter((element) => element !== root && !root.contains(element))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        const text = String(element.textContent || "").slice(0, 1600);
        const foldedText = foldText(text);
        const hasSymbol = Boolean(inferSymbolFromText(text));
        const hasTradingActions = includesAny(foldedText, ["dat lenh", "phan tich co ban"]);
        const hasDetailAction = foldedText.includes("phan tich co ban");
        const hasCompanyTitle = includesAny(foldedText, ["cong ty co phan", "cong ty cp"]);
        const hasDetailTabs = includesAny(foldedText, ["ho so", "co dong", "von va co tuc", "lich su kien", "tai chinh"]);
        const hasPriceHeader = includesAny(foldedText, ["mo cua", "trung binh", "tham chieu"]);
        const hasDetailNumbers = includesAny(foldedText, ["thap/cao", "tong kl", "tran", "san"]);
        const hasChartWords = includesAny(foldedText, ["giao dich", "khop lenh", "do sau", "tin tuc"]);
        const modalLikeSize = rect.width >= Math.min(900, window.innerWidth * 0.58)
          && rect.height >= Math.min(420, window.innerHeight * 0.55)
          && rect.top >= 32
          && rect.top <= window.innerHeight * 0.35
          && rect.left >= 0
          && rect.right <= window.innerWidth + 4
          && rect.bottom <= window.innerHeight + 8;
        const positionScore = ["fixed", "absolute", "sticky"].includes(style.position) ? 3 : 0;
        const modalIdentity = hasDetailAction || hasCompanyTitle || hasDetailTabs;
        const contentScore = (hasSymbol ? 4 : 0) + (hasTradingActions ? 4 : 0) + (hasPriceHeader ? 5 : 0) + (hasDetailNumbers ? 4 : 0) + (hasChartWords ? 2 : 0) + (modalIdentity ? 6 : 0);

        return {
          element,
          rect,
          score: contentScore + positionScore + rect.width * rect.height / 1000000,
          valid: modalLikeSize && modalIdentity && hasPriceHeader && hasDetailNumbers && contentScore >= 20
        };
      })
      .filter((candidate) => candidate.valid)
      .sort((a, b) => {
        const scoreDelta = b.score - a.score;
        if (Math.abs(scoreDelta) > 1) {
          return scoreDelta;
        }
        return (a.rect.width * a.rect.height) - (b.rect.width * b.rect.height);
      });

    return candidates[0]?.element || null;
  }

  function updateDockPosition(host) {
    const root = getRoot();
    if (!root) {
      return;
    }

    if (!host) {
      root.dataset.docked = "false";
      root.style.removeProperty("--fp-toolbar-top");
      root.style.removeProperty("--fp-toolbar-right");
      return;
    }

    const rect = host.getBoundingClientRect();
    const toolbarWidth = 214;
    const headerActionLeft = Array.from(host.querySelectorAll("button, [role='button']"))
      .map((element) => element.getBoundingClientRect())
      .filter((actionRect) =>
        actionRect.width >= 24 &&
        actionRect.height >= 24 &&
        actionRect.left >= rect.left + rect.width * 0.45 &&
        actionRect.top >= rect.top &&
        actionRect.bottom <= rect.top + 90
      )
      .reduce((left, actionRect) => Math.min(left, actionRect.left), Number.POSITIVE_INFINITY);
    const defaultRightGap = Math.max(18, Math.round(window.innerWidth - rect.right + 204));
    const actionSafeRightGap = Number.isFinite(headerActionLeft)
      ? Math.round(window.innerWidth - headerActionLeft + 12)
      : defaultRightGap;
    const rightGap = Math.max(defaultRightGap, actionSafeRightGap);
    const maxRight = Math.max(18, window.innerWidth - rect.left - toolbarWidth - 12);
    const top = Math.max(12, Math.round(rect.top + 14));

    root.dataset.docked = "true";
    root.style.setProperty("--fp-toolbar-top", `${top}px`);
    root.style.setProperty("--fp-toolbar-right", `${Math.min(rightGap, maxRight)}px`);
  }

  function toggleFinPilot() {
    state.enabled = !state.enabled;
    state.captureLocked = false;
    state.altCaptureActive = false;
    stopOverlayTracking();
    hideOverlay();
    hideWidget();
    syncToggleState();
  }

  function syncToggleState() {
    const root = getRoot();
    if (!root) {
      return;
    }
    const toggle = root.querySelector(".fp-toggle");
    const stateLabel = root.querySelector(".fp-toggle-state");

    root.dataset.enabled = String(state.enabled);
    root.dataset.captureLocked = String(state.captureLocked);
    toggle?.setAttribute("aria-pressed", String(state.enabled));
    if (stateLabel) {
      stateLabel.textContent = state.enabled ? "ON" : "OFF";
    }
    root.querySelector(".fp-launcher")?.classList.toggle("fp-disabled", !state.enabled);
  }

  function setDataState(status, detail = "") {
    const root = getRoot();
    if (root) {
      root.dataset.dataState = status;
      root.dataset.demoFixture = state.demoFixtureStatus;
    }
    if (status === "loading") {
      updateSourceBadge("Demo đang nạp", "demo-loading", "Đang kiểm tra fixture demo cục bộ");
    } else if (status === "ready") {
      updateSourceBadge("Demo", "demo", "Dữ liệu demo cục bộ; không phải dữ liệu thị trường thật");
      showLauncherReadyTip();
    } else if (status === "error") {
      updateSourceBadge(
        "Demo tắt",
        "demo-unavailable",
        detail ? `Fixture demo bị tắt: ${detail}. Dữ liệu thật SSI vẫn hoạt động.` : "Fixture demo bị tắt; dữ liệu thật SSI vẫn hoạt động."
      );
    }
  }

  function updateSourceBadge(label, source = "unknown", detail = "") {
    state.sourceBadge = {
      label,
      source,
      detail,
      updatedAt: new Date().toISOString()
    };

    const root = getRoot();
    const launcher = root?.querySelector(".fp-launcher");
    if (launcher) {
      launcher.dataset.source = source;
      launcher.title = detail || "Mở FinPilot";
    }
    if (state.debugOpen) {
      renderDebugPanel();
    }
  }

  function showLauncherReadyTip() {
    const tip = getRoot()?.querySelector(".fp-launcher-ready-tip");
    if (!tip || state.chatOpen) {
      return;
    }
    window.clearTimeout(state.launcherReadyTimer);
    tip.classList.remove("fp-hidden");
    tip.classList.add("fp-visible");
    state.launcherReadyTimer = window.setTimeout(() => {
      tip.classList.remove("fp-visible");
      tip.classList.add("fp-hidden");
    }, 5000);
  }

  function hideLauncherReadyTip() {
    const tip = getRoot()?.querySelector(".fp-launcher-ready-tip");
    window.clearTimeout(state.launcherReadyTimer);
    tip?.classList.remove("fp-visible");
    tip?.classList.add("fp-hidden");
  }

  function toggleDebugPanel() {
    state.debugOpen = !state.debugOpen;
    renderDebugPanel();
  }

  function closeDebugPanel() {
    state.debugOpen = false;
    renderDebugPanel();
  }

  function renderDebugPanel() {
    const root = getRoot();
    const panel = root?.querySelector(".fp-debug-panel");
    if (!panel) {
      return;
    }

    panel.classList.toggle("fp-hidden", !state.debugOpen);
    if (!state.debugOpen) {
      return;
    }

    const current = state.currentWidget || {};
    const context = current.context || {};
    const selected = context.selected || {};
    const memory = state.chatMemory || {};
    const source = state.sourceBadge || {};

    panel.innerHTML = `
      <div class="fp-debug-header">
        <div>
          <div class="fp-debug-title">FinPilot Source</div>
          <div class="fp-debug-subtitle">${escapeHtml(source.detail || "Không có chi tiết")}</div>
        </div>
        <button class="fp-debug-close" type="button" aria-label="Đóng debug">×</button>
      </div>
      <div class="fp-debug-grid">
        <span>Nguồn</span><strong>${escapeHtml(source.label || "--")}</strong>
        <span>Mã</span><strong>${escapeHtml(selected.symbol || memory.lastSymbol || state.activeSymbol || "--")}</strong>
        <span>Ngày</span><strong>${escapeHtml(selected.timestamp ? formatCandleTimestamp(selected.timestamp, context.timeframe) : (memory.lastDateKey ? formatDateKeyVi(memory.lastDateKey) : "--"))}</strong>
        <span>Khung</span><strong>${escapeHtml(context.timeframe || memory.lastTimeframe || DEFAULT_TIMEFRAME)}</strong>
        <span>Nến chi tiết</span><strong>${escapeHtml(String(context.candles?.length || 0))}</strong>
        <span>Bối cảnh</span><strong>${escapeHtml(String(context.marketContext?.lookback_bars || context.analysisHistory?.length || 0))}</strong>
        <span>Chat nhớ</span><strong>${escapeHtml(formatChatMemoryLabel() || "--")}</strong>
      </div>
    `;
  }

  function refreshSymbolChip() {
    // Kept as a tiny sync hook because several data paths update activeSymbol.
    // The visible symbol chip was removed; the selected ticker now lives inside
    // the widget/chat context only.
  }

  function startOverlayTracking() {
    stopOverlayTracking();
    state.overlayTimer = window.setInterval(refreshOverlayPosition, 220);
  }

  function stopOverlayTracking() {
    if (state.overlayTimer) {
      window.clearInterval(state.overlayTimer);
      state.overlayTimer = null;
    }
  }

  function refreshOverlayPosition() {
    if (!state.enabled || (!state.captureLocked && !state.altCaptureActive)) {
      hideOverlay();
      return;
    }

    const host = resolveDockHost();
    if (!host && state.captureLocked) {
      state.captureLocked = false;
      syncToggleState();
    }

    const chartSource = host || document.body;
    const rect = getInteractiveChartRect(findChartRect(chartSource, { allowFallback: false }));
    if (!rect) {
      hideOverlay();
      return;
    }

    state.dockHost = host || state.dockHost;
    state.lastOverlayRect = rect;
    const overlay = getRoot().querySelector(".fp-chart-overlay");
    overlay.classList.remove("fp-hidden");
    overlay.style.left = `${Math.round(rect.left)}px`;
    overlay.style.top = `${Math.round(rect.top)}px`;
    overlay.style.width = `${Math.round(rect.width)}px`;
    overlay.style.height = `${Math.round(rect.height)}px`;
  }

  function hideOverlay() {
    getRoot().querySelector(".fp-chart-overlay").classList.add("fp-hidden");
  }

  function getInteractiveChartRect(rect) {
    if (!rect) {
      return null;
    }

    const leftInset = Math.min(58, Math.max(34, rect.width * 0.055));
    const rightInset = Math.min(78, Math.max(48, rect.width * 0.075));
    const topInset = Math.min(54, Math.max(36, rect.height * 0.075));
    const bottomInset = Math.min(54, Math.max(34, rect.height * 0.075));
    return {
      left: rect.left + leftInset,
      top: rect.top + topInset,
      width: Math.max(0, rect.width - leftInset - rightInset),
      height: Math.max(0, rect.height - topInset - bottomInset)
    };
  }

  function getFrameInteractiveChartRect(rect) {
    if (!rect) {
      return null;
    }

    const alreadyInsideTradingViewPane = window.top !== window.self
      && (rect.left > 20 || rect.top > 20);
    return alreadyInsideTradingViewPane
      ? clampRectToViewport(rect)
      : getInteractiveChartRect(rect);
  }

  function isLikelyFrameCanvasClick(target, chartRect, clientX, clientY) {
    if (!chartRect || !(target instanceof Element)) {
      return false;
    }

    const pricePaneBottom = chartRect.top + chartRect.height * CHART_PRICE_PANE_RATIO;
    const isCanvas = target.tagName === "CANVAS" || Boolean(target.closest("canvas"));
    return isCanvas
      && clientX >= chartRect.left + 8
      && clientX <= chartRect.left + chartRect.width - 8
      && clientY >= chartRect.top
      && clientY <= pricePaneBottom;
  }

  function findChartRect(host = state.dockHost, options = {}) {
    const root = getRoot();
    const scope = host || document;
    const hostRect = host?.getBoundingClientRect();
    const allowFallback = options.allowFallback !== false;
    const selector = [
      "iframe",
      "canvas",
      "svg",
      "[class*='chart' i]",
      "[id*='chart' i]",
      "[class*='trading' i]",
      "[id*='trading' i]",
      "[class*='tv-' i]",
      "[id*='tv-' i]"
    ].join(",");

    const candidates = Array.from(scope.querySelectorAll(selector))
      .filter((element) => !root || !root.contains(element))
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => {
        const insideHost = !hostRect
          || (rect.left >= hostRect.left - 4
            && rect.top >= hostRect.top - 4
            && rect.right <= hostRect.right + 4
            && rect.bottom <= hostRect.bottom + 4);
        const leftChartArea = !hostRect
          || (rect.left < hostRect.left + hostRect.width * 0.68
            && rect.right <= hostRect.left + hostRect.width * 0.78
            && rect.width <= hostRect.width * 0.72);

        return insideHost
          && leftChartArea
          && rect.width >= 420
          && rect.height >= 240
          && rect.bottom > 100
          && rect.right > 240
          && rect.top < window.innerHeight - 80;
      })
      .map(({ element, rect }) => {
        const name = `${element.id || ""} ${String(element.className || "")}`;
        const chartBias = /chart|trading|tv-|technical/i.test(name) ? 1.45 : 1;
        const leftBias = rect.left < window.innerWidth * 0.72 ? 1.18 : 0.82;
        const area = rect.width * rect.height;
        return { rect, score: area * chartBias * leftBias };
      })
      .sort((a, b) => b.score - a.score);

    if (candidates.length > 0) {
      return clampRectToViewport(candidates[0].rect);
    }

    return allowFallback ? fallbackChartRect(host) : null;
  }

  function fallbackChartRect(host = state.dockHost) {
    if (host) {
      const rect = host.getBoundingClientRect();
      const left = Math.max(0, Math.round(rect.left + 40));
      const top = Math.max(0, Math.round(rect.top + Math.max(150, rect.height * 0.2)));
      const width = Math.min(Math.round(rect.width * 0.6), window.innerWidth - left - 340);
      const height = Math.min(Math.round(rect.height * 0.6), window.innerHeight - top - 54);

      if (width >= 420 && height >= 240) {
        return { left, top, width, height };
      }
    }

    const left = 14;
    const top = Math.max(90, Math.round(window.innerHeight * 0.16));
    const width = Math.min(Math.round(window.innerWidth * 0.64), window.innerWidth - 390);
    const height = Math.min(Math.round(window.innerHeight * 0.62), window.innerHeight - top - 92);

    if (width < 420 || height < 240) {
      return null;
    }

    return { left, top, width, height };
  }

  function clampRectToViewport(rect) {
    const left = Math.max(0, rect.left);
    const top = Math.max(0, rect.top);
    const right = Math.min(window.innerWidth, rect.right);
    const bottom = Math.min(window.innerHeight, rect.bottom);
    return {
      left,
      top,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top)
    };
  }

  function pointInRect(x, y, rect) {
    return Boolean(rect)
      && x >= rect.left
      && x <= rect.left + rect.width
      && y >= rect.top
      && y <= rect.top + rect.height;
  }

  function consumeHandledChartEvent(event) {
    if (!event || typeof event.preventDefault !== "function") {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
  }

  function handleClusterPointerDown(event) {
    if (!state.enabled || state.clusterDrag || event.button !== 0 || !event.altKey) {
      return;
    }

    const hit = findClusterHit(event);
    if (!hit || !isLikelyOverlayChartClick(hit.chartRect, event.clientX, event.clientY)) {
      return;
    }

    state.dockHost = hit.host || state.dockHost;
    state.lastOverlayRect = hit.chartRect;
    state.clusterDrag = {
      startX: event.clientX,
      startY: event.clientY,
      endX: event.clientX,
      endY: event.clientY,
      chartRect: hit.chartRect,
      host: hit.host,
      moved: false,
      pointerId: event.pointerId
    };

    try {
      event.target?.setPointerCapture?.(event.pointerId);
    } catch (error) {
      // Pointer capture is best-effort; document-level listeners still handle the drag.
    }

    updateClusterSelection();
    consumeHandledChartEvent(event);
  }

  function handleClusterPointerMove(event) {
    const drag = state.clusterDrag;
    if (!drag) {
      return;
    }

    drag.endX = event.clientX;
    drag.endY = event.clientY;
    drag.moved = drag.moved || Math.hypot(drag.endX - drag.startX, drag.endY - drag.startY) >= 16;
    updateClusterSelection();
    consumeHandledChartEvent(event);
  }

  function handleClusterPointerUp(event) {
    const drag = state.clusterDrag;
    if (!drag) {
      return;
    }

    state.clusterDrag = null;
    hideClusterSelection();

    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    drag.endX = event.clientX;
    drag.endY = event.clientY;

    if (!drag.moved || distance < 24) {
      consumeHandledChartEvent(event);
      runSingleAnalysisFromPointer(drag, event);
      return;
    }

    if (!hasExperienceCapability("clusterAnalysis")) {
      consumeHandledChartEvent(event);
      showToast("Phân tích cụm thuộc Pro", "F0 vẫn hỗ trợ Alt + click để giải thích một cây nến.");
      return;
    }

    state.lastClusterDragAt = Date.now();
    consumeHandledChartEvent(event);
    startClusterAnalysis(clampClusterDragToChart(drag), event);
  }

  function runSingleAnalysisFromPointer(drag, event) {
    const clickEvent = {
      clientX: event.clientX,
      clientY: event.clientY,
      altKey: true,
      button: 0
    };

    state.lastModifiedClickAt = Date.now();
    state.dockHost = drag.host || state.dockHost;
    state.lastOverlayRect = drag.chartRect;
    const requestId = beginAnalysisRequest(clickEvent, "chart-click");
    if (!requestTradingViewExtraction(clickEvent, drag.chartRect, "chart-click", requestId)) {
      completeAnalysisRequest(requestId);
    }
  }

  function cancelClusterDrag() {
    state.clusterDrag = null;
    hideClusterSelection();
  }

  function clampClusterDragToChart(drag) {
    const rect = drag?.chartRect;
    if (!rect) {
      return drag;
    }

    const pricePaneBottom = rect.top + rect.height * CHART_PRICE_PANE_RATIO;
    return {
      ...drag,
      startX: clampChartCoordinate(drag.startX, rect.left, rect.left + rect.width),
      endX: clampChartCoordinate(drag.endX, rect.left, rect.left + rect.width),
      startY: clampChartCoordinate(drag.startY, rect.top, pricePaneBottom),
      endY: clampChartCoordinate(drag.endY, rect.top, pricePaneBottom)
    };
  }

  function clampChartCoordinate(value, min, max) {
    if (!isFiniteNumber(value)) {
      return min;
    }
    return Math.max(min, Math.min(max, value));
  }

  function findClusterHit(event) {
    const target = event.target instanceof Element ? event.target : null;
    const root = getRoot();
    const overlayTarget = target?.closest?.(".fp-chart-overlay");
    if (overlayTarget) {
      const rect = state.lastOverlayRect || getInteractiveChartRect(findChartRect());
      return rect ? { host: state.dockHost || resolveDockHost(), chartRect: rect } : null;
    }

    if (target && root?.contains(target)) {
      return null;
    }

    return findChartHit(event);
  }

  function updateClusterSelection() {
    const drag = state.clusterDrag;
    const root = getRoot();
    const selection = root?.querySelector(".fp-cluster-selection");
    if (!drag || !selection) {
      return;
    }

    const rect = drag.chartRect;
    const left = Math.max(rect.left, Math.min(drag.startX, drag.endX));
    const right = Math.min(rect.left + rect.width, Math.max(drag.startX, drag.endX));
    const top = Math.max(rect.top, Math.min(drag.startY, drag.endY));
    const pricePaneBottom = rect.top + rect.height * CHART_PRICE_PANE_RATIO;
    const bottom = Math.min(pricePaneBottom, Math.max(drag.startY, drag.endY));

    selection.classList.remove("fp-hidden");
    selection.style.left = `${Math.round(left)}px`;
    selection.style.top = `${Math.round(top)}px`;
    selection.style.width = `${Math.max(1, Math.round(right - left))}px`;
    selection.style.height = `${Math.max(1, Math.round(bottom - top))}px`;
  }

  function hideClusterSelection() {
    getRoot()?.querySelector(".fp-cluster-selection")?.classList.add("fp-hidden");
  }

  function handleOverlayClick(event) {
    if (Date.now() - state.lastClusterDragAt < 500) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const rect = state.lastOverlayRect || getInteractiveChartRect(findChartRect());
    const host = resolveDockHost();
    if (!rect || !isLikelyOverlayChartClick(rect, event.clientX, event.clientY)) {
      return;
    }

    state.dockHost = host;
    const requestId = beginAnalysisRequest(event, "overlay");
    if (requestTradingViewExtraction(event, rect, "overlay", requestId)) {
      return;
    }

    completeAnalysisRequest(requestId);
  }

  function requestTradingViewExtraction(event, rect, trigger, analysisRequestId = null, fallbackOptions = {}) {
    const bridge = window.FinPilotTradingViewBridge;
    if (!bridge || typeof bridge.requestExtractionAtPoint !== "function") {
      return null;
    }

    try {
      const requestId = bridge.requestExtractionAtPoint(event.clientX, event.clientY);
      if (!requestId) {
        return null;
      }

      const clickEvent = {
        clientX: event.clientX,
        clientY: event.clientY,
        altKey: Boolean(event.altKey),
        button: event.button || 0
      };
      const timer = window.setTimeout(() => {
        const pending = state.pendingTvRequests.get(requestId);
        if (!pending) {
          return;
        }

        if (!isActiveAnalysisRequest(pending.analysisRequestId)) {
          return;
        }

        pending.timedOut = true;
        if (isActiveAnalysisRequest(pending.analysisRequestId)) {
          const widget = getRoot()?.querySelector(".fp-widget");
          if (widget?.dataset.source === "loading") {
            widget.classList.add("fp-hidden");
          }
          showToast("Chưa bắt được nến", "Bấm sát thân/râu nến hoặc phóng to chart rồi thử lại.");
          completeAnalysisRequest(pending.analysisRequestId);
        }
      }, TV_RESPONSE_TIMEOUT_MS);

      const cleanupTimer = window.setTimeout(() => {
        const pending = state.pendingTvRequests.get(requestId);
        if (!pending) {
          return;
        }
        window.FinPilotTradingViewBridge?.releaseRequest?.(requestId);
        state.pendingTvRequests.delete(requestId);
        if (isActiveAnalysisRequest(pending.analysisRequestId)) {
          completeAnalysisRequest(pending.analysisRequestId);
        }
      }, TV_RESPONSE_TIMEOUT_MS + 6000);

      state.pendingTvRequests.set(requestId, {
        event: clickEvent,
        rect,
        trigger,
        analysisRequestId,
        fallbackOptions,
        timer,
        cleanupTimer,
        timedOut: false,
        expectedSymbol: state.activeSymbol,
        createdAt: Date.now()
      });
      return requestId;
    } catch (error) {
      console.warn("[FinPilot] TradingView extraction request failed", error);
      return null;
    }
  }

  function requestTradingViewClusterExtraction(drag, analysisRequestId, assistantMessageId, question) {
    const bridge = window.FinPilotTradingViewBridge;
    if (!bridge || typeof bridge.requestExtractionForRange !== "function") {
      return null;
    }

    try {
      const requestId = bridge.requestExtractionForRange(drag.startX, drag.startY, drag.endX, drag.endY);
      if (!requestId) {
        return null;
      }

      const timer = window.setTimeout(() => {
        const pending = state.pendingTvRequests.get(requestId);
        if (!pending) {
          return;
        }
        updateChatMessage(assistantMessageId, {
          text: "Mình chưa bắt được đủ OHLCV cho cụm nến này. Bạn kéo sát phần thân nến hơn hoặc phóng to chart rồi thử lại nhé.",
          meta: "Không có cụm OHLCV"
        });
        state.chatPending = false;
        window.FinPilotTradingViewBridge?.releaseRequest?.(requestId);
        state.pendingTvRequests.delete(requestId);
        completeAnalysisRequest(pending.analysisRequestId);
        renderChatPanel();
      }, TV_RESPONSE_TIMEOUT_MS + 1400);

      const cleanupTimer = window.setTimeout(() => {
        window.FinPilotTradingViewBridge?.releaseRequest?.(requestId);
        state.pendingTvRequests.delete(requestId);
      }, TV_RESPONSE_TIMEOUT_MS + 8000);

      state.pendingTvRequests.set(requestId, {
        event: { clientX: drag.endX, clientY: drag.endY, altKey: true, button: 0 },
        rect: drag.chartRect,
        trigger: "cluster-drag",
        analysisRequestId,
        timer,
        cleanupTimer,
        timedOut: false,
        expectedSymbol: state.activeSymbol,
        isCluster: true,
        clusterQuestion: question,
        clusterAssistantMessageId: assistantMessageId,
        createdAt: Date.now()
      });
      return requestId;
    } catch (error) {
      console.warn("[FinPilot] TradingView cluster extraction request failed", error);
      return null;
    }
  }

  function startClusterAnalysis(drag, event) {
    if (!hasExperienceCapability("clusterAnalysis")) {
      showToast("Phân tích cụm thuộc Pro", "Chuyển sang Pro trong Cài đặt để đọc nhiều nến cùng lúc.");
      return;
    }
    syncActiveSymbolFromPage();
    state.dockHost = drag.host || state.dockHost;
    state.lastOverlayRect = drag.chartRect;
    state.chatOpen = true;

    const question = [
      `Phân tích cụm nến ${state.activeSymbol || ""} mình vừa chọn trên chart.`,
      "Hãy so sánh với 180 nến trước đó, xem cụm này là đè bán, gom lại, hồi yếu hay bứt phá."
    ].join(" ");
    pushChatMessage("user", question);
    const assistantMessageId = pushChatMessage("assistant", "Đang đọc cụm nến từ TradingView...", "Đang bắt OHLCV");
    state.chatPending = true;
    renderChatPanel();

    const analysisRequestId = beginAnalysisRequest(event, "cluster-drag");
    const requestId = requestTradingViewClusterExtraction(drag, analysisRequestId, assistantMessageId, question);
    if (!requestId) {
      updateChatMessage(assistantMessageId, {
        text: "Mình chưa gọi được bridge đọc cụm nến. Bạn thử reload trang iBoard rồi kéo lại nhé.",
        meta: "Bridge chưa sẵn sàng"
      });
      state.chatPending = false;
      completeAnalysisRequest(analysisRequestId);
      renderChatPanel();
    }
  }

  async function handleTradingViewClusterBars(payload, pending, analysisRequestId) {
    const assistantMessageId = pending.clusterAssistantMessageId;
    const question = pending.clusterQuestion || "Phân tích cụm nến đang chọn.";
    const baseResult = buildTradingViewClusterContext(payload);

    if (!baseResult || baseResult.clusterBars.length < 2) {
      updateChatMessage(assistantMessageId, {
        text: "Mình đã nhận phản hồi từ chart nhưng chưa đủ số nến để phân tích cụm. Bạn kéo qua ít nhất 2-3 nến nhé.",
        meta: "Cụm quá ngắn"
      });
      state.chatPending = false;
      completeAnalysisRequest(analysisRequestId);
      renderChatPanel();
      return;
    }

    updateChatMessage(assistantMessageId, {
      text: "",
      meta: "Đang kiểm tra tin tức trước thời điểm cụm nến...",
      copyReady: false
    });
    const result = await enrichClusterWithCafeFNews(baseResult);

    if (!hasExperienceCapability("clusterAnalysis")) {
      const restricted = buildModeRestrictionAnswer("clusterAnalysis");
      updateChatMessage(assistantMessageId, {
        text: restricted.text,
        meta: restricted.meta,
        copyReady: true,
        evidence: null,
        showEvidence: false
      });
      state.chatPending = false;
      completeAnalysisRequest(analysisRequestId);
      renderChatPanel();
      return;
    }

    state.activeSymbol = result.symbol || state.activeSymbol;
    state.lastTvPayload = payload;
    updateSourceBadge("TV cluster", "tv-memory", `Đã đọc ${result.clusterBars.length} nến từ TradingView memory`);
    updateChatMessage(assistantMessageId, { text: "", meta: "AI đang nhả chữ...", copyReady: false });

    try {
      const answer = await askAiForChatCluster(question, result, {
        onStreamStart() {
          updateChatMessage(assistantMessageId, { text: "", meta: "AI đang phân tích cụm nến...", copyReady: false });
        },
        onDelta(delta) {
          appendChatMessageDelta(assistantMessageId, delta);
        }
      });

      const finalText = answer?.text || buildLocalClusterAnswer(result);
      updateChatMessage(assistantMessageId, {
        text: finalText,
        meta: answer?.meta || result.meta,
        copyReady: true,
        evidence: answer?.evidence || buildChatEvidence({
          type: "local_cluster_payload",
          source: result.meta,
          question,
          payload: buildClusterDeepDivePayload(result, question)
        }),
        showEvidence: false
      });
      updateChatMemory(buildChatMemoryUpdateFromCluster(question, finalText, result));
      {
        const savedMessage = state.chatMessages.find((item) => item.id === assistantMessageId);
        addAnalysisHistory({
          title: `${result.symbol} · Cụm nến`,
          subtitle: answer?.meta || result.meta,
          text: finalText,
          evidence: savedMessage?.evidence || answer?.evidence || null,
          source: "cluster"
        });
      }
    } catch (error) {
      const fallbackText = buildLocalClusterAnswer(result);
      updateChatMessage(assistantMessageId, {
        text: fallbackText,
        meta: "Phân tích local từ OHLCV",
        copyReady: true,
        evidence: buildChatEvidence({
          type: "local_cluster_payload",
          source: result.meta,
          question,
          payload: buildClusterDeepDivePayload(result, question)
        }),
        showEvidence: false
      });
      updateChatMemory(buildChatMemoryUpdateFromCluster(question, fallbackText, result));
      {
        const savedMessage = state.chatMessages.find((item) => item.id === assistantMessageId);
        addAnalysisHistory({
          title: `${result.symbol} · Cụm nến`,
          subtitle: "Local OHLCV",
          text: fallbackText,
          evidence: savedMessage?.evidence || null,
          source: "cluster"
        });
      }
    } finally {
      state.chatPending = false;
      completeAnalysisRequest(analysisRequestId);
      renderChatPanel();
    }
  }

  function isLikelyOverlayChartClick(rect, clientX, clientY) {
    if (!pointInRect(clientX, clientY, rect)) {
      return false;
    }
    return clientY <= rect.top + rect.height * CHART_PRICE_PANE_RATIO;
  }

  function handleChartModifiedClick(event) {
    if (!state.enabled) {
      return;
    }

    if (Date.now() - state.lastClusterDragAt < 500) {
      return;
    }

    if (event.button !== 0 || !event.altKey) {
      return;
    }

    const hit = findChartHit(event);
    if (!hit) {
      if (isLikelyChartMiss(event)) {
        consumeHandledChartEvent(event);
        showToast("Chưa trúng nến", "Bấm sát thân nến hoặc râu nến để FinPilot đọc đúng OHLCV.");
      }
      return;
    }

    consumeHandledChartEvent(event);

    if (!hasVisibleCandleColumn(hit.host, hit.chartRect, event.clientX, event.clientY)) {
      showToast("Chưa bắt được nến", "Bấm sát thân nến hoặc râu nến để FinPilot đọc đúng OHLCV.");
      return;
    }

    const now = Date.now();
    if (now - state.lastModifiedClickAt < 180) {
      return;
    }

    state.lastModifiedClickAt = now;
    state.dockHost = hit.host;
    state.lastOverlayRect = hit.chartRect;
    const clickEvent = {
      clientX: event.clientX,
      clientY: event.clientY,
      altKey: event.altKey,
      button: event.button
    };
    const requestId = beginAnalysisRequest(clickEvent, "chart-click");

    if (CHART_CLICK_DELAY_MS > 0) {
      window.setTimeout(() => {
        if (!isActiveAnalysisRequest(requestId)) {
          return;
        }
        if (!requestTradingViewExtraction(clickEvent, hit.chartRect, "chart-click", requestId)) {
          showToast("Chưa kết nối được chart", "Bạn thử bấm lại sau khi biểu đồ tải xong.");
          completeAnalysisRequest(requestId);
        }
      }, CHART_CLICK_DELAY_MS);
      return;
    }

    if (!requestTradingViewExtraction(clickEvent, hit.chartRect, "chart-click", requestId)) {
      showToast("Chưa kết nối được chart", "Bạn thử bấm lại sau khi biểu đồ tải xong.");
      completeAnalysisRequest(requestId);
    }
  }

  function findChartHit(event) {
    const target = event.target instanceof Element ? event.target : null;
    const root = getRoot();
    if (!target || !root || root.contains(target)) {
      return null;
    }

    const host = resolveDockHost();
    if (!host) {
      return null;
    }

    const hostRect = clampRectToViewport(host.getBoundingClientRect());
    if (!pointInRect(event.clientX, event.clientY, hostRect)) {
      return null;
    }

    const chartRect = getInteractiveChartRect(findChartRect(host, { allowFallback: false }));
    if (!pointInRect(event.clientX, event.clientY, chartRect)) {
      return null;
    }

    return { host, chartRect };
  }

  function isLikelyChartMiss(event) {
    const target = event.target instanceof Element ? event.target : null;
    const root = getRoot();
    if (!target || !root || root.contains(target)) {
      return false;
    }

    const host = resolveDockHost();
    if (!host) {
      return false;
    }

    const hostRect = clampRectToViewport(host.getBoundingClientRect());
    if (!pointInRect(event.clientX, event.clientY, hostRect)) {
      return false;
    }

    const strictChartRect = getInteractiveChartRect(findChartRect(host, { allowFallback: false }));
    if (pointInRect(event.clientX, event.clientY, strictChartRect)) {
      return true;
    }

    const softChartRect = getInteractiveChartRect(findChartRect(host, { allowFallback: true }));
    return pointInRect(event.clientX, event.clientY, softChartRect);
  }

  function hasVisibleCandleColumn(host, chartRect, clientX, clientY) {
    if (!chartRect || !isFiniteNumber(clientX) || !isFiniteNumber(clientY)) {
      return false;
    }

    const pricePaneBottom = chartRect.top + chartRect.height * CHART_PRICE_PANE_RATIO;
    if (clientY < chartRect.top || clientY > pricePaneBottom) {
      return false;
    }

    const scope = host || document;
    const root = getRoot();
    const canvases = Array.from(scope.querySelectorAll("canvas"))
      .filter((canvas) => !root?.contains(canvas))
      .map((canvas) => ({ canvas, rect: canvas.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width >= 120
        && rect.height >= 80
        && rect.right >= chartRect.left
        && rect.left <= chartRect.left + chartRect.width
        && rect.bottom >= chartRect.top
        && rect.top <= pricePaneBottom);

    if (canvases.length === 0) {
      return false;
    }

    let hadReadableCanvas = false;
    for (const { canvas, rect } of canvases) {
      const result = canvasHasMarketPixelsNearPoint(canvas, rect, chartRect, clientX, clientY);
      if (result === true) {
        return true;
      }
      if (result === false) {
        hadReadableCanvas = true;
      }
    }

    return false;
  }

  function canvasHasMarketPixelsNearPoint(canvas, canvasRect, chartRect, clientX, clientY) {
    try {
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context || !canvas.width || !canvas.height || !canvasRect.width || !canvasRect.height) {
        return null;
      }

      const scaleX = canvas.width / canvasRect.width;
      const scaleY = canvas.height / canvasRect.height;
      const pricePaneBottom = chartRect.top + chartRect.height * CHART_PRICE_PANE_RATIO;
      const scanLeftCss = Math.max(chartRect.left, clientX - CANDLE_HIT_RADIUS_PX, canvasRect.left);
      const scanRightCss = Math.min(chartRect.left + chartRect.width, clientX + CANDLE_HIT_RADIUS_PX, canvasRect.right);
      const scanTopCss = Math.max(chartRect.top, clientY - CANDLE_HIT_RADIUS_Y_PX, canvasRect.top);
      const scanBottomCss = Math.min(pricePaneBottom, clientY + CANDLE_HIT_RADIUS_Y_PX, canvasRect.bottom);
      const sx = Math.max(0, Math.floor((scanLeftCss - canvasRect.left) * scaleX));
      const sy = Math.max(0, Math.floor((scanTopCss - canvasRect.top) * scaleY));
      const sw = Math.max(1, Math.ceil((scanRightCss - scanLeftCss) * scaleX));
      const sh = Math.max(1, Math.ceil((scanBottomCss - scanTopCss) * scaleY));

      if (sx >= canvas.width || sy >= canvas.height || sw <= 0 || sh <= 0) {
        return false;
      }

      const width = Math.min(sw, canvas.width - sx);
      const height = Math.min(sh, canvas.height - sy);
      const pixels = context.getImageData(sx, sy, width, height).data;
      let marketPixels = 0;
      let minY = Infinity;
      let maxY = -Infinity;

      for (let offset = 0; offset < pixels.length; offset += 4) {
        const alpha = pixels[offset + 3];
        if (alpha < 80) {
          continue;
        }

        if (isMarketColorPixel(pixels[offset], pixels[offset + 1], pixels[offset + 2])) {
          const pixelIndex = offset / 4;
          const y = Math.floor(pixelIndex / width);
          marketPixels += 1;
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }

      return marketPixels >= CHART_MIN_CANDLE_PIXELS
        && maxY - minY >= CHART_MIN_CANDLE_SPAN_PX;
    } catch (error) {
      return null;
    }
  }

  function isMarketColorPixel(red, green, blue) {
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    const saturation = max - min;
    const looksRed = red >= 135 && green <= 115 && blue <= 125 && saturation >= 55;
    const looksGreen = green >= 95 && red <= 120 && blue <= 170 && saturation >= 45;
    const looksTeal = green >= 90 && blue >= 65 && red <= 105 && saturation >= 35;
    return looksRed || looksGreen || looksTeal;
  }

  function runAnalysisAtPoint(event, rect, options = {}) {
    if (!state.enabled) {
      return;
    }
    if (!isActiveAnalysisRequest(options.requestId || null)) {
      return;
    }

    const chartTrigger = ["frame-click", "chart-click", "overlay"].includes(options.trigger);
    const iboardContext = collectIboardContext(resolveDockHost());
    if (options.frameChartContext) {
      iboardContext.chartContext = sanitizeMarketContext({
        ...(iboardContext.chartContext || {}),
        ...options.frameChartContext
      });
    }
    if (options.frameSymbol) {
      iboardContext.symbol = options.frameSymbol;
    }
    state.lastIboardContext = iboardContext;
    state.activeSymbol = iboardContext?.symbol || inferSymbolFromPage() || state.activeSymbol;
    refreshSymbolChip();

    const timestamp = pickTimestampFromClick(state.activeSymbol, event.clientX, rect);
    const context = timestamp
      ? getCandleContext(state.activeSymbol, timestamp)
      : { selected: null, candles: [] };
    if (!context.selected && !chartTrigger) {
      return;
    }

    state.selectedTimestamp = timestamp || null;
    const news = context.selected ? getRelevantNews(state.activeSymbol, timestamp) : [];
    const cachedAnalysis = context.selected ? getCachedAnalysis(state.activeSymbol, timestamp) : null;
    const chartAnalysis = buildLiveAnalysis(state.activeSymbol, context, news, iboardContext, cachedAnalysis);
    const analysis = chartTrigger
      ? chartAnalysis || buildChartClickFallbackAnalysis(state.activeSymbol, iboardContext)
      : chartAnalysis
        || (cachedAnalysis ? { ...cachedAnalysis, source: "mock-cache" } : null)
        || { ...buildFallbackAnalysis(state.activeSymbol, context, news), source: "mock" };

    if (!analysis) {
      if (options.requestId) {
        completeAnalysisRequest(options.requestId);
      }
      hideWidget();
      return;
    }

    showRipple(event.clientX, event.clientY);
    showWidget(event, analysis, context, news, iboardContext, options.requestId || null);
  }

  function pickTimestampFromClick(symbol, clientX, rect) {
    const candles = getCandles(symbol);
    if (candles.length === 0) {
      return null;
    }

    const safeRect = rect || { left: 0, width: window.innerWidth };
    const ratio = Math.max(0, Math.min(1, (clientX - safeRect.left) / Math.max(1, safeRect.width)));
    const index = Math.round(ratio * (candles.length - 1));
    return candles[index].timestamp;
  }

  function inferSymbolFromPage() {
    const frameSymbol = inferSymbolFromTradingViewFrame();
    if (frameSymbol) {
      return frameSymbol;
    }

    const inputs = Array.from(document.querySelectorAll("input"));
    for (const input of inputs) {
      const value = String(input.value || "").trim().toUpperCase();
      if (isLikelyTicker(value)) {
        return value;
      }
    }

    const focusedText = String(document.activeElement?.textContent || "").trim().toUpperCase();
    if (isLikelyTicker(focusedText)) {
      return focusedText;
    }

    return inferSymbolFromText(document.body?.textContent || "");
  }

  function inferSymbolFromTradingViewFrame() {
    const frames = Array.from(document.querySelectorAll("iframe[src*='/tradingview/']"));
    for (const frame of frames) {
      try {
        const symbol = new URL(frame.src, location.href).searchParams.get("symbol");
        const ticker = normalizeTicker(symbol);
        if (ticker) {
          return ticker;
        }
      } catch (error) {
        // Ignore transient iframe URLs while SSI is replacing the chart.
      }
    }
    return null;
  }

  function getCandles(symbol) {
    return [...(state.data?.historical_candles?.[symbol] || [])]
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  }

  function getCandleContext(symbol, timestamp) {
    const candles = getCandles(symbol);
    const index = candles.findIndex((candle) => candle.timestamp === timestamp);
    const safeIndex = Math.max(0, index);
    const start = Math.max(0, safeIndex - 5);
    const end = Math.min(candles.length, safeIndex + 6);

    return {
      selected: candles[safeIndex],
      candles: candles.slice(start, end),
      selectedIndex: safeIndex,
      windowStartIndex: start,
      windowEndIndex: end - 1
    };
  }

  function getRelevantNews(symbol, timestamp) {
    if (!state.data?.historical_news || !timestamp) {
      return [];
    }

    const candleTime = Date.parse(timestamp);
    const earliestTime = candleTime - 48 * 60 * 60 * 1000;

    return (state.data.historical_news || [])
      .filter((item) => Array.isArray(item.symbols) && item.symbols.includes(symbol))
      .filter((item) => {
        const publishedAt = Date.parse(item.published_at);
        return publishedAt <= candleTime && publishedAt >= earliestTime;
      })
      .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
      .slice(0, 3);
  }

  function getCachedAnalysis(symbol, timestamp) {
    if (!state.data?.meta || !state.data?.ai_cache || !timestamp) {
      return null;
    }

    const key = [
      symbol,
      timestamp,
      state.data.meta.data_version,
      state.data.meta.prompt_version
    ].join("|");
    const analysis = state.data.ai_cache[key];

    if (!analysis || !SENTIMENTS.has(analysis.sentiment)) {
      return null;
    }
    return analysis;
  }

  function collectIboardContext(host = state.dockHost) {
    const safeHost = host || findDetailModalHost(getRoot());
    const capturedAt = new Date().toISOString();
    const emptyContext = {
      symbol: state.activeSymbol,
      priceContext: {},
      chartContext: { timeframe: DEFAULT_TIMEFRAME },
      orderBook: { bids: [], asks: [], totalBidVolume: null, totalAskVolume: null },
      tape: [],
      source: "ssi-dom",
      capturedAt
    };

    if (!safeHost) {
      return emptyContext;
    }

    const text = normalizeText(safeHost.textContent);
    const symbol = inferSymbolFromText(text) || state.activeSymbol;
    const context = {
      symbol,
      priceContext: collectPriceContext(text, symbol),
      chartContext: collectChartContext(text, symbol),
      orderBook: collectOrderBook(text),
      tape: collectTape(text),
      source: "ssi-dom",
      capturedAt
    };

    return sanitizeMarketContext(context);
  }

  function collectPriceContext(text, symbol) {
    const symbolIndex = Math.max(0, text.indexOf(symbol));
    const headerText = text.slice(symbolIndex, symbolIndex + 700);
    const priceTriple = headerText.match(/([+-]?\d[\d.,]*)\s+([+-]\d[\d.,]*)\s+([+-]?\d[\d.,]*)\s*%/);
    const openAverage = matchPairAfter(text, ["MỞ CỬA/Trung bình", "MO CUA/Trung binh", "Open/Average"]);
    const lowHigh = matchPairAfter(text, ["THẤP/CAO", "THAP/CAO", "Low/High"]);

    return {
      lastPrice: priceTriple ? parseMarketNumber(priceTriple[1]) : null,
      change: priceTriple ? parseMarketNumber(priceTriple[2]) : null,
      changePercent: priceTriple ? parseMarketNumber(priceTriple[3]) : null,
      open: openAverage?.[0] ?? null,
      average: openAverage?.[1] ?? null,
      low: lowHigh?.[0] ?? null,
      high: lowHigh?.[1] ?? null,
      ceiling: matchNumberAfter(text, ["Trần", "Tran", "Ceiling"]),
      floor: matchNumberAfter(text, ["Sàn", "San", "Floor"]),
      reference: matchNumberAfter(text, ["Tham chiếu", "Tham chieu", "Reference"]),
      totalVolume: matchNumberAfter(text, ["TỔNG KL", "TONG KL", "Total volume"])
    };
  }

  function collectChartContext(text, symbol) {
    const chartStart = findFirstIndex(text, [`${symbol} -`, `${symbol} ·`, `${symbol} `, `${symbol}1`, `${symbol}D`]);
    const exchangeStart = text.indexOf("HOSE");
    const fallbackStart = exchangeStart >= 0 ? Math.max(0, exchangeStart - 180) : 0;
    const chartText = chartStart >= 0
      ? text.slice(chartStart, chartStart + 760)
      : text.slice(fallbackStart, fallbackStart + 760);
    const normalizedChartText = chartText.replace(/\u2212/g, "-");
    const foldedChartText = foldText(chartText);
    const timeframeMatch = chartText.match(new RegExp(`${escapeRegExp(symbol)}\\s*(?:-|·)\\s*([A-Za-z0-9]+)`, "i"));
    const priceToken = "([+\\-]?\\d+(?:[.,]\\d{1,2})?)";
    const ohlcMatch = normalizedChartText.match(new RegExp(`O\\s*${priceToken}\\s*H\\s*${priceToken}\\s*L\\s*${priceToken}\\s*C\\s*${priceToken}`, "i"));
    const openMatch = ohlcMatch || normalizedChartText.match(new RegExp(`O\\s*${priceToken}`, "i"));
    const highMatch = ohlcMatch || normalizedChartText.match(new RegExp(`H\\s*${priceToken}`, "i"));
    const lowMatch = ohlcMatch || normalizedChartText.match(new RegExp(`L\\s*${priceToken}`, "i"));
    const closeMatch = ohlcMatch || normalizedChartText.match(new RegExp(`C\\s*${priceToken}`, "i"));
    const changeMatch = normalizedChartText.match(new RegExp(`C\\s*${priceToken}.*?([+\\-]\\d+(?:[.,]\\d+)?)\\s*\\(([+\\-]\\d+(?:[.,]\\d+)?)\\s*%\\)`, "i"));
    const volumeMatch = foldedChartText.match(/khoi luong\s*([+-]?\d[\d.,]*(?:\s*[km])?)/i);
    const timeframe = normalizeTimeframe(timeframeMatch?.[1] || inferTimeframeNearSymbol(text, symbol));

    return {
      timeframe,
      open: ohlcMatch ? parseMarketNumber(ohlcMatch[1]) : (openMatch ? parseMarketNumber(openMatch[1]) : null),
      high: ohlcMatch ? parseMarketNumber(ohlcMatch[2]) : (highMatch ? parseMarketNumber(highMatch[1]) : null),
      low: ohlcMatch ? parseMarketNumber(ohlcMatch[3]) : (lowMatch ? parseMarketNumber(lowMatch[1]) : null),
      close: ohlcMatch ? parseMarketNumber(ohlcMatch[4]) : (closeMatch ? parseMarketNumber(closeMatch[1]) : null),
      candleChange: changeMatch ? parseMarketNumber(changeMatch[2]) : null,
      candleChangePercent: changeMatch ? parseMarketNumber(changeMatch[3]) : null,
      volume: volumeMatch ? parseMarketNumber(volumeMatch[1]) : null,
      hasOhlc: Boolean(ohlcMatch || (openMatch && highMatch && lowMatch && closeMatch))
    };
  }

  function collectOrderBook(text) {
    const depthText = segmentBetween(text, ["Độ sâu thị trường", "Do sau thi truong"], ["Biểu đồ độ sâu", "Bieu do do sau", "Khớp lệnh", "Khop lenh"]);
    const tokens = extractMarketNumberTokens(depthText).slice(0, 12);
    const bids = [];
    const asks = [];

    for (let index = 0; index + 3 < tokens.length && bids.length < 3; index += 4) {
      const bidVolume = tokens[index]?.value ?? null;
      const bidPrice = tokens[index + 1]?.value ?? null;
      const askPrice = tokens[index + 2]?.value ?? null;
      const askVolume = tokens[index + 3]?.value ?? null;

      if (bidVolume !== null || bidPrice !== null) {
        bids.push({ price: bidPrice, volume: bidVolume });
      }
      if (askPrice !== null || askVolume !== null) {
        asks.push({ price: askPrice, volume: askVolume });
      }
    }

    return {
      bids,
      asks,
      totalBidVolume: matchNumberAfter(text, ["Dư mua", "Du mua"]),
      totalAskVolume: matchNumberAfter(text, ["Dư bán", "Du ban"])
    };
  }

  function collectTape(text) {
    const start = Math.max(text.lastIndexOf("Khớp lệnh"), text.lastIndexOf("Khop lenh"));
    const tapeText = start >= 0 ? text.slice(start) : "";
    const rows = [];
    const rowPattern = /(\d{2}:\d{2}:\d{2})\s+([+-]?\d[\d.,]*(?:\s*[KM])?)\s+([+-]?\d[\d.,]*)\s+([+-]?\d[\d.,]*)\s+([+-]?\d[\d.,]*)\s*%?\s+([MB])\b/gi;
    let match;

    while ((match = rowPattern.exec(tapeText)) !== null && rows.length < 20) {
      try {
        const row = {
          time: match[1],
          volume: parseMarketNumber(match[2]),
          price: parseMarketNumber(match[3]),
          change: parseMarketNumber(match[4]),
          changePercent: parseMarketNumber(match[5]),
          side: match[6].toUpperCase()
        };
        if (row.time && row.price !== null && row.volume !== null) {
          rows.push(row);
        }
      } catch {
        // SSI tape updates through WebSockets; skip partial rows during a repaint.
      }
    }

    return rows;
  }

  function inferTimeframeNearSymbol(text, symbol) {
    const source = normalizeText(text);
    const symbolIndex = source.indexOf(symbol);
    const localText = symbolIndex >= 0 ? source.slice(symbolIndex, symbolIndex + 220) : source.slice(0, 220);
    const match = localText.match(new RegExp(`${escapeRegExp(symbol)}\\s*[-·•]?\\s*(1D|D|5D|\\d{1,3}m?|\\d{1,2}h)\\s*[-·•]?\\s*(?:HOSE|HNX|UPCOM)?`, "i"));
    return match?.[1] || null;
  }

  function calculateMarketContext(historyBars, selected) {
    const selectedTime = selected ? Date.parse(selected.timestamp) : Number.POSITIVE_INFINITY;
    const bars = (historyBars || [])
      .filter((bar) => (
        bar &&
        Number.isFinite(Date.parse(bar.timestamp)) &&
        Date.parse(bar.timestamp) <= selectedTime &&
        isFiniteNumber(bar.close)
      ))
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
      .slice(-AI_HISTORY_BARS);

    if (bars.length === 0) {
      return createEmptyMarketContext();
    }

    const currentBar = selected || bars[bars.length - 1];
    const closes = bars.map((bar) => bar.close);
    const priorBars = bars.filter((bar) => Date.parse(bar.timestamp) < Date.parse(currentBar.timestamp));
    const ma20 = movingAverageAt(closes, 20, closes.length - 1);
    const ma50 = movingAverageAt(closes, 50, closes.length - 1);
    const ma50TenBarsAgo = movingAverageAt(closes, 50, closes.length - 11);
    const ma50SlopePercent = ma50 !== null && ma50TenBarsAgo
      ? ((ma50 - ma50TenBarsAgo) / ma50TenBarsAgo) * 100
      : null;
    const rsi14 = calculateRsi(closes, 14);
    const averageVolume20 = averageFinite(priorBars.slice(-20).map((bar) => bar.volume));
    const volumeRatio20 = averageVolume20 && isFiniteNumber(currentBar.volume)
      ? currentBar.volume / averageVolume20
      : null;
    const trend = classifyTrend(currentBar.close, ma20, ma50, ma50SlopePercent);
    const levels = findSupportResistance(bars.slice(0, -1).slice(-120), currentBar.close);
    const nearestSupport = levels.support[0] ?? null;
    const nearestResistance = levels.resistance[0] ?? null;

    return {
      lookback_bars: bars.length,
      trend,
      trend_label: trend === "uptrend" ? "Tăng" : trend === "downtrend" ? "Giảm" : "Đi ngang",
      ma20: roundMarketValue(ma20),
      ma50: roundMarketValue(ma50),
      ma50_slope_percent: roundMarketValue(ma50SlopePercent),
      price_vs_ma20: comparePriceToAverage(currentBar.close, ma20),
      price_vs_ma50: comparePriceToAverage(currentBar.close, ma50),
      rsi14: roundMarketValue(rsi14),
      rsi_state: rsi14 === null ? "unknown" : rsi14 <= 30 ? "oversold" : rsi14 >= 70 ? "overbought" : "neutral",
      support_levels: levels.support.map(roundMarketValue),
      resistance_levels: levels.resistance.map(roundMarketValue),
      nearest_support: roundMarketValue(nearestSupport),
      nearest_resistance: roundMarketValue(nearestResistance),
      distance_to_support_percent: nearestSupport
        ? roundMarketValue(((currentBar.close - nearestSupport) / currentBar.close) * 100)
        : null,
      distance_to_resistance_percent: nearestResistance
        ? roundMarketValue(((nearestResistance - currentBar.close) / currentBar.close) * 100)
        : null,
      average_volume20: roundMarketValue(averageVolume20),
      volume_ratio20: roundMarketValue(volumeRatio20)
    };
  }

  function createEmptyMarketContext() {
    return {
      lookback_bars: 0,
      trend: "sideways",
      trend_label: "Chưa đủ dữ liệu",
      ma20: null,
      ma50: null,
      ma50_slope_percent: null,
      price_vs_ma20: "unknown",
      price_vs_ma50: "unknown",
      rsi14: null,
      rsi_state: "unknown",
      support_levels: [],
      resistance_levels: [],
      nearest_support: null,
      nearest_resistance: null,
      distance_to_support_percent: null,
      distance_to_resistance_percent: null,
      average_volume20: null,
      volume_ratio20: null
    };
  }

  function movingAverageAt(values, period, endIndex) {
    if (!Array.isArray(values) || endIndex < period - 1 || endIndex >= values.length) {
      return null;
    }

    const window = values.slice(endIndex - period + 1, endIndex + 1).filter(isFiniteNumber);
    return window.length === period
      ? window.reduce((sum, value) => sum + value, 0) / period
      : null;
  }

  function calculateRsi(closes, period) {
    if (!Array.isArray(closes) || closes.length <= period) {
      return null;
    }

    const changes = [];
    for (let index = 1; index < closes.length; index += 1) {
      changes.push(closes[index] - closes[index - 1]);
    }

    let averageGain = 0;
    let averageLoss = 0;
    for (let index = 0; index < period; index += 1) {
      averageGain += Math.max(0, changes[index]);
      averageLoss += Math.max(0, -changes[index]);
    }
    averageGain /= period;
    averageLoss /= period;

    for (let index = period; index < changes.length; index += 1) {
      averageGain = ((averageGain * (period - 1)) + Math.max(0, changes[index])) / period;
      averageLoss = ((averageLoss * (period - 1)) + Math.max(0, -changes[index])) / period;
    }

    if (averageLoss === 0) {
      return averageGain === 0 ? 50 : 100;
    }

    return 100 - (100 / (1 + (averageGain / averageLoss)));
  }

  function classifyTrend(price, ma20, ma50, ma50SlopePercent) {
    if (ma20 === null || ma50 === null || ma50SlopePercent === null) {
      return "sideways";
    }
    if (price > ma50 && ma20 > ma50 && ma50SlopePercent > 0) {
      return "uptrend";
    }
    if (price < ma50 && ma20 < ma50 && ma50SlopePercent < 0) {
      return "downtrend";
    }
    return "sideways";
  }

  function comparePriceToAverage(price, average) {
    if (!isFiniteNumber(price) || !isFiniteNumber(average)) {
      return "unknown";
    }
    return price >= average ? "above" : "below";
  }

  function findSupportResistance(bars, currentPrice) {
    if (!Array.isArray(bars) || bars.length < 5 || !isFiniteNumber(currentPrice)) {
      return { support: [], resistance: [] };
    }

    const radius = 2;
    const pivotLows = [];
    const pivotHighs = [];
    for (let index = radius; index < bars.length - radius; index += 1) {
      const neighbors = bars.slice(index - radius, index + radius + 1);
      const low = bars[index].low;
      const high = bars[index].high;
      if (isFiniteNumber(low) && neighbors.every((bar) => !isFiniteNumber(bar.low) || low <= bar.low)) {
        pivotLows.push({ price: low, index });
      }
      if (isFiniteNumber(high) && neighbors.every((bar) => !isFiniteNumber(bar.high) || high >= bar.high)) {
        pivotHighs.push({ price: high, index });
      }
    }

    const tolerance = Math.max(currentPrice * 0.012, 0.01);
    const supportClusters = clusterPriceLevels(pivotLows, tolerance)
      .filter((level) => level.price < currentPrice)
      .sort((a, b) => Math.abs(currentPrice - a.price) - Math.abs(currentPrice - b.price) || b.score - a.score);
    const resistanceClusters = clusterPriceLevels(pivotHighs, tolerance)
      .filter((level) => level.price > currentPrice)
      .sort((a, b) => Math.abs(a.price - currentPrice) - Math.abs(b.price - currentPrice) || b.score - a.score);

    const lows = bars.map((bar) => bar.low).filter(isFiniteNumber);
    const highs = bars.map((bar) => bar.high).filter(isFiniteNumber);
    const support = supportClusters.slice(0, 2).map((level) => level.price);
    const resistance = resistanceClusters.slice(0, 2).map((level) => level.price);
    const fallbackLow = lows.length > 0 ? Math.min(...lows) : null;
    const fallbackHigh = highs.length > 0 ? Math.max(...highs) : null;
    if (support.length === 0 && fallbackLow !== null && fallbackLow < currentPrice) {
      support.push(fallbackLow);
    }
    if (resistance.length === 0 && fallbackHigh !== null && fallbackHigh > currentPrice) {
      resistance.push(fallbackHigh);
    }

    return { support, resistance };
  }

  function clusterPriceLevels(points, tolerance) {
    const clusters = [];
    for (const point of points.slice().sort((a, b) => a.price - b.price)) {
      const cluster = clusters.find((candidate) => Math.abs(candidate.price - point.price) <= tolerance);
      if (!cluster) {
        clusters.push({ price: point.price, touches: 1, latestIndex: point.index, score: point.index });
        continue;
      }
      cluster.price = ((cluster.price * cluster.touches) + point.price) / (cluster.touches + 1);
      cluster.touches += 1;
      cluster.latestIndex = Math.max(cluster.latestIndex, point.index);
      cluster.score = (cluster.touches * 10) + cluster.latestIndex;
    }
    return clusters;
  }

  function roundMarketValue(value) {
    return isFiniteNumber(value) ? Number(value.toFixed(2)) : null;
  }

  function buildTradingViewCandleAnalysis(symbol, context, payload, news) {
    const selected = context.selected;
    const market = context.marketContext || createEmptyMarketContext();
    const move = selected.close - selected.open;
    const movePercent = selected.open ? (move / selected.open) * 100 : 0;
    const rangePercent = selected.open ? ((selected.high - selected.low) / selected.open) * 100 : 0;
    const volumeRatio = market.volume_ratio20;
    const redCandle = movePercent < -0.05;
    const greenCandle = movePercent > 0.05;
    const strongMove = Math.abs(movePercent) >= 1.5 || rangePercent >= 2.2;
    const highVolume = volumeRatio !== null && volumeRatio >= 1.3;
    const lowVolume = volumeRatio !== null && volumeRatio <= 0.75;
    const nearSupport = market.distance_to_support_percent !== null && market.distance_to_support_percent <= 2;
    const nearResistance = market.distance_to_resistance_percent !== null && market.distance_to_resistance_percent <= 2;
    const oversold = market.rsi14 !== null && market.rsi14 <= 32;
    const overbought = market.rsi14 !== null && market.rsi14 >= 68;
    const timeframe = payload.timeframe || context.timeframe || DEFAULT_TIMEFRAME;
    const sourceBase = {
      symbol,
      timestamp: selected.timestamp,
      timeframe,
      source: "tv-memory",
      market_context: market
    };

    const battle = context.battleContext || buildCandleBattleContext(context);
    if (battle?.available) {
      context.battleContext = battle;
      const panicStates = new Set(["seller_dominant", "buyer_attack_rejected", "breakdown_confirmed"]);
      const fomoStates = new Set(["buyer_dominant", "seller_attack_absorbed", "breakout_confirmed"]);
      const sentiment = panicStates.has(battle.state) ? "panic" : fomoStates.has(battle.state) ? "fomo" : "neutral";
      return {
        ...sourceBase,
        sentiment,
        tam_ly_f0: battle.label,
        nguyen_nhan_3_giay: battle.interpretation,
        tu_khoa_nhan_manh: (battle.evidence || []).slice(0, 3).map((item) => item.label),
        battle_context: battle
      };
    }

    if (redCandle && (nearSupport || oversold)) {
      return {
        ...sourceBase,
        sentiment: "neutral",
        tam_ly_f0: "Kiểm tra hỗ trợ",
        nguyen_nhan_3_giay: `Giá giảm ${Math.abs(movePercent).toFixed(2)}% nhưng đang gần hỗ trợ ${formatPrice(market.nearest_support)}, RSI ${formatIndicator(market.rsi14)}. Áp lực bán có thật, nhưng không nên bán đuổi khi giá đã vào vùng dễ có lực đỡ.`,
        tu_khoa_nhan_manh: ["gần hỗ trợ", "RSI", "không bán đuổi"]
      };
    }

    if (redCandle && strongMove && highVolume && market.trend === "downtrend") {
      return {
        ...sourceBase,
        sentiment: "panic",
        tam_ly_f0: "Bên bán áp đảo",
        nguyen_nhan_3_giay: `Nến giảm ${Math.abs(movePercent).toFixed(2)}%, khối lượng gấp ${formatIndicator(volumeRatio)} lần trung bình. Giá dưới MA20 và MA50, xu hướng trung hạn đang giảm nên lực ép giá có độ tin cậy cao.`,
        tu_khoa_nhan_manh: ["khối lượng cao", "dưới MA50", "ép giá"]
      };
    }

    if (redCandle && market.trend === "uptrend" && market.price_vs_ma50 === "above") {
      return {
        ...sourceBase,
        sentiment: "neutral",
        tam_ly_f0: "Điều chỉnh ngắn hạn",
        nguyen_nhan_3_giay: `Nến giảm ${Math.abs(movePercent).toFixed(2)}% nhưng giá vẫn trên MA50. Bối cảnh lớn còn tăng, đây nghiêng về nhịp điều chỉnh hơn là đảo chiều; theo dõi hỗ trợ ${formatPrice(market.nearest_support)}.`,
        tu_khoa_nhan_manh: ["trên MA50", "điều chỉnh", "hỗ trợ"]
      };
    }

    if (redCandle && strongMove && highVolume) {
      return {
        ...sourceBase,
        sentiment: "panic",
        tam_ly_f0: "Bán mạnh",
        nguyen_nhan_3_giay: `Nến giảm ${Math.abs(movePercent).toFixed(2)}% với khối lượng ${formatIndicator(volumeRatio)} lần trung bình. Lực bán đang mạnh, nhưng xu hướng tổng thể ${market.trend_label.toLowerCase()} nên cần đợi xác nhận tại hỗ trợ.`,
        tu_khoa_nhan_manh: ["bán mạnh", "khối lượng cao", "đợi xác nhận"]
      };
    }

    if (greenCandle && (nearResistance || overbought)) {
      return {
        ...sourceBase,
        sentiment: "neutral",
        tam_ly_f0: "Sát vùng cản",
        nguyen_nhan_3_giay: `Giá tăng ${Math.abs(movePercent).toFixed(2)}% nhưng đang gần kháng cự ${formatPrice(market.nearest_resistance)}, RSI ${formatIndicator(market.rsi14)}. Lực mua có, song mua đuổi lúc này dễ bị kẹp nếu không vượt cản.`,
        tu_khoa_nhan_manh: ["gần kháng cự", "RSI", "tránh mua đuổi"]
      };
    }

    if (greenCandle && strongMove && highVolume && market.trend === "uptrend") {
      return {
        ...sourceBase,
        sentiment: "fomo",
        tam_ly_f0: "Dòng tiền hưng phấn",
        nguyen_nhan_3_giay: `Nến tăng ${Math.abs(movePercent).toFixed(2)}%, khối lượng gấp ${formatIndicator(volumeRatio)} lần trung bình. Giá trên MA20 và MA50, dòng tiền đang đi cùng xu hướng tăng nhưng F0 vẫn nên tránh mua đuổi.`,
        tu_khoa_nhan_manh: ["khối lượng cao", "trên MA50", "mua đuổi"]
      };
    }

    if (lowVolume) {
      return {
        ...sourceBase,
        sentiment: "neutral",
        tam_ly_f0: "Cạn cung",
        nguyen_nhan_3_giay: `Biến động nhỏ, khối lượng chỉ bằng ${formatIndicator(volumeRatio)} lần trung bình. Giá đang ${market.trend_label.toLowerCase()}, lực mua bán đều chưa quyết liệt; đây giống nhịp tích lũy hơn là tín hiệu hành động.`,
        tu_khoa_nhan_manh: ["khối lượng thấp", "cạn cung", "tích lũy"]
      };
    }

    return {
      ...sourceBase,
      sentiment: "neutral",
      tam_ly_f0: greenCandle ? "Hồi phục nhẹ" : redCandle ? "Phòng thủ" : "Lưỡng lự",
      nguyen_nhan_3_giay: `Nến biến động ${Math.abs(movePercent).toFixed(2)}%, chưa đủ mạnh để kết luận. Xu hướng ${market.trend_label.toLowerCase()}, RSI ${formatIndicator(market.rsi14)}; giá cần vượt kháng cự ${formatPrice(market.nearest_resistance)} hoặc mất hỗ trợ ${formatPrice(market.nearest_support)}.`,
      tu_khoa_nhan_manh: ["xu hướng tổng", "RSI", "hỗ trợ kháng cự"]
    };
  }

  function formatIndicator(value) {
    return isFiniteNumber(value) ? Number(value).toFixed(2) : "--";
  }

  function averageFinite(values) {
    const numbers = values.filter(isFiniteNumber);
    if (numbers.length === 0) {
      return null;
    }

    return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
  }

  function buildLiveAnalysis(symbol, context, news, iboardContext, cachedAnalysis) {
    const chart = iboardContext?.chartContext || {};
    if (!hasChartCandle(chart)) {
      return null;
    }

    const selected = context?.selected || null;
    const chartMove = firstFinite(chart.candleChange, chart.close - chart.open);
    const chartMovePercent = firstFinite(
      chart.candleChangePercent,
      chart.open ? (chartMove / chart.open) * 100 : null
    );
    const candleRangePercent = chart.open
      ? ((chart.high - chart.low) / chart.open) * 100
      : null;
    const strongMove = Math.abs(chartMovePercent || 0) >= 0.65
      || Math.abs(candleRangePercent || 0) >= 1.15;
    const redCandle = chart.close < chart.open || (chartMovePercent !== null && chartMovePercent < -0.05);
    const greenCandle = chart.close > chart.open || (chartMovePercent !== null && chartMovePercent > 0.05);
    const percentText = chartMovePercent !== null ? `${Math.abs(chartMovePercent).toFixed(2)}%` : "nho";
    const sourceBase = {
      symbol,
      timestamp: null,
      mockTimestamp: selected?.timestamp || null,
      source: "ssi-chart-click"
    };

    if (redCandle && strongMove) {
      return {
        ...sourceBase,
        sentiment: "panic",
        tam_ly_f0: "Hoang loan thao chay",
        nguyen_nhan_3_giay: `Cot da bam la nen do bien do ${percentText}: C ${formatPrice(chart.close)} thap hon O ${formatPrice(chart.open)}. Ap luc ban tren chart ro, tape chi la doi chieu hien tai.`,
        tu_khoa_nhan_manh: ["cot da bam", "nen do", "ap luc ban"]
      };
    }

    if (greenCandle && strongMove) {
      return {
        ...sourceBase,
        sentiment: "fomo",
        tam_ly_f0: "FOMO mua duoi",
        nguyen_nhan_3_giay: `Cot da bam la nen xanh bien do ${percentText}: C ${formatPrice(chart.close)} cao hon O ${formatPrice(chart.open)}. Dong tien dang keo gia, can coi volume de tranh mua duoi.`,
        tu_khoa_nhan_manh: ["cot da bam", "nen xanh", "mua duoi"]
      };
    }

    if (redCandle) {
      return {
        ...sourceBase,
        sentiment: "neutral",
        tam_ly_f0: "Phong thu",
        nguyen_nhan_3_giay: `Cot da bam nghieng do nhe: C ${formatPrice(chart.close)} thap hon O ${formatPrice(chart.open)}, bien do chua lon. Day la nhip phong thu, can doi them volume xac nhan.`,
        tu_khoa_nhan_manh: ["cot da bam", "phong thu", "volume"]
      };
    }

    if (greenCandle) {
      return {
        ...sourceBase,
        sentiment: "neutral",
        tam_ly_f0: "Hoi phuc nhe",
        nguyen_nhan_3_giay: `Cot da bam xanh nhe: C ${formatPrice(chart.close)} cao hon O ${formatPrice(chart.open)}. Luc mua co nhung chua bung no, nen can them volume ho tro.`,
        tu_khoa_nhan_manh: ["cot da bam", "xanh nhe", "volume"]
      };
    }

    return {
      ...sourceBase,
      sentiment: "neutral",
      tam_ly_f0: "Luong lu",
      nguyen_nhan_3_giay: `Cot da bam gan nhu doji: O va C sat nhau, bien do hep. Luc mua ban dang giang co, chua nen ket luan theo gia realtime.`,
      tu_khoa_nhan_manh: ["cot da bam", "doji", "giang co"]
    };
  }

  function buildChartClickFallbackAnalysis(symbol, iboardContext) {
    const price = iboardContext?.priceContext || {};
    const changePercent = firstFinite(price.changePercent, 0);
    const lastPrice = firstFinite(price.lastPrice);
    const volume = firstFinite(price.totalVolume);
    const falling = changePercent <= -0.45;
    const rising = changePercent >= 0.45;

    if (falling) {
      return {
        symbol,
        timestamp: null,
        source: "ssi-chart-click",
        sentiment: "panic",
        tam_ly_f0: "Phong thu",
        nguyen_nhan_3_giay: `Cot da bam nam trong chart; SSI snapshot dang giam ${Math.abs(changePercent).toFixed(2)}%. Gia ${formatPrice(lastPrice)}, dong tien phong thu, can xem them volume.`,
        tu_khoa_nhan_manh: ["cot da bam", "giam", "phong thu"]
      };
    }

    if (rising) {
      return {
        symbol,
        timestamp: null,
        source: "ssi-chart-click",
        sentiment: "fomo",
        tam_ly_f0: "FOMO mua duoi",
        nguyen_nhan_3_giay: `Cot da bam nam trong chart; SSI snapshot dang tang ${changePercent.toFixed(2)}%. Gia ${formatPrice(lastPrice)}, dong tien co luc keo, tranh mua duoi vo vang.`,
        tu_khoa_nhan_manh: ["cot da bam", "tang", "mua duoi"]
      };
    }

    return {
      symbol,
      timestamp: null,
      source: "ssi-chart-click",
      sentiment: "neutral",
      tam_ly_f0: "Luong lu",
      nguyen_nhan_3_giay: `Cot da bam nam trong chart; gia ${formatPrice(lastPrice)} chua tao bien dong ro. Nen xem them volume ${formatCompactNumber(volume)} va vung nen ke ben.`,
      tu_khoa_nhan_manh: ["cot da bam", "luong lu", "volume"]
    };
  }

  function hasChartCandle(chart) {
    return Boolean(chart)
      && isFiniteNumber(chart.open)
      && isFiniteNumber(chart.high)
      && isFiniteNumber(chart.low)
      && isFiniteNumber(chart.close);
  }

  function hasLiveContext(context) {
    if (!context) {
      return false;
    }
    const price = context.priceContext || {};
    const orderBook = context.orderBook || {};
    return Object.values(price).some(isFiniteNumber)
      || context.tape?.length > 0
      || orderBook.bids?.length > 0
      || orderBook.asks?.length > 0;
  }

  function parseMarketNumber(value) {
    const raw = String(value ?? "").replace(/\u2212/g, "-").trim();
    const match = raw.match(/[+-]?\d[\d.,]*(?:\s*[KM])?/i);
    if (!match) {
      return null;
    }

    const token = match[0].trim();
    const unitMatch = token.match(/([KM])\s*$/i);
    const multiplier = unitMatch?.[1]?.toUpperCase() === "M"
      ? 1000000
      : unitMatch?.[1]?.toUpperCase() === "K"
        ? 1000
        : 1;
    const numericToken = token.replace(/[^\d.,+-]/g, "");
    const normalized = normalizeNumericToken(numericToken);
    const number = Number(normalized);

    return Number.isFinite(number) ? number * multiplier : null;
  }

  function normalizeNumericToken(token) {
    if (!token) {
      return "";
    }

    const hasDot = token.includes(".");
    const hasComma = token.includes(",");

    if (hasDot && hasComma) {
      return token.replace(/,/g, "");
    }

    if (hasComma) {
      const parts = token.split(",");
      const lastPart = parts[parts.length - 1];
      if (parts.length > 1 && lastPart.length === 3) {
        return parts.join("");
      }
      return token.replace(",", ".");
    }

    return token;
  }

  function matchNumberAfter(text, labels) {
    for (const label of labels) {
      const pattern = new RegExp(`${escapeRegExp(label)}\\s*:?\\s*([+-]?\\d[\\d.,]*(?:\\s*[KM])?)`, "i");
      const match = text.match(pattern);
      if (match) {
        return parseMarketNumber(match[1]);
      }

      const foldedPattern = new RegExp(`${escapeRegExp(foldText(label))}\\s*:?\\s*([+-]?\\d[\\d.,]*(?:\\s*[KM])?)`, "i");
      const foldedMatch = foldText(text).match(foldedPattern);
      if (foldedMatch) {
        return parseMarketNumber(foldedMatch[1]);
      }
    }
    return null;
  }

  function matchPairAfter(text, labels) {
    for (const label of labels) {
      const pattern = new RegExp(`${escapeRegExp(label)}\\s*:?\\s*([+-]?\\d[\\d.,]*)\\s*/\\s*([+-]?\\d[\\d.,]*)`, "i");
      const match = text.match(pattern);
      if (match) {
        return [parseMarketNumber(match[1]), parseMarketNumber(match[2])];
      }

      const foldedPattern = new RegExp(`${escapeRegExp(foldText(label))}\\s*:?\\s*([+-]?\\d[\\d.,]*)\\s*/\\s*([+-]?\\d[\\d.,]*)`, "i");
      const foldedMatch = foldText(text).match(foldedPattern);
      if (foldedMatch) {
        return [parseMarketNumber(foldedMatch[1]), parseMarketNumber(foldedMatch[2])];
      }
    }
    return null;
  }

  function extractMarketNumberTokens(text) {
    return Array.from(String(text || "").matchAll(/[+-]?\d[\d.,]*(?:\s*[KM])?/gi))
      .map((match) => ({ raw: match[0], value: parseMarketNumber(match[0]) }))
      .filter((item) => item.value !== null);
  }

  function normalizeText(value) {
    return String(value || "")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function foldText(value) {
    return normalizeText(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase();
  }

  function includesAny(source, needles) {
    return needles.some((needle) => source.includes(needle));
  }

  function inferSymbolFromText(text) {
    const upperText = String(text || "").toUpperCase();
    const patterns = [
      /\b([A-Z][A-Z0-9]{1,5})\s*\(\s*(?:HOSE|HNX|UPCOM)\s*\)/,
      /\b([A-Z][A-Z0-9]{1,5})\s*[·-]\s*(?:\d+\s*[MHDW]?|[DWM])\s*[·-]\s*(?:HOSE|HNX|UPCOM)\b/,
      /\b(?:HOSE|HNX|UPCOM):([A-Z][A-Z0-9]{1,5})\b/
    ];
    for (const pattern of patterns) {
      const match = upperText.match(pattern);
      if (match && isLikelyTicker(match[1])) {
        return match[1];
      }
    }
    return SYMBOLS.find((symbol) => new RegExp(`\\b${symbol}\\b`).test(upperText)) || null;
  }

  function isLikelyTicker(value) {
    return /^[A-Z]{3}$/.test(String(value || "").trim().toUpperCase());
  }

  function normalizeTicker(value) {
    if (!value) {
      return null;
    }
    const ticker = String(value)
      .replace(/^(?:HOSE|HNX|UPCOM):/i, "")
      .trim()
      .toUpperCase();
    return isLikelyTicker(ticker) ? ticker : null;
  }

  function findFirstIndex(text, needles) {
    return needles.reduce((best, needle) => {
      const index = text.indexOf(needle);
      if (index < 0) {
        return best;
      }
      return best < 0 ? index : Math.min(best, index);
    }, -1);
  }

  function segmentBetween(text, startLabels, endLabels) {
    const start = findFirstIndex(text, startLabels);
    if (start < 0) {
      return "";
    }
    const afterStart = text.slice(start);
    const end = findFirstIndex(afterStart.slice(1), endLabels);
    return end >= 0 ? afterStart.slice(0, end + 1) : afterStart;
  }

  function normalizeTimeframe(value) {
    const raw = String(value || "").trim();
    if (!raw) {
      return DEFAULT_TIMEFRAME;
    }
    if (/^\d+$/.test(raw)) {
      return `${raw}m`;
    }
    if (/^(1D|D|5D|1M|3M|6M|1Y|5Y|ALL)$/i.test(raw)) {
      return raw.toUpperCase() === "D" ? DEFAULT_TIMEFRAME : raw.toUpperCase();
    }
    if (/^\d+m$/i.test(raw)) {
      return raw.toLowerCase();
    }
    return DEFAULT_TIMEFRAME;
  }

  function sanitizeMarketContext(value) {
    if (Array.isArray(value)) {
      return value.map(sanitizeMarketContext);
    }
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, sanitizeMarketContext(item)])
      );
    }
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }
    return value;
  }

  function hasInvalidNumber(value) {
    if (Array.isArray(value)) {
      return value.some(hasInvalidNumber);
    }
    if (value && typeof value === "object") {
      return Object.values(value).some(hasInvalidNumber);
    }
    return typeof value === "number" && !Number.isFinite(value);
  }

  function firstFinite(...values) {
    const value = values.find(isFiniteNumber);
    return value ?? null;
  }

  function isFiniteNumber(value) {
    return typeof value === "number" && Number.isFinite(value);
  }

  function sumTapeVolume(tape, side) {
    return (tape || [])
      .filter((row) => row.side === side)
      .reduce((sum, row) => sum + (isFiniteNumber(row.volume) ? row.volume : 0), 0);
  }

  function sumOrderVolume(rows) {
    return (rows || []).reduce((sum, row) => sum + (isFiniteNumber(row.volume) ? row.volume : 0), 0);
  }

  function buildFallbackAnalysis(symbol, context, news) {
    const selected = context.selected;
    const first = context.candles[0];
    const last = context.candles[context.candles.length - 1];
    const change = last && first ? ((last.close - first.open) / first.open) * 100 : 0;
    const averageVolume = context.candles.reduce((sum, candle) => sum + candle.volume, 0) / Math.max(1, context.candles.length);
    const volumeRatio = selected.volume / Math.max(1, averageVolume);
    const redCandle = selected.close < selected.open;
    const bigMove = Math.abs((selected.close - selected.open) / selected.open) >= 0.025;

    if (news.length === 0) {
      return {
        symbol,
        timestamp: selected.timestamp,
        sentiment: bigMove && redCandle ? "panic" : "neutral",
        tam_ly_f0: bigMove && redCandle ? "Hoảng loạn tháo chạy" : "Lưỡng lự",
        nguyen_nhan_3_giay: volumeRatio < 0.85
          ? "Không có tin mới gần phiên; giá nén lại với volume thấp, giống vùng tích lũy và cạn cung."
          : "Không có tin mới gần phiên; biến động chủ yếu đến từ hành vi giá và dòng tiền ngắn hạn.",
        tu_khoa_nhan_manh: volumeRatio < 0.85
          ? ["không có tin mới", "volume thấp", "tích lũy"]
          : ["hành vi giá", "dòng tiền ngắn hạn"]
      };
    }

    if (change > 2.5 && volumeRatio >= 1.05) {
      return {
        symbol,
        timestamp: selected.timestamp,
        sentiment: "fomo",
        tam_ly_f0: "FOMO mua đuổi",
        nguyen_nhan_3_giay: "Giá và volume cùng tăng; tin gần phiên làm dòng tiền ngắn hạn hưng phấn mua đuổi.",
        tu_khoa_nhan_manh: ["volume tăng", "mua đuổi", "tin gần phiên"]
      };
    }

    if (redCandle && volumeRatio >= 1.1) {
      return {
        symbol,
        timestamp: selected.timestamp,
        sentiment: "panic",
        tam_ly_f0: "Hoảng loạn tháo chạy",
        nguyen_nhan_3_giay: "Nến đỏ kèm volume cao; nhà đầu tư phản ứng phòng thủ với tin gần phiên và áp lực bán.",
        tu_khoa_nhan_manh: ["nến đỏ", "volume cao", "áp lực bán"]
      };
    }

    return {
      symbol,
      timestamp: selected.timestamp,
      sentiment: "neutral",
      tam_ly_f0: "Lưỡng lự",
      nguyen_nhan_3_giay: "Giá chưa rõ hướng; tin gần phiên đã phản ánh phần lớn, dòng tiền đang chờ tín hiệu mới.",
      tu_khoa_nhan_manh: ["chưa rõ hướng", "chờ tín hiệu mới"]
    };
  }

  function showLoadingWidget(event, trigger) {
    const root = getRoot();
    if (!root) {
      return;
    }

    const widget = root.querySelector(".fp-widget");
    const modeLabel = trigger === "chart-click" || trigger === "overlay" || trigger === "frame-click"
      ? "Dang doc nen TradingView"
      : "Dang lap boi canh";

    widget.className = "fp-widget fp-widget-loading fp-widget-neutral";
    widget.dataset.source = "loading";
    widget.innerHTML = `
      <div class="fp-widget-header">
        <div>
          <div class="fp-widget-symbol">${state.activeSymbol || "FinPilot"}</div>
          <div class="fp-widget-time">${modeLabel}</div>
        </div>
        <div class="fp-widget-actions">
          <span class="fp-sentiment-pill">Loading</span>
          <button class="fp-widget-close" type="button" aria-label="Dong FinPilot">x</button>
        </div>
      </div>
      <div class="fp-loading-title">Dang phan tich cot da bam</div>
      <div class="fp-loading-copy">Doc OHLCV tu chart memory, tinh MA/RSI va kiem tra nguon du lieu...</div>
      <div class="fp-loading-bar"><span></span></div>
    `;
    widget.classList.remove("fp-hidden");
    positionWidget(widget, event.clientX, event.clientY);
  }

  function showMissWidget(event, title = "Chua bat duoc nen") {
    const root = getRoot();
    if (!root) {
      return;
    }

    const widget = root.querySelector(".fp-widget");
    widget.className = "fp-widget fp-widget-miss fp-widget-neutral";
    widget.dataset.source = "miss";
    widget.innerHTML = `
      <div class="fp-widget-header">
        <div>
          <div class="fp-widget-symbol">${state.activeSymbol || "FinPilot"}</div>
          <div class="fp-widget-time">Bấm sát thân hoặc râu nến</div>
        </div>
        <div class="fp-widget-actions">
          <span class="fp-sentiment-pill">Hướng dẫn</span>
          <button class="fp-widget-close" type="button" aria-label="Đóng FinPilot">×</button>
        </div>
      </div>
      <div class="fp-loading-title">${title}</div>
      <div class="fp-loading-copy">FinPilot chỉ phân tích khi đọc được OHLCV thật từ biểu đồ. Bấm sát thân/râu nến hơn, hoặc phóng to chart rồi thử lại.</div>
    `;
    widget.classList.remove("fp-hidden");
    positionWidget(
      widget,
      Number(event?.clientX) || window.innerWidth / 2,
      Number(event?.clientY) || window.innerHeight / 2
    );
  }

  function showWidget(event, analysis, context, news, iboardContext, requestId = null, options = {}) {
    if (!isActiveAnalysisRequest(requestId)) {
      return;
    }

    const root = getRoot();
    if (!root) {
      return;
    }

    const widget = root.querySelector(".fp-widget");
    invalidateWidgetAiRequest();
    state.currentWidget = { event, analysis, context, news, iboardContext, detailsOpen: false };
    const selected = context.selected;
    const newsBadge = news.length > 0 ? `${news.length} tin trước nến` : "Chỉ phân tích kỹ thuật";
    const price = iboardContext?.priceContext || {};
    const chart = iboardContext?.chartContext || {};
    const orderBook = iboardContext?.orderBook || {};
    const tape = iboardContext?.tape || [];
    const market = analysis.market_context || context.marketContext || null;
    const battle = analysis.battle_context || context.battleContext || buildCandleBattleContext(context);
    const planTimeframe = context.timeframe || analysis.timeframe || selected?.timeframe || chart.timeframe || DEFAULT_TIMEFRAME;
    state.currentWidget.battle = battle;
    state.currentWidget.timeframe = planTimeframe;
    const battleShift = battle?.battle_shift || null;
    const battleShiftActionable = Boolean(
      battleShift?.available
      && battleShift?.actionable
      && battleShift?.label
      && battleShift?.interpretation
    );
    const battleDisplayLabel = battleShiftActionable ? battleShift.label : battle?.label;
    const battleDisplayInterpretation = battleShiftActionable
      ? battleShift.interpretation
      : battle?.interpretation;
    const widgetSentiment = battle?.side === "buyers" ? "fomo" : battle?.side === "sellers" ? "panic" : analysis.sentiment;
    const levelAlert = buildLevelAlertText(market);
    const liveContext = hasLiveContext(iboardContext);
    const source = analysis.source || (liveContext ? "ssi-dom" : "mock");
    const chartClick = source === "ssi-chart-click";
    const tvMemory = source === "tv-memory";
    const ssiSnapshot = source === "ssi-dom";
    const mockSource = source === "mock" || source === "mock-cache";
    const livePrice = firstFinite(price.lastPrice);
    const chartClose = firstFinite(chart.close);
    const totalVolume = firstFinite(price.totalVolume);
    let contextSummary = [
      livePrice !== null ? `SSI ${formatPrice(livePrice)}` : null,
      totalVolume !== null ? `KL ${formatCompactNumber(totalVolume)}` : null,
      `Khung ${formatDisplayTimeframe(chart.timeframe || DEFAULT_TIMEFRAME)}`
    ].filter(Boolean).join(" · ");

    if (chartClick && hasChartCandle(chart)) {
      contextSummary = [
        `O ${formatPrice(chart.open)}`,
        `H ${formatPrice(chart.high)}`,
        `L ${formatPrice(chart.low)}`,
        `C ${formatPrice(chart.close)}`,
        chart.volume !== null && chart.volume !== undefined ? `Vol ${formatCompactNumber(chart.volume)}` : null
      ].filter(Boolean).join(" / ");
    }
    if (tvMemory && selected) {
      contextSummary = [
        `O ${formatPrice(selected.open)}`,
        `H ${formatPrice(selected.high)}`,
        `L ${formatPrice(selected.low)}`,
        `C ${formatPrice(selected.close)}`,
        selected.volume !== null && selected.volume !== undefined ? `KL ${formatCompactNumber(selected.volume)}` : null
      ].filter(Boolean).join(" / ");
    }
    if (mockSource && selected) {
      contextSummary = [
        `Mock O ${formatPrice(selected.open)}`,
        `H ${formatPrice(selected.high)}`,
        `L ${formatPrice(selected.low)}`,
        `C ${formatPrice(selected.close)}`
      ].join(" / ");
    }

    widget.className = `fp-widget fp-widget-${widgetSentiment}`;
    widget.dataset.sentiment = widgetSentiment;
    widget.dataset.source = source;
    widget.dataset.hasLiveContext = String(liveContext);
    widget.dataset.tapeRows = String(tape.length);
    widget.dataset.hasInvalidNumber = String(hasInvalidNumber(iboardContext));
    widget.dataset.marketContext = market ? JSON.stringify(market) : "";
    widget.dataset.battleShiftActionable = String(battleShiftActionable);
    widget.dataset.battleShiftLabel = battleShiftActionable ? battleShift.label : "";
    widget.dataset.battleShiftInterpretation = battleShiftActionable ? battleShift.interpretation : "";
    widget.innerHTML = "";
    updateSourceBadge(getSourceBadgeLabel(source), source, buildSourceBadgeDetail(source, analysis, context));

    const displayTimestamp = chartClick
      ? null
      : tvMemory
        ? selected.timestamp
        : ssiSnapshot
        ? (analysis.timestamp || iboardContext?.capturedAt || new Date().toISOString())
        : selected.timestamp;
    const displayTimeframe = formatDisplayTimeframe(
      chartClick
        ? chart.timeframe || DEFAULT_TIMEFRAME
        : analysis.timeframe || selected.timeframe || DEFAULT_TIMEFRAME
    );
    const timeframeSuffix = displayTimeframe === "đang hiển thị" ? "" : ` · ${displayTimeframe}`;
    const timeLabel = chartClick
      ? `Cột đã bấm${timeframeSuffix}`
      : tvMemory
        ? `Nến ${formatCandleTimestamp(displayTimestamp, analysis.timeframe || selected.timeframe || DEFAULT_TIMEFRAME)}${timeframeSuffix}`
        : ssiSnapshot
        ? `SSI snapshot ${formatDate(displayTimestamp)}`
        : formatDate(displayTimestamp);

    const header = document.createElement("div");
    header.className = "fp-widget-header";
    header.innerHTML = `
      <div>
        <div class="fp-widget-symbol">${analysis.symbol}</div>
        <div class="fp-widget-time">${timeLabel}</div>
      </div>
      <div class="fp-widget-actions">
        <span class="fp-sentiment-pill">${escapeHtml(battle?.intensity_label || SENTIMENT_LABELS[widgetSentiment])}</span>
        <button class="fp-widget-copy" type="button" title="Sao chép" aria-label="Sao chép phân tích">${copyIconHtml()}</button>
        <button class="fp-widget-close" type="button" aria-label="Đóng FinPilot">×</button>
      </div>
    `;

    const title = document.createElement("div");
    title.className = "fp-widget-title";
    title.textContent = battle?.available ? battleDisplayLabel : analysis.tam_ly_f0;

    const battleSectionLabel = document.createElement("div");
    battleSectionLabel.className = "fp-widget-section-label fp-widget-battle-label";
    battleSectionLabel.textContent = battle?.available ? "Thế trận" : "Phân tích";

    const reason = document.createElement("p");
    reason.className = "fp-widget-reason";
    const displayKeywords = battle?.available
      ? (battle.evidence || []).slice(0, 3).map((item) => item.label)
      : (analysis.tu_khoa_nhan_manh || []);
    renderHighlightedText(
      reason,
      battle?.available ? battleDisplayInterpretation : analysis.nguyen_nhan_3_giay,
      displayKeywords
    );

    const quickLine = document.createElement("div");
    quickLine.className = "fp-widget-quickline";
    quickLine.textContent = [
      selected?.close !== null && selected?.close !== undefined ? `C ${formatPrice(selected.close)}` : null,
      selected?.volume !== null && selected?.volume !== undefined ? `KL ${formatCompactNumber(selected.volume)}` : null
    ].filter(Boolean).join(" · ");

    const battleMeta = document.createElement("div");
    battleMeta.className = "fp-battle-meta";
    if (battle?.available) {
      const sideLabel = battle.side === "buyers" ? "Mua đang dẫn" : battle.side === "sellers" ? "Bán đang dẫn" : "Chưa phân thắng bại";
      battleMeta.textContent = `${sideLabel} · Cường độ ${String(battle.intensity_label || "--").toLowerCase()}`;
    }

    const battleLevels = document.createElement("div");
    battleLevels.className = "fp-battle-levels";
    if (battle?.available) {
      battleLevels.innerHTML = `
        <div class="fp-battle-level-row fp-battle-confirm"><span>Xác nhận</span><strong>${escapeHtml(battle.confirmation?.label || "Chờ nến sau")}</strong></div>
        <div class="fp-battle-level-row fp-battle-invalidate"><span>Bác bỏ</span><strong>${escapeHtml(battle.invalidation?.label || "Chưa xác định")}</strong></div>
      `;
    }

    const setupActions = document.createElement("div");
    setupActions.className = "fp-widget-plan-actions";
    if (battle?.available && selected?.timestamp) {
      const trackedPlan = findWatchingSetupPlan(analysis.symbol, planTimeframe, selected.timestamp);
      const trackButton = document.createElement("button");
      trackButton.className = `fp-setup-track${trackedPlan ? " fp-active" : ""}`;
      trackButton.type = "button";
      trackButton.disabled = Boolean(trackedPlan);
      trackButton.textContent = trackedPlan ? "Đang theo dõi" : "Theo dõi setup";
      setupActions.appendChild(trackButton);
    }

    const contextLine = document.createElement("div");
    contextLine.className = "fp-context-line";
    contextLine.textContent = contextSummary || "SSI DOM snapshot";

    const marketLine = document.createElement("div");
    marketLine.className = "fp-market-line";
    marketLine.textContent = market
      ? [
          `Xu hướng ${market.trend_label}`,
          `MA20 ${formatPrice(market.ma20)}`,
          `MA50 ${formatPrice(market.ma50)}`,
          `RSI ${formatIndicator(market.rsi14)}`,
          `HT ${formatPrice(market.nearest_support)}`,
          `KC ${formatPrice(market.nearest_resistance)}`
        ].join(" · ")
      : "";

    const alertLine = document.createElement("div");
    alertLine.className = "fp-alert-line";
    alertLine.textContent = levelAlert;

    const chips = document.createElement("div");
    chips.className = "fp-keywords";
    displayKeywords.slice(0, 3).forEach((keyword) => {
      const chip = document.createElement("span");
      chip.textContent = keyword;
      chips.appendChild(chip);
    });

    const evidenceSectionLabel = document.createElement("div");
    evidenceSectionLabel.className = "fp-widget-section-label fp-widget-evidence-label";
    evidenceSectionLabel.textContent = "Bằng chứng";

    const footer = document.createElement("div");
    footer.className = "fp-widget-footer";
    const candleInfo = document.createElement("span");
    candleInfo.textContent = chartClick
      ? `Chart C ${formatPrice(chartClose)}`
      : tvMemory
        ? `Đóng cửa ${formatPrice(selected.close)}`
        : ssiSnapshot
          ? `SSI C ${formatPrice(livePrice)}`
          : (selected ? `Mock C ${formatPrice(selected.close)}` : "Mock context");
    const newsInfo = document.createElement("span");
    newsInfo.textContent = ssiSnapshot
      ? `SSI hiện tại · ${tape.length || 0} lệnh`
      : (orderBook.bids?.length || orderBook.asks?.length ? `${newsBadge} · độ sâu` : newsBadge);
    if (chartClick) {
      newsInfo.textContent = "Chart OHLCV";
    }
    if (tvMemory) {
      newsInfo.textContent = `${context.candles?.length || 0} chi tiết · ${market?.lookback_bars || 0} bối cảnh`;
    }
    footer.append(candleInfo, newsInfo);

    const details = document.createElement("div");
    details.className = "fp-widget-details";
    if (battle?.observation) {
      const observationLine = document.createElement("div");
      observationLine.className = "fp-battle-observation";
      observationLine.textContent = `Quan sát: ${battle.observation}`;
      details.append(observationLine);
    }
    details.append(contextLine);
    if (quickLine.textContent) {
      details.append(quickLine);
    }
    if (market) {
      details.append(marketLine);
    }
    if (levelAlert) {
      details.append(alertLine);
    }
    if (!battle?.available) {
      details.append(chips);
    }
    details.append(footer);

    const detailsButton = document.createElement("button");
    detailsButton.className = "fp-widget-details-toggle";
    detailsButton.type = "button";
    const detailsOpenByDefault = hasExperienceCapability("detailedWidget");
    state.currentWidget.detailsOpen = detailsOpenByDefault;
    detailsButton.textContent = detailsOpenByDefault ? "Thu gọn" : "Xem dữ liệu";
    detailsButton.setAttribute("aria-expanded", String(detailsOpenByDefault));

    widget.append(header, battleSectionLabel, title);
    if (battleMeta.textContent) {
      widget.append(battleMeta);
    }
    widget.append(reason);
    if (battle?.available && chips.childElementCount) {
      widget.append(evidenceSectionLabel, chips);
    }
    if (battleLevels.childElementCount) {
      widget.append(battleLevels);
    }
    if (setupActions.childElementCount) {
      widget.append(setupActions);
    }
    widget.append(detailsButton, details);

    const pageIndicator = document.createElement("span");
    pageIndicator.className = "fp-page-indicator";
    pageIndicator.textContent = "1/2";
    widget.appendChild(pageIndicator);

    const nextButton = document.createElement("button");
    nextButton.className = "fp-widget-nav fp-widget-next";
    nextButton.type = "button";
    nextButton.setAttribute("aria-label", "Mở phân tích AI");
    nextButton.setAttribute("title", "Mở phân tích AI");
    nextButton.textContent = "→";
    widget.appendChild(nextButton);
    widget.classList.toggle("fp-details-open", detailsOpenByDefault);
    widget.classList.remove("fp-hidden");
    positionWidget(widget, event.clientX, event.clientY);
    const historyEvidence = tvMemory
      ? buildCandleBattleHistoryEvidence(
          analysis,
          context,
          news,
          event?.altKey ? "alt-click" : "chart-selection"
        )
      : null;
    if (options.recordHistory !== false) {
      addAnalysisHistory({
        title: `${analysis.symbol} · Candle Battle`,
        subtitle: getSourceBadgeLabel(source),
        text: [
          title.textContent,
          reason.textContent,
          contextSummary,
          marketLine.textContent
        ].filter(Boolean).join("\n"),
        evidence: historyEvidence,
        source
      });
    }
    completeAnalysisRequest(requestId);
  }

  function toggleWidgetDetails(button) {
    const widget = button?.closest(".fp-widget");
    if (!widget) {
      return;
    }
    const open = !widget.classList.contains("fp-details-open");
    widget.classList.toggle("fp-details-open", open);
    button.textContent = open ? "Thu gọn" : "Xem dữ liệu";
    button.setAttribute("aria-expanded", String(open));
    if (state.currentWidget) {
      state.currentWidget.detailsOpen = open;
    }
    const event = state.currentWidget?.event;
    if (event) {
      positionWidget(widget, event.clientX, event.clientY);
    }
  }

  function showLocalWidgetPage() {
    const current = state.currentWidget;
    if (!current) {
      return;
    }
    invalidateWidgetAiRequest();
    showWidget(
      current.event,
      current.analysis,
      current.context,
      current.news,
      current.iboardContext,
      null,
      { recordHistory: false }
    );
  }

  async function showAiWidgetPage() {
    const current = state.currentWidget;
    const widget = getRoot()?.querySelector(".fp-widget");
    if (!current || !widget) {
      return;
    }

    const { event, analysis, context, news } = current;
    const aiRequestId = beginWidgetAiRequest();
    renderAiLoadingPage(widget, analysis);
    updateSourceBadge("AI", "ai-loading", "Đang gọi AI phân tích sâu");
    positionWidget(widget, event.clientX, event.clientY);

    const payload = buildTradingViewAiPayload(analysis.symbol, context, news);
    const cacheKey = [
      analysis.symbol,
      context.selected?.timestamp || "",
      context.timeframe || DEFAULT_TIMEFRAME
    ].join("|");

    try {
      const response = await sendRuntimeMessage({
        type: "FINPILOT_AI_ANALYZE",
        payload,
        cacheKey
      });
      if (!isActiveWidgetAiRequest(aiRequestId, current, widget)) {
        return;
      }
      if (!response?.ok) {
        throw new Error(response?.error || "Không thể kết nối AI.");
      }
      updateSourceBadge(response.result?.cached ? "AI cache" : "AI", "ai", response.result?.cached ? "Kết quả AI từ cache" : "Kết quả AI mới");
      renderAiResultPage(widget, analysis, response.result);
    } catch (error) {
      if (!isActiveWidgetAiRequest(aiRequestId, current, widget)) {
        return;
      }
      updateSourceBadge("AI lỗi", "error", error?.message || "Không thể kết nối AI");
      renderAiErrorPage(widget, analysis, error);
    }
    if (!isActiveWidgetAiRequest(aiRequestId, current, widget)) {
      return;
    }
    positionWidget(widget, event.clientX, event.clientY);
  }

  function beginWidgetAiRequest() {
    const requestId = ++state.widgetAiRequestSeq;
    state.activeWidgetAiRequestId = requestId;
    return requestId;
  }

  function invalidateWidgetAiRequest() {
    state.activeWidgetAiRequestId = null;
  }

  function isActiveWidgetAiRequest(requestId, current, widget) {
    return Boolean(
      requestId
      && state.activeWidgetAiRequestId === requestId
      && state.currentWidget === current
      && getRoot()?.querySelector(".fp-widget") === widget
      && !widget.classList.contains("fp-hidden")
    );
  }

  function renderAiLoadingPage(widget, analysis) {
    widget.className = `fp-widget fp-widget-ai fp-widget-${analysis.sentiment}`;
    widget.dataset.source = "ai-loading";
    widget.innerHTML = `
      ${buildAiHeader(analysis, "Đang phân tích")}
      <div class="fp-ai-loading">
        <div class="fp-ai-pulse"></div>
        <div>
          <div class="fp-widget-title">AI đang đọc bối cảnh</div>
          <p class="fp-widget-reason">Đối chiếu thân nến, râu nến, vị trí đóng cửa, khối lượng và bối cảnh trước đúng cây nến đã chọn.</p>
        </div>
      </div>
      ${buildAiBackButton()}
      <span class="fp-page-indicator">2/2</span>
    `;
    widget.classList.remove("fp-hidden");
  }

  function renderAiResultPage(widget, localAnalysis, aiResult) {
    const sentiment = SENTIMENTS.has(aiResult.sentiment) ? aiResult.sentiment : "neutral";
    widget.className = `fp-widget fp-widget-ai fp-widget-${sentiment}`;
    widget.dataset.source = "ai";
    widget.dataset.sentiment = sentiment;
    widget.innerHTML = `
      ${buildAiHeader(localAnalysis, aiResult.cached ? "AI · Đã lưu" : "Phân tích AI", true)}
      <div class="fp-widget-title">${escapeHtml(aiResult.tieu_de)}</div>
      <p class="fp-widget-reason">${escapeHtml(aiResult.phan_tich)}</p>
      <div class="fp-ai-action"><strong>Gợi ý quan sát:</strong> ${escapeHtml(aiResult.hanh_dong_f0)}</div>
      <div class="fp-keywords">
        ${(aiResult.tu_khoa || []).map((keyword) => `<span>${escapeHtml(keyword)}</span>`).join("")}
      </div>
      ${buildAiBackButton()}
      <span class="fp-page-indicator">2/2</span>
    `;
    widget.classList.remove("fp-hidden");
  }

  function renderAiErrorPage(widget, analysis, error) {
    widget.className = `fp-widget fp-widget-ai fp-widget-${analysis.sentiment}`;
    widget.dataset.source = "ai-error";
    widget.innerHTML = `
      ${buildAiHeader(analysis, "AI chưa sẵn sàng")}
      <div class="fp-widget-title">Chưa lấy được phân tích AI</div>
      <p class="fp-widget-reason">${escapeHtml(error?.message || String(error))}</p>
      <button class="fp-ai-retry" type="button">Thử lại</button>
      ${buildAiBackButton()}
      <span class="fp-page-indicator">2/2</span>
    `;
    widget.classList.remove("fp-hidden");
  }

  function buildAiHeader(analysis, label, canCopy = false) {
    const timestamp = state.currentWidget?.context?.selected?.timestamp;
    return `
      <div class="fp-widget-header">
        <div>
          <div class="fp-widget-symbol">${escapeHtml(analysis.symbol)}</div>
          <div class="fp-widget-time">${escapeHtml(label)} · ${escapeHtml(formatCandleTimestamp(timestamp, analysis.timeframe || DEFAULT_TIMEFRAME))}</div>
        </div>
        <div class="fp-widget-actions">
          <span class="fp-sentiment-pill">AI</span>
          ${canCopy ? `<button class="fp-widget-copy" type="button" title="Sao chép" aria-label="Sao chép phân tích">${copyIconHtml()}</button>` : ""}
          <button class="fp-widget-close" type="button" aria-label="Đóng FinPilot">×</button>
        </div>
      </div>
    `;
  }

  function buildAiBackButton() {
    return `<button class="fp-widget-nav fp-widget-back" type="button" aria-label="Quay lại phân tích kỹ thuật" title="Quay lại">←</button>`;
  }

  function getSourceBadgeLabel(source) {
    if (source === "tv-memory") {
      return "TV memory";
    }
    if (source === "ssi-dom" || source === "ssi-chart-click") {
      return "SSI live";
    }
    if (source === "mock" || source === "mock-cache") {
      return "Demo";
    }
    if (source === "ai") {
      return "AI";
    }
    return "Source";
  }

  function buildSourceBadgeDetail(source, analysis, context) {
    const selected = context?.selected || {};
    const date = selected.timestamp
      ? formatCandleTimestamp(selected.timestamp, context?.timeframe || DEFAULT_TIMEFRAME)
      : "";
    if (source === "tv-memory") {
      return `TradingView chart memory${date ? ` · ${date}` : ""}`;
    }
    if (source === "ssi-dom" || source === "ssi-chart-click") {
      return "Dữ liệu thị trường thật từ SSI DOM realtime";
    }
    if (source === "mock" || source === "mock-cache") {
      return "Dữ liệu demo/cache cục bộ; không phải dữ liệu thị trường thật";
    }
    return analysis?.source || source || "Không rõ nguồn";
  }

  function toggleChatPanel() {
    const opening = !state.chatOpen;
    hideLauncherReadyTip();
    if (opening) {
      state.panelReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    state.chatOpen = opening;
    state.panelMenuOpen = false;
    if (opening) {
      state.chatView = "chat";
    }
    renderChatPanel();
    if (state.chatOpen && state.chatView === "chat") {
      window.setTimeout(() => getRoot()?.querySelector(".fp-chat-input")?.focus(), 30);
    }
  }

  function closeChatPanel() {
    const returnFocus = state.panelReturnFocus?.isConnected
      ? state.panelReturnFocus
      : getRoot()?.querySelector(".fp-launcher");
    state.chatOpen = false;
    state.chatView = "chat";
    state.panelMenuOpen = false;
    state.historyOpen = false;
    renderChatPanel();
    state.panelReturnFocus = null;
    window.setTimeout(() => returnFocus?.focus?.(), 0);
  }

  function togglePanelMenu() {
    state.panelMenuOpen = !state.panelMenuOpen;
    renderChatPanel();
    if (state.panelMenuOpen) {
      window.setTimeout(() => getRoot()?.querySelector(".fp-chat-menu-item")?.focus(), 0);
    }
  }

  function switchChatView(view) {
    const nextView = ["chat", "scan", "alerts", "plans", "history", "arena", "settings"].includes(view) ? view : "chat";
    state.chatOpen = true;
    state.chatView = nextView;
    state.panelMenuOpen = false;
    state.historyOpen = false;
    renderChatPanel();

    if (nextView === "chat") {
      window.setTimeout(() => getRoot()?.querySelector(".fp-chat-input")?.focus(), 30);
    } else if (nextView === "arena") {
      window.setTimeout(() => getRoot()?.querySelector(".fp-arena-symbol")?.focus(), 30);
    } else if (nextView === "settings") {
      void loadAiSettingsState();
    } else if (nextView === "scan" && !state.lastWatchlistScan && !state.scanPending) {
      void handleWatchlistScan();
    }
  }

  // --- Bar Replay Arena -----------------------------------------------------
  // Replay a real historical daily series one bar at a time so the user
  // practises taking a stance and setting an invalidation without knowing the
  // future. Scoring lives in replay-arena-engine.js; this layer only fetches
  // bars, drives the state machine and renders.

  const ARENA_MIN_HISTORY_BARS = 24;

  function arenaEngine() {
    return globalThis.FinPilotReplayArenaEngine || null;
  }

  function randomPastDateKey() {
    // Between ~40 and ~430 calendar days ago, biased away from the last few
    // weeks so the fetched window still has future bars to reveal.
    const daysAgo = 40 + Math.floor(Math.random() * 390);
    const target = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(target);
    const lookup = (type) => parts.find((part) => part.type === type)?.value || "";
    return `${lookup("year")}-${lookup("month")}-${lookup("day")}`;
  }

  async function startReplayArena() {
    const engine = arenaEngine();
    if (!engine) {
      state.arena.error = "Không nạp được engine đấu trường.";
      renderChatPanel();
      return;
    }
    const inputEl = getRoot()?.querySelector(".fp-arena-symbol");
    const rawSymbol = inputEl ? inputEl.value : state.arena.symbolInput;
    state.arena.symbolInput = String(rawSymbol || "").trim();
    const symbol = normalizeTicker(state.arena.symbolInput);
    if (!symbol) {
      state.arena.error = "Nhập mã 3 ký tự, ví dụ FPT.";
      renderChatPanel();
      return;
    }
    state.arena.pending = true;
    state.arena.error = "";
    state.arena.status = "loading";
    state.arena.session = null;
    state.arena.recorded = false;
    renderChatPanel();

    const dateKey = randomPastDateKey();
    try {
      const response = await sendRuntimeMessage({
        type: "FINPILOT_SSI_HISTORY",
        payload: { symbol, timeframe: "1D", dateKey }
      }, 12000);
      if (!response?.ok || !response.result) {
        throw new Error(response?.error || "SSI chưa trả dữ liệu cho mã này.");
      }
      const bars = Array.isArray(response.result.analysis_history)
        ? response.result.analysis_history
        : [];
      if (bars.length < ARENA_MIN_HISTORY_BARS) {
        throw new Error("Chuỗi nến lịch sử quá ngắn, thử mã khác.");
      }
      const seed = Math.floor(Math.random() * 1e9);
      const session = engine.createReplaySession({
        symbol,
        timeframe: "1D",
        bars,
        seed,
        entryMode: state.arena.entryMode,
        bothHitPolicy: state.arena.bothHitPolicy,
        feeBpsPerSide: state.arena.feeBpsPerSide,
        slippageBpsPerSide: state.arena.slippageBpsPerSide,
        source: response.result.source || "SSI chart history API",
        provenance: {
          requested_date: dateKey,
          cached: Boolean(response.result.cached),
          diagnostics: response.result.diagnostics || null
        }
      });
      state.arena.session = session;
      state.arena.status = "playing";
      state.arena.invalidationSet = false;
      state.arena.error = "";
    } catch (error) {
      state.arena.status = "idle";
      state.arena.session = null;
      state.arena.error = error?.message || "Không tạo được phiên luyện tập.";
    } finally {
      state.arena.pending = false;
      renderChatPanel();
    }
  }

  function submitArenaDecision(direction) {
    const engine = arenaEngine();
    const session = state.arena.session;
    if (!engine || !session || session.status !== engine.STATUS.AWAITING_DECISION) {
      return;
    }
    try {
      syncArenaInputsFromDom();
      engine.submitDecision(session, {
        direction,
        entryMode: state.arena.entryMode,
        bothHitPolicy: state.arena.bothHitPolicy,
        invalidationPrice: state.arena.invalidationPrice,
        targetPrice: state.arena.targetPrice,
        feeBpsPerSide: state.arena.feeBpsPerSide,
        slippageBpsPerSide: state.arena.slippageBpsPerSide
      });
      if (session.status === engine.STATUS.RESOLVED) {
        recordArenaResult(session);
      }
    } catch (error) {
      state.arena.error = error?.message || "Không ghi được quyết định.";
    }
    renderChatPanel();
  }

  function advanceReplayArena() {
    const engine = arenaEngine();
    const session = state.arena.session;
    if (!engine || !session || session.status !== engine.STATUS.IN_TRADE) {
      return;
    }
    try {
      engine.advanceReplay(session);
      if (session.status === engine.STATUS.RESOLVED) {
        recordArenaResult(session);
      }
    } catch (error) {
      state.arena.error = error?.message || "Không mở được nến tiếp theo.";
    }
    renderChatPanel();
  }

  function exitReplayArena() {
    const engine = arenaEngine();
    const session = state.arena.session;
    if (!engine?.exitTrade || !session || session.status !== engine.STATUS.IN_TRADE) {
      return;
    }
    try {
      const exitInput = getRoot()?.querySelector(".fp-arena-exit-price")?.value;
      engine.exitTrade(session, { price: String(exitInput || "").trim() || undefined });
      recordArenaResult(session);
    } catch (error) {
      state.arena.error = error?.message || "Không thể thoát lệnh luyện tập.";
    }
    renderChatPanel();
  }

  function syncArenaInputsFromDom() {
    const root = getRoot();
    state.arena.entryMode = root?.querySelector(".fp-arena-entry-mode")?.value === "decision_close"
      ? "decision_close"
      : "next_open";
    state.arena.bothHitPolicy = root?.querySelector(".fp-arena-both-hit-policy")?.value === "optimistic"
      ? "optimistic"
      : "conservative";
    state.arena.invalidationPrice = String(root?.querySelector(".fp-arena-stop-price")?.value || "").trim();
    state.arena.targetPrice = String(root?.querySelector(".fp-arena-target-price")?.value || "").trim();
    state.arena.feeBpsPerSide = String(root?.querySelector(".fp-arena-fee-bps")?.value || "0").trim();
    state.arena.slippageBpsPerSide = String(root?.querySelector(".fp-arena-slippage-bps")?.value || "0").trim();
    state.arena.invalidationSet = Boolean(state.arena.invalidationPrice);
  }

  function toggleArenaInvalidation() {
    state.arena.invalidationSet = !state.arena.invalidationSet;
    renderChatPanel();
  }

  function resetReplayArena() {
    state.arena.session = null;
    state.arena.status = "idle";
    state.arena.error = "";
    state.arena.invalidationSet = false;
    state.arena.invalidationPrice = "";
    state.arena.targetPrice = "";
    state.arena.recorded = false;
    renderChatPanel();
    window.setTimeout(() => getRoot()?.querySelector(".fp-arena-symbol")?.focus(), 30);
  }

  function renderArenaChartHtml(session) {
    const engine = arenaEngine();
    const visible = engine?.getVisibleBars?.(session) || [];
    if (!visible.length) {
      return "";
    }
    const window = visible.slice(-18);
    const highs = window.map((bar) => bar.high);
    const lows = window.map((bar) => bar.low);
    const top = Math.max(...highs);
    const bottom = Math.min(...lows);
    const span = top - bottom || 1;
    const decidedIndex = session.decision ? session.decision.decided_at_bar : session.visible_count - 1;
    const columns = window.map((bar) => {
      const isUp = bar.close >= bar.open;
      const wickTop = ((top - bar.high) / span) * 100;
      const wickHeight = ((bar.high - bar.low) / span) * 100;
      const bodyTop = ((top - Math.max(bar.open, bar.close)) / span) * 100;
      const bodyHeight = (Math.abs(bar.close - bar.open) / span) * 100 || 1.5;
      const globalIndex = session.bars.indexOf(bar);
      const isEntry = globalIndex === decidedIndex && session.decision && session.decision.direction !== "skip";
      const cls = ["fp-arena-candle"];
      cls.push(isUp ? "fp-arena-up" : "fp-arena-down");
      if (isEntry) cls.push("fp-arena-entry");
      return `
        <div class="${cls.join(" ")}" title="${escapeHtml(formatDateKeyVi(vietnamDateKeySafe(bar.timestamp)))}">
          <span class="fp-arena-wick" style="top:${wickTop.toFixed(2)}%;height:${wickHeight.toFixed(2)}%"></span>
          <span class="fp-arena-body" style="top:${bodyTop.toFixed(2)}%;height:${bodyHeight.toFixed(2)}%"></span>
        </div>`;
    }).join("");
    return `<div class="fp-arena-chart" role="img" aria-label="Chuỗi nến luyện tập">${columns}</div>`;
  }

  function vietnamDateKeySafe(timestamp) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Ho_Chi_Minh",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).formatToParts(new Date(timestamp));
      const lookup = (type) => parts.find((part) => part.type === type)?.value || "";
      return `${lookup("year")}-${lookup("month")}-${lookup("day")}`;
    } catch (error) {
      return String(timestamp || "").slice(0, 10);
    }
  }

  function renderReplayArenaViewHtml() {
    const engine = arenaEngine();
    const arena = state.arena;
    if (!engine) {
      return `<div class="fp-arena-view"><p class="fp-arena-error" role="alert">Chưa nạp được engine đấu trường. Hãy tải lại trang iBoard.</p></div>`;
    }

    const errorHtml = arena.error
      ? `<p class="fp-arena-error" role="alert">${escapeHtml(arena.error)}</p>`
      : "";

    const session = arena.session;
    if (!session || arena.status === "idle" || arena.status === "loading") {
      const loading = arena.status === "loading" || arena.pending;
      return `
        <div class="fp-arena-view">
          <p class="fp-arena-intro">Đấu trường nến bốc một phiên lịch sử có thật rồi giấu tương lai. Bạn ra quyết định trên nến cuối, hệ thống chấm điểm kỷ luật và diễn biến sau đó.</p>
          <div class="fp-arena-start">
            <label class="fp-arena-label" for="fp-arena-symbol">Mã cổ phiếu</label>
            <div class="fp-arena-start-row">
              <input class="fp-arena-symbol" id="fp-arena-symbol" type="text" maxlength="6"
                placeholder="FPT" autocomplete="off" spellcheck="false"
                value="${escapeHtml(arena.symbolInput || "")}" ${loading ? "disabled" : ""} />
              <button class="fp-arena-begin" type="button" ${loading ? "disabled" : ""}>${loading ? "Đang bốc phiên..." : "Bắt đầu"}</button>
            </div>
          </div>
          ${errorHtml}
          <p class="fp-arena-note">Dùng dữ liệu nến ngày lịch sử từ SSI. Không cần đang trong giờ giao dịch.</p>
          ${renderArenaStatsHtml()}
        </div>
      `;
    }

    const decisionBar = engine.getDecisionBar(session);
    const decisionDate = decisionBar ? formatDateKeyVi(vietnamDateKeySafe(decisionBar.timestamp)) : "";
    const chartHtml = renderArenaChartHtml(session);
    const headerHtml = `
      <div class="fp-arena-session-head">
        <div>
          <strong>${escapeHtml(session.symbol)}</strong>
          <span>${escapeHtml(session.timeframe)} · nến quyết định ${escapeHtml(decisionDate)}</span>
        </div>
        <button class="fp-arena-reset" type="button" title="Phiên mới">Phiên mới</button>
      </div>
    `;

    if (session.status === engine.STATUS.AWAITING_DECISION) {
      return `
        <div class="fp-arena-view">
          ${headerHtml}
          ${chartHtml}
          <p class="fp-arena-prompt">Giá đóng cửa nến cuối: <strong>${formatArenaPrice(decisionBar?.close)}</strong>. Bạn vào lệnh theo hướng nào?</p>
          <div class="fp-arena-plan-grid" aria-label="Kế hoạch lệnh luyện tập">
            <label><span>Khớp lệnh</span><select class="fp-arena-entry-mode">
              <option value="next_open" ${arena.entryMode === "next_open" ? "selected" : ""}>Mở cửa nến kế tiếp</option>
              <option value="decision_close" ${arena.entryMode === "decision_close" ? "selected" : ""}>Đóng cửa nến quyết định</option>
            </select></label>
            <label><span>Khi stop và target cùng chạm</span><select class="fp-arena-both-hit-policy">
              <option value="conservative" ${arena.bothHitPolicy !== "optimistic" ? "selected" : ""}>Thận trọng: tính stop trước</option>
              <option value="optimistic" ${arena.bothHitPolicy === "optimistic" ? "selected" : ""}>Lạc quan: tính target trước</option>
            </select></label>
            <label><span>Giá bác bỏ / stop</span><input class="fp-arena-stop-price" type="number" min="0" step="any" inputmode="decimal" placeholder="Không bắt buộc" value="${escapeHtml(arena.invalidationPrice)}" /></label>
            <label><span>Giá mục tiêu</span><input class="fp-arena-target-price" type="number" min="0" step="any" inputmode="decimal" placeholder="Không bắt buộc" value="${escapeHtml(arena.targetPrice)}" /></label>
            <label><span>Phí mỗi chiều (bps)</span><input class="fp-arena-fee-bps" type="number" min="0" max="500" step="1" value="${escapeHtml(arena.feeBpsPerSide)}" /></label>
            <label><span>Trượt giá mỗi chiều (bps)</span><input class="fp-arena-slippage-bps" type="number" min="0" max="500" step="1" value="${escapeHtml(arena.slippageBpsPerSide)}" /></label>
          </div>
          <div class="fp-arena-actions">
            <button class="fp-arena-decide fp-arena-long" type="button" data-direction="long">Mua (Long)</button>
            <button class="fp-arena-decide fp-arena-short" type="button" data-direction="short">Bán (Short)</button>
            <button class="fp-arena-decide fp-arena-skip" type="button" data-direction="skip">Bỏ qua</button>
          </div>
          ${errorHtml}
        </div>
      `;
    }

    if (session.status === engine.STATUS.IN_TRADE) {
      const trade = session.trade || {};
      const dirLabel = trade.direction === "long" ? "Mua" : "Bán";
      const entryLabel = trade.entry_pending ? "Chờ mở cửa nến kế tiếp" : formatArenaPrice(trade.entry_price);
      return `
        <div class="fp-arena-view">
          ${headerHtml}
          ${chartHtml}
          <div class="fp-arena-trade-stats">
            <span>Lệnh <strong>${dirLabel}</strong></span>
            <span>Giá vào <strong>${entryLabel}</strong></span>
            <span>Stop <strong>${formatArenaPrice(trade.invalidation_price)}</strong></span>
            <span>Mục tiêu <strong>${formatArenaPrice(trade.target_price)}</strong></span>
            <span>Giữ <strong>${trade.bars_held || 0}/${session.max_hold_bars}</strong> nến</span>
            <span>MFE <strong>${formatArenaPct(trade.mfe_pct)}</strong></span>
            <span>MAE <strong>${formatArenaPct(trade.mae_pct)}</strong></span>
          </div>
          <div class="fp-arena-actions">
            <button class="fp-arena-advance" type="button">Mở nến tiếp theo</button>
            <label class="fp-arena-exit-control"><span>Giá thoát (mặc định: close)</span><input class="fp-arena-exit-price" type="number" min="0" step="any" inputmode="decimal" /></label>
            <button class="fp-arena-exit" type="button" ${trade.entry_pending ? "disabled" : ""}>Thoát lệnh</button>
          </div>
          <p class="fp-arena-note">Mỗi nến hé lộ diễn biến sau điểm vào. Lệnh tự chốt khi chạm stop/target hoặc đủ ${session.max_hold_bars} nến; phí và trượt giá được tính vào lợi nhuận ròng.</p>
          ${errorHtml}
        </div>
      `;
    }

    // Resolved
    return `
      <div class="fp-arena-view">
        ${headerHtml}
        ${chartHtml}
        ${renderArenaScoreHtml(session)}
        <div class="fp-arena-actions">
          <button class="fp-arena-reset fp-arena-again" type="button">Chơi phiên khác</button>
        </div>
        ${renderArenaStatsHtml()}
      </div>
    `;
  }

  function renderArenaScoreHtml(session) {
    const score = session.score;
    if (!score) {
      return "";
    }
    const outcomeLabels = {
      target_hit: "Chạm mục tiêu",
      stop_hit: "Chạm cắt lỗ",
      timed_out: "Hết thời gian giữ",
      manual_exit: "Thoát thủ công",
      skipped: "Đã bỏ qua"
    };
    const breakdown = score.breakdown || {};
    const rows = [
      ["Nền tảng", breakdown.base],
      ["Dám ra quyết định", breakdown.took_stance],
      ["Đặt điều kiện bác bỏ", breakdown.set_invalidation],
      ["Đặt mục tiêu", breakdown.planned_target],
      ["Kỷ luật thoát lệnh", breakdown.outcome_discipline],
      ["Chất lượng diễn biến", breakdown.excursion]
    ].filter(([, value]) => Number.isFinite(Number(value)));
    return `
      <section class="fp-arena-score" aria-label="Kết quả phiên">
        <div class="fp-arena-score-total">
          <strong>${score.total}</strong>
          <span>/100 · ${escapeHtml(outcomeLabels[score.outcome] || score.outcome || "")}</span>
        </div>
        <div class="fp-arena-score-metrics">
          <span>Gộp <strong>${formatArenaPct(score.gross_return_pct)}</strong></span>
          <span>Chi phí <strong>${formatArenaPct(score.transaction_cost_pct)}</strong></span>
          <span>Ròng <strong>${formatArenaPct(score.result_return_pct)}</strong></span>
          <span>MFE <strong>${formatArenaPct(score.mfe_pct)}</strong></span>
          <span>MAE <strong>${formatArenaPct(score.mae_pct)}</strong></span>
        </div>
        <ul class="fp-arena-score-breakdown">
          ${rows.map(([label, value]) => `<li><span>${escapeHtml(label)}</span><strong>${Number(value) >= 0 ? "+" : ""}${Number(value)}</strong></li>`).join("")}
        </ul>
        <p class="fp-arena-note">Điểm thưởng cho quy trình: dám ra quyết định và có điều kiện bác bỏ, không chỉ thưởng cho lãi. Đây là luyện tập, không phải khuyến nghị.</p>
      </section>
    `;
  }

  function formatArenaPrice(value) {
    if (value === null || value === undefined || value === "") {
      return "--";
    }
    const number = Number(value);
    return Number.isFinite(number) ? number.toLocaleString("vi-VN", { maximumFractionDigits: 2 }) : "--";
  }

  function formatArenaPct(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
      return "--";
    }
    return `${number >= 0 ? "+" : ""}${number.toFixed(2)}%`;
  }

  // A play counts toward the streak when the score clears this bar; the score
  // already rewards process (taking a stance + setting an invalidation), so the
  // streak measures disciplined sessions rather than lucky outcomes.
  const ARENA_STREAK_THRESHOLD = 60;

  function normalizeArenaStats(raw) {
    const base = createEmptyArenaStats();
    if (!raw || typeof raw !== "object") {
      return base;
    }
    const clampNumber = (value, fallback = 0) => {
      const number = Number(value);
      return Number.isFinite(number) ? number : fallback;
    };
    base.plays = Math.max(0, Math.floor(clampNumber(raw.plays)));
    base.total_score = Math.max(0, clampNumber(raw.total_score));
    base.best_score = Math.min(100, Math.max(0, clampNumber(raw.best_score)));
    base.last_score = Number.isFinite(Number(raw.last_score)) ? Number(raw.last_score) : null;
    base.streak = Math.max(0, Math.floor(clampNumber(raw.streak)));
    base.best_streak = Math.max(0, Math.floor(clampNumber(raw.best_streak)));
    if (raw.by_symbol && typeof raw.by_symbol === "object") {
      for (const [symbol, value] of Object.entries(raw.by_symbol)) {
        if (!/^[A-Z]{3}$/.test(symbol) || !value || typeof value !== "object") {
          continue;
        }
        base.by_symbol[symbol] = {
          plays: Math.max(0, Math.floor(clampNumber(value.plays))),
          total_score: Math.max(0, clampNumber(value.total_score)),
          best_score: Math.min(100, Math.max(0, clampNumber(value.best_score)))
        };
      }
    }
    if (Array.isArray(raw.recent)) {
      base.recent = raw.recent
        .filter((item) => item && typeof item === "object")
        .slice(0, 8)
        .map((item) => ({
          symbol: /^[A-Z]{3}$/.test(item.symbol) ? item.symbol : "",
          score: Math.min(100, Math.max(0, clampNumber(item.score))),
          outcome: typeof item.outcome === "string" ? item.outcome.slice(0, 24) : "",
          at: typeof item.at === "string" ? item.at : ""
        }))
        .filter((item) => item.symbol);
    }
    return base;
  }

  function recordArenaResult(session) {
    const engine = arenaEngine();
    if (!engine || !session || session.status !== engine.STATUS.RESOLVED) {
      return;
    }
    if (state.arena.recorded) {
      return;
    }
    const score = session.score;
    if (!score || !Number.isFinite(Number(score.total))) {
      return;
    }
    state.arena.recorded = true;
    const stats = state.arena.stats || createEmptyArenaStats();
    const total = Math.min(100, Math.max(0, Number(score.total)));
    const symbol = /^[A-Z]{3}$/.test(session.symbol) ? session.symbol : "";

    stats.plays += 1;
    stats.total_score += total;
    stats.best_score = Math.max(stats.best_score, total);
    stats.last_score = total;
    if (total >= ARENA_STREAK_THRESHOLD) {
      stats.streak += 1;
      stats.best_streak = Math.max(stats.best_streak, stats.streak);
    } else {
      stats.streak = 0;
    }

    if (symbol) {
      const perSymbol = stats.by_symbol[symbol] || { plays: 0, total_score: 0, best_score: 0 };
      perSymbol.plays += 1;
      perSymbol.total_score += total;
      perSymbol.best_score = Math.max(perSymbol.best_score, total);
      stats.by_symbol[symbol] = perSymbol;
    }

    stats.recent = [
      {
        symbol,
        score: total,
        outcome: typeof score.outcome === "string" ? score.outcome : "",
        at: new Date().toISOString()
      },
      ...(stats.recent || [])
    ].slice(0, 8);

    state.arena.stats = stats;
    const record = engine.getReplayRecord?.(session);
    if (record && record.schema_version === engine.RECORD_SCHEMA_VERSION) {
      state.arena.records = normalizeArenaRecords([record, ...(state.arena.records || [])]);
    }
    void saveArenaStats();
  }

  function normalizeArenaRecords(raw) {
    const engine = arenaEngine();
    const schemaVersion = engine?.RECORD_SCHEMA_VERSION || "finpilot-replay-record-v2";
    return (Array.isArray(raw) ? raw : [])
      .filter((record) => (
        record
        && typeof record === "object"
        && record.schema_version === schemaVersion
        && /^[A-Z]{3}$/.test(String(record.symbol || ""))
        && Number.isFinite(Date.parse(String(record.decision_date || "")))
      ))
      .slice(0, 100)
      .map((record) => JSON.parse(JSON.stringify(record)));
  }

  async function loadArenaStats() {
    try {
      const stored = await chrome.storage.local.get([ARENA_STATS_STORAGE_KEY, ARENA_RECORDS_STORAGE_KEY]);
      state.arena.stats = normalizeArenaStats(stored?.[ARENA_STATS_STORAGE_KEY]);
      state.arena.records = normalizeArenaRecords(stored?.[ARENA_RECORDS_STORAGE_KEY]);
      renderChatPanel();
    } catch (error) {
      console.warn("[FinPilot] Could not load arena stats", error);
    }
  }

  async function saveArenaStats() {
    try {
      await chrome.storage.local.set({
        [ARENA_STATS_STORAGE_KEY]: normalizeArenaStats(state.arena.stats),
        [ARENA_RECORDS_STORAGE_KEY]: normalizeArenaRecords(state.arena.records)
      });
    } catch (error) {
      console.warn("[FinPilot] Could not save arena stats", error);
    }
  }

  function renderArenaStatsHtml() {
    const stats = state.arena.stats || createEmptyArenaStats();
    if (!stats.plays) {
      return "";
    }
    const average = stats.plays ? Math.round(stats.total_score / stats.plays) : 0;
    const topSymbols = Object.entries(stats.by_symbol)
      .map(([symbol, value]) => ({
        symbol,
        plays: value.plays,
        avg: value.plays ? Math.round(value.total_score / value.plays) : 0,
        best: Math.round(value.best_score)
      }))
      .sort((a, b) => b.plays - a.plays || b.avg - a.avg)
      .slice(0, 3);
    const symbolRows = topSymbols
      .map((item) => `<li><span>${escapeHtml(item.symbol)}</span><strong>${item.avg}</strong><em>${item.plays} phiên · đỉnh ${item.best}</em></li>`)
      .join("");
    return `
      <section class="fp-arena-stats" aria-label="Thành tích luyện tập">
        <div class="fp-arena-stats-head">
          <span>Thành tích của bạn</span>
          <em>${stats.plays} phiên</em>
        </div>
        <div class="fp-arena-stats-grid">
          <div class="fp-arena-stat"><strong>${average}</strong><span>Điểm trung bình</span></div>
          <div class="fp-arena-stat"><strong>${Math.round(stats.best_score)}</strong><span>Điểm cao nhất</span></div>
          <div class="fp-arena-stat"><strong>${stats.streak}</strong><span>Chuỗi hiện tại</span></div>
          <div class="fp-arena-stat"><strong>${stats.best_streak}</strong><span>Chuỗi dài nhất</span></div>
        </div>
        ${symbolRows ? `<ul class="fp-arena-stats-symbols">${symbolRows}</ul>` : ""}
        <p class="fp-arena-note">Chuỗi tính khi đạt tối thiểu ${ARENA_STREAK_THRESHOLD} điểm. Thành tích lưu cục bộ trong trình duyệt.</p>
      </section>
    `;
  }

  async function toggleSettingsPanel() {
    const opening = !state.chatOpen || state.chatView !== "settings";
    state.settingsOpen = opening;
    state.chatOpen = true;
    state.chatView = opening ? "settings" : "chat";
    state.panelMenuOpen = false;
    state.historyOpen = false;
    renderChatPanel();
    if (!opening) {
      return;
    }
    await loadAiSettingsState();
  }

  function closeSettingsPanel() {
    state.settingsOpen = false;
    if (state.chatView === "settings") {
      state.chatView = "chat";
      renderChatPanel();
    }
  }

  function syncSettingsPanelVisibility() {
    state.settingsOpen = state.chatView === "settings";
  }

  async function loadAiSettingsState() {
    try {
      const stored = await chrome.storage.local.get([AI_API_KEY_STORAGE_KEY]);
      const key = String(stored?.[AI_API_KEY_STORAGE_KEY] || "").trim();
      setAiSettingsStatus(
        key ? `AI đã cấu hình ••••${key.slice(-4)}` : "Chưa cấu hình AI",
        key ? "saved" : "idle"
      );
    } catch (error) {
      setAiSettingsStatus("Không đọc được cấu hình key", "error");
    }
  }

  function setAiSettingsStatus(message, status = "idle") {
    const element = getRoot()?.querySelector(".fp-settings-status");
    if (!element) {
      return;
    }
    element.textContent = message;
    element.dataset.state = status;
  }

  function clearChatMemory() {
    state.chatMemory = createEmptyChatMemory();
    renderChatPanel();
  }

  function showToast(title, message = "", durationMs = 2400) {
    const toast = getRoot()?.querySelector(".fp-toast");
    if (!toast) {
      return;
    }
    window.clearTimeout(state.toastTimer);
    toast.innerHTML = `
      <strong>${escapeHtml(title || "")}</strong>
      ${message ? `<span>${escapeHtml(message)}</span>` : ""}
    `;
    toast.classList.remove("fp-hidden");
    state.toastTimer = window.setTimeout(() => {
      toast.classList.add("fp-hidden");
    }, durationMs);
  }

  async function toggleChatMode(button) {
    const mode = button?.dataset?.mode === "advanced" ? "advanced" : "f0";
    if (mode === state.chatMode) {
      return;
    }
    const previousMode = state.chatMode;
    state.chatMode = mode;
    if (mode === "f0" && Array.isArray(state.chatMessages)) {
      state.chatMessages.forEach((message) => {
        message.showEvidence = false;
      });
    }
    applyExperienceMode();
    renderChatPanel();
    try {
      await chrome.storage.local.set({ [EXPERIENCE_MODE_STORAGE_KEY]: mode });
    } catch (error) {
      state.chatMode = previousMode;
      applyExperienceMode();
      renderChatPanel();
      showToast("Không lưu được chế độ", "FinPilot đã quay lại chế độ trước đó.");
    }
  }

  async function loadExperienceMode() {
    try {
      const stored = await chrome.storage.local.get([EXPERIENCE_MODE_STORAGE_KEY]);
      state.chatMode = normalizeExperienceMode(stored?.[EXPERIENCE_MODE_STORAGE_KEY]);
    } catch (error) {
      state.chatMode = "f0";
      console.warn("[FinPilot] Could not load experience mode", error);
    }
    applyExperienceMode();
  }

  async function loadF0Onboarding() {
    try {
      const stored = await chrome.storage.local.get([F0_ONBOARDING_STORAGE_KEY]);
      const value = stored?.[F0_ONBOARDING_STORAGE_KEY];
      state.onboarding.completed = Boolean(
        value
        && Number(value.version) === F0_ONBOARDING_VERSION
        && value.completed === true
      );
    } catch (error) {
      state.onboarding.completed = false;
      console.warn("[FinPilot] Could not load F0 onboarding state", error);
    }
    state.onboarding.loaded = true;
    state.onboarding.open = state.chatMode === "f0" && !state.onboarding.completed;
    state.onboarding.step = 0;
    renderF0Onboarding();
  }

  function openF0Onboarding() {
    state.onboarding.loaded = true;
    state.onboarding.open = true;
    state.onboarding.step = 0;
    renderF0Onboarding();
  }

  async function advanceF0Onboarding(direction) {
    const nextStep = Math.max(0, Math.min(2, state.onboarding.step + Number(direction || 0)));
    if (direction > 0 && state.onboarding.step >= 2) {
      await completeF0Onboarding("completed");
      return;
    }
    state.onboarding.step = nextStep;
    renderF0Onboarding();
  }

  async function completeF0Onboarding(reason = "completed") {
    state.onboarding.open = false;
    state.onboarding.completed = true;
    renderF0Onboarding();
    try {
      await chrome.storage.local.set({
        [F0_ONBOARDING_STORAGE_KEY]: {
          version: F0_ONBOARDING_VERSION,
          completed: true,
          completion_reason: reason === "skipped" ? "skipped" : "completed",
          completed_at: new Date().toISOString()
        }
      });
    } catch (error) {
      console.warn("[FinPilot] Could not persist F0 onboarding state", error);
      showToast("Không lưu được hướng dẫn", "FinPilot có thể hiện lại hướng dẫn ở lần mở tiếp theo.");
    }
    window.setTimeout(() => getRoot()?.querySelector(".fp-launcher")?.focus(), 0);
  }

  function renderF0Onboarding() {
    const layer = getRoot()?.querySelector(".fp-onboarding-layer");
    if (!layer) {
      return;
    }
    const open = Boolean(state.onboarding.loaded && state.onboarding.open);
    layer.classList.toggle("fp-hidden", !open);
    if (!open) {
      layer.innerHTML = "";
      return;
    }
    const steps = [
      {
        eyebrow: "Bước 1 · Đọc nến",
        title: "Bắt đầu từ điều đang xảy ra",
        description: "Giữ Alt và bấm vào một cây nến. FinPilot F0 sẽ giải thích lực mua, lực bán và điều cần quan sát bằng câu ngắn.",
        action: "Tiếp: lưu kế hoạch"
      },
      {
        eyebrow: "Bước 2 · Theo dõi setup",
        title: "Biến nhận định thành kế hoạch",
        description: "Khi Candle Battle có điều kiện rõ, bấm Theo dõi setup. Kế hoạch sẽ giữ nguyên vùng xác nhận và bác bỏ để tránh đổi ý theo giá.",
        action: "Tiếp: nhận cảnh báo"
      },
      {
        eyebrow: "Bước 3 · Radar",
        title: "Chỉ nhận thay đổi đáng chú ý",
        description: "Bật Radar trong mục Cảnh báo. FinPilot theo dõi setup và biến động đủ ngưỡng; đây không phải lệnh mua bán tự động.",
        action: "Bắt đầu dùng F0"
      }
    ];
    const step = steps[state.onboarding.step] || steps[0];
    layer.innerHTML = `
      <section class="fp-onboarding-dialog" role="dialog" aria-modal="true" aria-labelledby="fp-onboarding-title" aria-describedby="fp-onboarding-description" tabindex="-1">
        <button class="fp-onboarding-close" type="button" aria-label="Đóng hướng dẫn" title="Đóng hướng dẫn">&times;</button>
        <div class="fp-onboarding-progress" aria-label="Bước ${state.onboarding.step + 1} trên 3">
          ${steps.map((_, index) => `<span class="${index <= state.onboarding.step ? "fp-active" : ""}" aria-hidden="true"></span>`).join("")}
        </div>
        <span class="fp-onboarding-eyebrow">${escapeHtml(step.eyebrow)}</span>
        <h2 id="fp-onboarding-title">${escapeHtml(step.title)}</h2>
        <p id="fp-onboarding-description">${escapeHtml(step.description)}</p>
        <div class="fp-onboarding-actions">
          <button class="fp-onboarding-skip" type="button">Bỏ qua</button>
          <span></span>
          ${state.onboarding.step > 0 ? `<button class="fp-onboarding-back" type="button">Quay lại</button>` : ""}
          <button class="fp-onboarding-next" type="button">${escapeHtml(step.action)}</button>
        </div>
      </section>
    `;
    window.setTimeout(() => layer.querySelector(".fp-onboarding-dialog")?.focus(), 0);
  }

  function normalizeExperienceMode(value) {
    return value === "advanced" ? "advanced" : "f0";
  }

  function getExperienceModeCapabilities(mode = state.chatMode) {
    return EXPERIENCE_MODE_CAPABILITIES[normalizeExperienceMode(mode)];
  }

  function hasExperienceCapability(capability, mode = state.chatMode) {
    return Boolean(getExperienceModeCapabilities(mode)?.[capability]);
  }

  function buildModeRestrictionAnswer(feature) {
    const restrictions = {
      predictionScenarios: {
        text: "Dựng ba kịch bản có điều kiện là công cụ Pro. Ở F0, bạn vẫn có thể hỏi mã đang mạnh hay yếu, vùng nào cần quan sát hoặc một cây nến đang nói gì.",
        meta: "F0 · Chuyển sang Pro để dựng kịch bản"
      },
      clusterAnalysis: {
        text: "Phân tích cả cụm hoặc một khoảng nhiều phiên là công cụ Pro. Ở F0, bạn có thể hỏi một phiên cụ thể hoặc Alt + click vào một cây nến để được giải thích ngắn gọn.",
        meta: "F0 · Chuyển sang Pro để phân tích nhiều nến"
      }
    };
    return restrictions[feature] || {
      text: "Công cụ này chỉ hiển thị trong chế độ Pro.",
      meta: "F0 · Tính năng Pro"
    };
  }

  function applyExperienceMode() {
    const root = getRoot();
    if (!root) {
      return;
    }
    const mode = normalizeExperienceMode(state.chatMode);
    root.dataset.experienceMode = mode;
    root.classList.toggle("fp-mode-advanced", mode === "advanced");
    root.classList.toggle("fp-mode-f0", mode === "f0");
    if (state.onboarding?.loaded) {
      if (mode === "advanced") {
        state.onboarding.open = false;
      } else if (!state.onboarding.completed && !state.onboarding.open) {
        state.onboarding.open = true;
      }
      renderF0Onboarding();
    }
  }

  async function handleWatchlistScan() {
    state.chatOpen = true;
    state.chatView = "scan";
    state.historyOpen = false;
    state.scanPending = true;
    state.scanError = "";
    state.scanExpanded = false;
    renderChatPanel();

    try {
      const scan = await scanVisibleWatchlistV2();
      state.lastWatchlistScan = scan;
      console.info("[FinPilot] Watchlist scan quality", {
        source: scan.source,
        quality: scan.quality,
        item_count: scan.item_count,
        diagnostics: scan.diagnostics
      });
      const text = buildWatchlistScanAnswerV2(scan);
      const evidence = buildChatEvidence({
        type: "watchlist_dom_scan",
        source: "SSI visible board DOM",
        question: "Quét nhanh các mã đang hiển thị trên bảng điện.",
        payload: {
          schema_version: "finpilot-watchlist-scan-v1",
          symbol: "WATCHLIST",
          scan_context: scan
        }
      });
      addAnalysisHistory({
        title: "Quét bảng điện",
        subtitle: `${scan.items.length} mã · ${formatTimeOnly(new Date().toISOString())}`,
        text,
        evidence,
        source: "watchlist"
      });
    } catch (error) {
      state.scanError = error?.message || "SSI đang cập nhật bảng điện. Bạn thử quét lại sau vài giây.";
    } finally {
      state.scanPending = false;
      renderChatPanel();
    }
  }

  function formatChatMemoryLabel() {
    const memory = state.chatMemory || {};
    const parts = [
      memory.lastSymbol,
      memory.lastDateKey ? formatDateKeyVi(memory.lastDateKey) : null,
      memory.lastTimeframe
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(" · ") : "";
  }

  function panelFieldKey(field) {
    const card = field.closest(".fp-setup-plan-card");
    const planId = card?.querySelector("[data-plan-id]")?.dataset?.planId || "";
    return `${planId}|${field.className}|${field.getAttribute("name") || ""}`;
  }

  function capturePanelUi(panel) {
    const view = panel.dataset.view;
    if (!view) return;
    const previous = panelUiByView.get(view);
    const fields = new Map(previous?.fields || []);
    for (const field of panel.querySelectorAll("input, textarea, select")) {
      if (field.dataset.fpDirty === "true") fields.set(panelFieldKey(field), { value: field.value, checked: field.checked, start: field.selectionStart, end: field.selectionEnd });
    }
    const messages = panel.querySelector(".fp-chat-messages");
    panelUiByView.set(view, {
      fields,
      focus: panel.contains(document.activeElement) && document.activeElement.matches("input, textarea, select") ? panelFieldKey(document.activeElement) : null,
      scroll: panel.querySelector(".fp-subview-content")?.scrollTop || 0,
      chatScroll: messages?.scrollTop || 0,
      followChat: !messages || messages.scrollHeight - messages.scrollTop - messages.clientHeight < 40,
      details: Array.from(panel.querySelectorAll("details")).map((element) => ({ key: panelFieldKey(element), open: element.open }))
    });
  }

  function restorePanelUi(panel, view) {
    const saved = panelUiByView.get(view);
    for (const field of panel.querySelectorAll("input, textarea, select")) {
      const value = saved?.fields.get(panelFieldKey(field));
      if (value) {
        field.value = value.value; field.checked = value.checked; field.dataset.fpDirty = "true";
        if (saved.focus === panelFieldKey(field)) {
          field.focus({ preventScroll: true });
          if (typeof value.start === "number" && field.setSelectionRange) {
            try { field.setSelectionRange(value.start, value.end); } catch { /* Numeric inputs do not expose a caret range. */ }
          }
        }
      }
      field.addEventListener("input", () => { field.dataset.fpDirty = "true"; });
      field.addEventListener("change", () => { field.dataset.fpDirty = "true"; });
    }
    for (const detail of panel.querySelectorAll("details")) {
      const entry = saved?.details.find((item) => item.key === panelFieldKey(detail));
      if (entry) detail.open = entry.open;
    }
    const content = panel.querySelector(".fp-subview-content");
    if (content && saved) content.scrollTop = saved.scroll;
    const messages = panel.querySelector(".fp-chat-messages");
    if (messages) messages.scrollTop = !saved || saved.followChat ? messages.scrollHeight : saved.chatScroll;
  }

  function renderChatPanel() {
    const root = getRoot();
    const panel = root?.querySelector(".fp-chat-panel");
    if (!panel) {
      return;
    }

    capturePanelUi(panel);
    panel.classList.toggle("fp-hidden", !state.chatOpen);
    panel.inert = !state.chatOpen;
    panel.setAttribute("aria-hidden", String(!state.chatOpen));
    panel.dataset.view = state.chatView;
    const activeView = ["chat", "scan", "alerts", "plans", "history", "arena", "settings"].includes(state.chatView)
      ? state.chatView
      : "chat";
    const bodyHtml = activeView === "scan"
      ? renderWatchlistViewHtml()
      : activeView === "alerts"
        ? renderRadarViewHtml()
        : activeView === "plans"
          ? renderSetupPlansViewHtml()
          : activeView === "history"
            ? renderAnalysisHistoryViewHtml()
            : activeView === "arena"
              ? renderReplayArenaViewHtml()
              : activeView === "settings"
                ? renderSettingsViewHtml()
                : renderChatViewHtml();
    const viewTitles = {
      scan: "Quét bảng",
      alerts: "Cảnh báo",
      plans: "Kế hoạch đang theo dõi",
      history: "Lịch sử",
      arena: "Đấu trường nến",
      settings: "Cài đặt"
    };
    const panelBody = activeView === "chat"
      ? bodyHtml
      : `
        <div class="fp-subview-header">
          <button class="fp-chat-back" type="button" aria-label="Quay lại chat" title="Quay lại">←</button>
          <strong>${escapeHtml(viewTitles[activeView] || "FinPilot")}</strong>
        </div>
        <div class="fp-subview-content">${bodyHtml}</div>
      `;
    const headerSymbol = normalizeTicker(
      state.chatMemory?.lastSymbol
      || state.lastTvPayload?.symbol
      || state.lastIboardContext?.symbol
    );
    const advancedMode = state.chatMode === "advanced";
    panel.innerHTML = `
      <div class="fp-chat-header">
        <div class="fp-chat-brand">
          <span class="fp-chat-brand-mark" aria-hidden="true">✦</span>
          <div>
            <div class="fp-chat-title-row">
              <div class="fp-chat-title" id="fp-chat-dialog-title">${advancedMode ? "FinPilot Pro" : "FinPilot F0"}</div>
              ${headerSymbol ? `<span class="fp-chat-symbol">${escapeHtml(headerSymbol)}</span>` : ""}
            </div>
            <div class="fp-chat-subtitle">${advancedMode ? "Dữ liệu rõ, điều kiện đầy đủ" : "Hỏi nhanh, giải thích gọn"}</div>
          </div>
        </div>
        <div class="fp-chat-header-actions">
          <button class="fp-panel-expand" type="button" aria-label="Đổi kích thước trợ lý" aria-pressed="${String(root.classList.contains("fp-panel-expanded"))}" title="Đổi kích thước">↔</button>
          <button class="fp-chat-menu-toggle${state.panelMenuOpen ? " fp-active" : ""}" type="button" title="Mở menu" aria-label="Mở menu" aria-haspopup="menu" aria-expanded="${String(state.panelMenuOpen)}" aria-controls="fp-chat-panel-menu">•••</button>
          <button class="fp-chat-close" type="button" aria-label="Đóng trợ lý">×</button>
        </div>
        ${renderPanelMenuHtml(activeView)}
      </div>
      <nav class="fp-main-nav" aria-label="Tác vụ chính">
        ${[["chat", "Hỏi"], ["scan", "Quét bảng"], ["alerts", "Cảnh báo"], ["plans", "Kế hoạch"]].map(([view, label]) => `<button class="fp-main-nav-button${activeView === view ? " fp-active" : ""}" data-view="${view}" type="button" ${activeView === view ? 'aria-current="page"' : ""}>${label}</button>`).join("")}
        <button class="fp-open-workspace" type="button">Bàn phân tích ↗</button>
      </nav>
      <div class="fp-panel-view fp-panel-view-${activeView}">${panelBody}</div>
    `;

    const form = panel.querySelector(".fp-chat-form");
    const input = panel.querySelector(".fp-chat-input");
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!event.isTrusted) {
        return;
      }
      void handleChatSubmit();
    });
    input?.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        if (!event.isTrusted) {
          return;
        }
        void handleChatSubmit();
      }
    });

    const arenaInput = panel.querySelector(".fp-arena-symbol");
    arenaInput?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (!event.isTrusted) {
          return;
        }
        void startReplayArena();
      }
    });
    arenaInput?.addEventListener("input", (event) => {
      state.arena.symbolInput = String(event.target.value || "");
    });
    const arenaFieldBindings = [
      [".fp-arena-entry-mode", "entryMode"],
      [".fp-arena-both-hit-policy", "bothHitPolicy"],
      [".fp-arena-stop-price", "invalidationPrice"],
      [".fp-arena-target-price", "targetPrice"],
      [".fp-arena-fee-bps", "feeBpsPerSide"],
      [".fp-arena-slippage-bps", "slippageBpsPerSide"]
    ];
    for (const [selector, key] of arenaFieldBindings) {
      const field = panel.querySelector(selector);
      const update = () => {
        state.arena[key] = String(field?.value || "");
      };
      field?.addEventListener("input", update);
      field?.addEventListener("change", update);
    }

    const closeButton = panel.querySelector(".fp-chat-close");
    const closeImmediately = (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeChatPanel();
    };
    closeButton?.addEventListener("pointerdown", closeImmediately, { once: true });
    closeButton?.addEventListener("click", closeImmediately, { once: true });

    restorePanelUi(panel, activeView);

    const launcher = root.querySelector(".fp-launcher");
    launcher?.classList.toggle("fp-active", state.chatOpen);
    launcher?.setAttribute("aria-expanded", String(state.chatOpen));
    syncLauncherAlertState();
  }

  function renderPanelMenuHtml(activeView) {
    if (!state.panelMenuOpen) {
      return "";
    }
    const items = [
      ["scan", "Quét bảng", "Đọc nhanh các mã đang hiển thị"],
      ["alerts", "Cảnh báo", state.radarSettings?.enabled ? "Radar đang bật" : "Radar đang tắt"],
      ["plans", "Kế hoạch", `${countWatchingSetupPlans()} setup đang theo dõi`],
      ["arena", "Đấu trường nến", "Luyện quyết định trên nến lịch sử"],
      ["history", "Lịch sử", `${state.analysisHistory.length} phân tích đã lưu`],
      ["settings", "Cài đặt", "AI và chế độ trả lời"]
    ];
    return `
      <div class="fp-panel-menu" id="fp-chat-panel-menu" role="menu" aria-label="Tác vụ FinPilot">
        ${items.map(([view, label, detail], index) => `
          <button class="fp-chat-menu-item${activeView === view ? " fp-active" : ""}" type="button" data-view="${view}" role="menuitem" tabindex="${activeView === view || (activeView === "chat" && index === 0) ? "0" : "-1"}">
            <strong>${escapeHtml(label)}</strong>
            <span>${escapeHtml(detail)}</span>
          </button>
        `).join("")}
      </div>
    `;
  }

  function syncLauncherAlertState() {
    const launcher = getRoot()?.querySelector(".fp-launcher");
    const count = launcher?.querySelector(".fp-launcher-alert-count");
    const label = launcher?.querySelector(".fp-launcher-label");
    if (!launcher || !count) {
      return;
    }
    const unread = Math.max(0, Number(state.radarUnread) || 0);
    launcher.classList.toggle("fp-radar-running", Boolean(state.radarSettings?.enabled));
    launcher.classList.toggle("fp-has-alert", unread > 0);
    if (label) {
      label.textContent = unread > 0 ? `${unread} cảnh báo mới` : "Hỏi FinPilot";
    }
    launcher.setAttribute("aria-label", unread > 0 ? `Mở FinPilot, có ${unread} cảnh báo mới` : "Mở FinPilot");
    count.textContent = String(Math.min(99, unread));
    count.classList.toggle("fp-hidden", unread === 0);
  }

  function renderPanelContextHtml(view) {
    if (view === "settings") {
      return `<div class="fp-panel-context"><span class="fp-context-dot"></span><span>API key chỉ được lưu trong trình duyệt này</span></div>`;
    }
    if (view === "scan") {
      const scan = state.lastWatchlistScan;
      const label = scan
        ? `${scan.item_count || scan.items?.length || 0} mã · ${formatTimeOnly(scan.captured_at)}`
        : "Ảnh chụp bảng điện hiện tại";
      return `<div class="fp-panel-context"><span class="fp-context-dot"></span><span>${escapeHtml(label)}</span></div>`;
    }
    if (view === "history") {
      return `<div class="fp-panel-context"><span class="fp-context-dot"></span><span>${state.analysisHistory.length} phân tích đã lưu</span></div>`;
    }
    if (view === "plans") {
      return `<div class="fp-panel-context"><span class="fp-context-dot"></span><span>${countWatchingSetupPlans()} kế hoạch đang theo dõi</span></div>`;
    }

    const memory = state.chatMemory || {};
    const symbol = memory.lastSymbol || state.activeSymbol || "Chưa chọn mã";
    const timeframe = memory.lastTimeframe || inferCurrentTimeframe() || DEFAULT_TIMEFRAME;
    const source = state.lastTvPayload ? "Chart OHLCV" : state.lastIboardContext ? "SSI hiện tại" : "Sẵn sàng";
    return `
      <div class="fp-panel-context">
        <span class="fp-context-dot"></span>
        <span>${escapeHtml(symbol)} · ${escapeHtml(timeframe)} · ${escapeHtml(source)}</span>
      </div>
    `;
  }

  function renderChatViewHtml() {
    const advancedMode = state.chatMode === "advanced";
    const messageHtml = state.chatMessages.length > 0
      ? state.chatMessages.map(renderChatMessage).join("")
      : `
        <div class="fp-chat-empty">
          <div class="fp-chat-empty-title">${advancedMode ? "Bàn phân tích Pro" : "Trợ lý F0"}</div>
          <p>${advancedMode
            ? "Phân tích mã đang mở với vùng giá, OHLCV, điều kiện xác nhận và bằng chứng nguồn."
            : "Hỏi thuật ngữ, phân tích mã đang mở hoặc quét nhanh dòng tiền trên bảng điện."}</p>
        </div>
      `;
    const memoryLabel = formatChatMemoryLabel();
    const memoryHtml = memoryLabel
      ? `
        <div class="fp-chat-memory">
          <span>Đang nhớ: ${escapeHtml(memoryLabel)}</span>
          <button class="fp-chat-memory-clear" type="button" title="Xóa ngữ cảnh">Xóa</button>
        </div>
      `
      : "";
    return `
      ${memoryHtml}
      <div class="fp-chat-messages">${messageHtml}</div>
      <form class="fp-chat-form">
        <textarea class="fp-chat-input" rows="2" placeholder="${advancedMode ? "Nhập mã, timeframe hoặc điều kiện cần kiểm tra..." : "Hỏi FinPilot về mã, nến hoặc thuật ngữ..."}"></textarea>
        <button class="fp-chat-send" type="submit" title="Gửi câu hỏi" aria-label="Gửi câu hỏi" ${state.chatPending ? "disabled" : ""}>Gửi</button>
      </form>
    `;
  }

  function renderWatchlistViewHtml() {
    if (state.scanPending) {
      return `
        <div class="fp-view-loading">
          <span class="fp-spinner" aria-hidden="true"></span>
          <strong>Đang đọc bảng điện</strong>
          <p>FinPilot đang chụp dữ liệu các mã và xếp hạng lực mua bán.</p>
        </div>
      `;
    }
    if (state.scanError) {
      return `
        <div class="fp-view-empty fp-view-error">
          <strong>Chưa quét được bảng</strong>
          <p>${escapeHtml(state.scanError)}</p>
          <button class="fp-watchlist-scan" type="button">${refreshIconHtml()}<span>Thử lại</span></button>
        </div>
      `;
    }

    const scan = state.lastWatchlistScan;
    const items = scan?.items || [];
    if (!items.length) {
      return `
        <div class="fp-view-empty">
          <strong>Tìm mã đáng chú ý trên bảng điện</strong>
          <p>Quét nhanh biến động giá và ba bước dư mua, dư bán của các mã đang hiển thị.</p>
          <button class="fp-watchlist-scan" type="button">${scanIconHtml()}<span>Quét bảng ngay</span></button>
        </div>
      `;
    }

    const quality = scan.quality === "good" ? "Dữ liệu khá đầy đủ" : scan.quality === "partial" ? "Dữ liệu một phần" : "Dữ liệu còn mỏng";
    const signalGroups = [
      {
        key: "pressure",
        title: "Bị ép giá cần chú ý",
        items: items.filter((item) => item.label === "ep_gia").slice(0, 3)
      },
      {
        key: "support",
        title: "Được đỡ hoặc kéo",
        items: items.filter((item) => item.label === "do_gia").slice(0, 3)
      },
      {
        key: "neutral",
        title: "Giằng co đáng theo dõi",
        items: items.filter((item) => item.label === "giang_co").slice(0, 2)
      }
    ].filter((group) => group.items.length > 0);
    const groups = signalGroups.length > 0
      ? signalGroups
      : [{
          key: "watch",
          title: "Đáng theo dõi trên bảng",
          items: items.slice(0, Math.min(6, items.length))
        }];
    const featuredCount = groups.reduce((sum, group) => sum + group.items.length, 0);
    const listHtml = state.scanExpanded
      ? `
        <div class="fp-scan-section-head">
          <strong>Toàn bộ ${items.length} mã</strong>
          <span>Sắp xếp theo áp lực giá và độ lệch mua bán</span>
        </div>
        <div class="fp-scan-list">${items.map(renderWatchlistRowHtml).join("")}</div>
      `
      : groups.map((group) => `
        <section class="fp-scan-group fp-scan-group-${group.key}">
          <div class="fp-scan-group-title">
            <strong>${escapeHtml(group.title)}</strong>
            <span>${group.items.length} mã</span>
          </div>
          <div class="fp-scan-list">${group.items.map(renderWatchlistRowHtml).join("")}</div>
        </section>
      `).join("");
    return `
      <div class="fp-scan-summary">
        <div>
          <strong>${state.scanExpanded ? `${items.length} mã trên bảng` : `${featuredCount} mã nổi bật từ ${items.length} mã`}</strong>
          <span>${escapeHtml(quality)} · ảnh chụp lúc ${escapeHtml(formatTimeOnly(scan.captured_at))}</span>
        </div>
        <button class="fp-watchlist-scan fp-icon-button" type="button" title="Quét lại" aria-label="Quét lại">${refreshIconHtml()}</button>
      </div>
      <div class="fp-scan-results">${listHtml}</div>
      <button class="fp-scan-expand" type="button">
        ${state.scanExpanded ? "Thu gọn danh sách" : `Xem tất cả ${items.length} mã`}
      </button>
      <p class="fp-scan-footnote">Bấm vào một mã để xem lý do. Kết quả là ảnh chụp hiện tại, không phải tín hiệu mua bán.</p>
    `;
  }

  function renderWatchlistRowHtml(item) {
    const labels = {
      ep_gia: ["Bị ép", "pressure"],
      do_gia: ["Được đỡ", "support"],
      giang_co: ["Giằng co", "neutral"],
      theo_doi: ["Theo dõi", "watch"]
    };
    const [label, tone] = labels[item.label] || labels.theo_doi;
    const change = isFiniteNumber(item.change_percent)
      ? `${item.change_percent > 0 ? "+" : ""}${roundMarketValue(item.change_percent)}%`
      : "--";
    const price = isFiniteNumber(item.matched_price) ? formatPrice(item.matched_price) : "--";
    const volumeFact = isFiniteNumber(item.volume) ? `KL ${formatCompactNumber(item.volume)}` : "KL --";
    const signalReason = buildWatchlistSignalReason(item);
    const changeTone = isFiniteNumber(item.change_percent)
      ? item.change_percent > 0 ? "up" : item.change_percent < 0 ? "down" : "flat"
      : "flat";
    return `
      <button class="fp-scan-row fp-scan-${tone}" type="button" data-symbol="${escapeHtml(item.symbol || "")}" title="Xem lý do cho ${escapeHtml(item.symbol || "mã này")}">
        <span class="fp-scan-rank">${escapeHtml(item.rank || "")}</span>
        <div class="fp-scan-symbol">
          <strong>${escapeHtml(item.symbol || "--")}</strong>
          <span>${escapeHtml(price)} <em class="fp-scan-change fp-${changeTone}">${escapeHtml(change)}</em></span>
        </div>
        <div class="fp-scan-reading">
          <span class="fp-scan-label">${escapeHtml(label)}</span>
          <small><span>${escapeHtml(signalReason)}</span><span>${escapeHtml(volumeFact)}</span></small>
        </div>
      </button>
    `;
  }

  function buildWatchlistSignalReason(item) {
    const change = isFiniteNumber(item?.change_percent)
      ? `${item.change_percent > 0 ? "+" : ""}${roundMarketValue(item.change_percent)}%`
      : "chưa rõ %";
    const bid = Number(item?.bid_volume);
    const ask = Number(item?.ask_volume);
    if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0) {
      const ratio = Math.max(bid, ask) / Math.min(bid, ask);
      const side = bid >= ask ? "Dư mua" : "Dư bán";
      return `${side} gấp ${ratio.toFixed(1)} lần · giá ${change}`;
    }
    return `Giá ${change} · chưa đủ độ sâu`;
  }

  async function investigateWatchlistRow(button) {
    const symbol = normalizeTicker(button?.dataset?.symbol);
    if (!symbol) {
      return;
    }
    state.chatView = "chat";
    state.panelMenuOpen = false;
    renderChatPanel();
    const input = getRoot()?.querySelector(".fp-chat-input");
    if (!input) {
      return;
    }
    input.value = `Điều tra mã ${symbol} ngày hôm nay`;
    await handleChatSubmit();
  }

  function renderAnalysisHistoryViewHtml() {
    const items = state.analysisHistory || [];
    if (!items.length) {
      return `
        <div class="fp-view-empty">
          <strong>Chưa có lịch sử</strong>
          <p>Các lần phân tích nến, cụm nến và dự đoán sẽ xuất hiện tại đây.</p>
        </div>
      `;
    }
    return `
      <div class="fp-history-view-list">
        ${items.map((item) => `
          <button class="fp-chat-history-item" type="button" data-history-id="${escapeHtml(item.id)}">
            <span class="fp-history-dot" aria-hidden="true"></span>
            <span class="fp-history-body">
              <strong>${escapeHtml(item.title || "Phân tích")}</strong>
              <span>${escapeHtml(item.subtitle || formatTimeOnly(item.createdAt))}</span>
              <em>${escapeHtml(buildHistoryPreview(item))}</em>
            </span>
          </button>
        `).join("")}
      </div>
    `;
  }

  function renderSettingsViewHtml() {
    return `
      <div class="fp-settings-view">
        <div class="fp-settings-section">
          <span class="fp-settings-section-label">Chế độ sản phẩm</span>
          ${renderChatToolsHtml()}
          <p class="fp-settings-mode-note">F0: giải thích ngắn, dễ hiểu. Pro: phân tích chi tiết và nhiều nến. Hai chế độ dùng chung kế hoạch đã lưu.</p>
          <details><summary>So sánh hai chế độ</summary>${renderExperienceModeMatrixHtml()}</details>
          <button class="fp-onboarding-restart" type="button">Xem lại hướng dẫn F0 ba bước</button>
        </div>
        <div class="fp-view-heading">
          <span class="fp-view-icon">${settingsIconHtml()}</span>
          <div>
            <strong>Kết nối AI và email</strong>
            <p>Quản lý kết nối và sao lưu ở trang cài đặt FinPilot.</p>
          </div>
        </div>
        <div class="fp-settings-status" data-state="idle">Đang đọc cấu hình</div>
        <div class="fp-settings-actions">
          <button class="fp-open-options" type="button">Mở cài đặt</button>
          <button class="fp-open-workspace" type="button">Mở Bàn phân tích ↗</button>
        </div>
      </div>
    `;
  }

  function countWatchingSetupPlans() {
    return (state.setupPlans || []).filter((plan) => plan?.status === "watching").length;
  }

  function formatSetupPlanTimeframe(timeframe) {
    const raw = String(timeframe || DEFAULT_TIMEFRAME).trim();
    return /^\d+$/.test(raw) ? `${raw}m` : formatDisplayTimeframe(raw);
  }

  function renderSetupPlansViewHtml() {
    const plans = Array.isArray(state.setupPlans) ? state.setupPlans : [];
    const reviews = Array.isArray(state.setupReviews) ? state.setupReviews : [];
    const qualityRecords = Array.isArray(state.setupQualityRecords) ? state.setupQualityRecords : [];
    const archivedPlans = plans.filter((plan) => Boolean(plan.archived_at));
    const visiblePlans = plans.filter((plan) => !plan.archived_at);
    const watching = visiblePlans.filter((plan) => plan.status === "watching");
    const resolved = visiblePlans.filter((plan) => plan.status !== "watching");
    const setupAnalyticsEnabled = hasExperienceCapability("setupAnalytics");
    const scorecard = setupAnalyticsEnabled
      ? globalThis.FinPilotSetupReviewEngine?.buildSetupScorecard?.(plans, reviews) || null
      : null;
    const qualityEngine = globalThis.FinPilotSetupQualityEngine;
    const qualitySummary = setupAnalyticsEnabled
      ? qualityEngine?.buildSetupQualitySummary?.(plans, reviews, qualityRecords) || null
      : null;
    const qualityExport = setupAnalyticsEnabled
      ? qualityEngine?.buildSetupQualityExport?.(plans, reviews, qualityRecords, Date.now()) || null
      : null;
    const qualityAssessment = qualityExport && qualityEngine?.assessSetupQualityDataset
      ? qualityEngine.assessSetupQualityDataset(qualityExport)
      : null;
    const followThroughRate = Number.isFinite(Number(scorecard?.follow_through_rate))
      ? Math.round(Number(scorecard.follow_through_rate) * 100)
      : null;
    const lifecycleHealth = state.setupLifecycleHealth;
    const lifecycleHealthHtml = lifecycleHealth?.status === "degraded"
      ? `
        <section class="fp-setup-health-warning" role="status">
          <strong>Dữ liệu SSI tạm thời chưa khả dụng</strong>
          <span>FinPilot đang giữ nguyên trạng thái của ${lifecycleHealth.deferred_plans} setup và ${lifecycleHealth.deferred_reviews} hậu kiểm, rồi tự thử lại mỗi phút.</span>
        </section>
      `
      : "";
    return `
      <div class="fp-setup-plans-view">
        <section class="fp-setup-plans-summary">
          <div>
            <strong>${watching.length} setup đang theo dõi</strong>
            <span>${state.radarSettings?.enabled ? "Radar đang đọc các mã hiện trên bảng điện" : "Radar bảng điện đang tắt; kế hoạch vẫn được đối chiếu theo lịch"}</span>
          </div>
          <span class="fp-setup-radar-state${state.radarSettings?.enabled ? " fp-active" : ""}">${state.radarSettings?.enabled ? "LIVE" : "PAUSED"}</span>
        </section>
        ${lifecycleHealthHtml}
        ${scorecard?.review_count ? `
          <section class="fp-setup-scorecard" aria-label="Tổng kết hậu kiểm setup">
            <div><strong>${scorecard.tracking_reviews}</strong><span>Đang hậu kiểm</span></div>
            <div><strong>${scorecard.follow_through}</strong><span>Có tiếp diễn</span></div>
            <div><strong>${scorecard.failed}</strong><span>Mất điều kiện</span></div>
            <div><strong>${followThroughRate === null ? "--" : `${followThroughRate}%`}</strong><span>Tỷ lệ tiếp diễn*</span></div>
          </section>
          <div class="fp-setup-scorecard-metrics">
            <span title="MFE: biên giá thuận lợi lớn nhất sau xác nhận">Biên thuận lợi TB (MFE) <strong>${formatSetupMetricPercent(scorecard.average_mfe)}</strong></span>
            <span title="MAE: biên giá bất lợi lớn nhất sau xác nhận">Biên bất lợi TB (MAE) <strong>${formatSetupMetricPercent(scorecard.average_mae)}</strong></span>
            <span>Hết thời gian <strong>${scorecard.timed_out}</strong></span>
          </div>
        ` : ""}
        <section class="fp-setup-plan-section">
          <span class="fp-settings-section-label">Đang theo dõi</span>
          ${watching.length
            ? watching.map(renderSetupPlanCardHtml).join("")
            : `<p class="fp-setup-empty">Mở một Candle Battle hoặc Battle Beacon rồi bấm “Theo dõi setup”.</p>`}
        </section>
        <section class="fp-setup-plan-section">
          <span class="fp-settings-section-label">Kết quả gần đây</span>
          ${resolved.length
            ? resolved.slice(0, 20).map(renderSetupPlanCardHtml).join("")
            : `<p class="fp-setup-empty">Chưa có setup nào được xác nhận, bác bỏ hoặc hết hạn.</p>`}
        </section>
        ${archivedPlans.length ? `
          <details class="fp-setup-archive">
            <summary>${archivedPlans.length} setup đã lưu trữ</summary>
            <div class="fp-setup-plan-section">${archivedPlans.slice(0, 30).map(renderSetupPlanCardHtml).join("")}</div>
          </details>
        ` : ""}
        ${setupAnalyticsEnabled
          ? renderSetupQualityLabHtml(qualitySummary, qualityAssessment)
          : renderProFeatureGateHtml("Thống kê chi tiết trong Pro", "Xem biên tăng/giảm sau kế hoạch, thống kê theo mã và xuất dữ liệu kiểm chứng.")}
        <p class="fp-setup-footnote">Khi iBoard còn mở, FinPilot ưu tiên nến đóng dựng từ feed realtime; background cũng thử đối chiếu lịch sử SSI cho setup đang theo dõi và luôn xử lý hết hạn.${setupAnalyticsEnabled ? " *Tỷ lệ tiếp diễn gồm cả ca hết thời gian, không phải tỷ lệ thắng hay cam kết lợi nhuận." : ""}</p>
      </div>
    `;
  }

  function renderSetupQualityLabHtml(summary, assessment = null) {
    if (!summary) {
      return "";
    }
    const formatRate = (value) => (
      value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))
        ? `${Math.round(Number(value) * 100)}%`
        : "--"
    );
    const hasData = Number(summary.total) > 0 || Number(summary.evidence_count) > 0;
    const feedbackCount = Math.max(0, Number(summary.feedback_count) || 0);
    const breakdowns = hasExperienceCapability("setupAnalytics")
      ? [
          renderSetupQualityBreakdownHtml("Theo mã", summary.by_symbol),
          renderSetupQualityBreakdownHtml("Theo khung", summary.by_timeframe),
          renderSetupQualityBreakdownHtml("Theo nguồn", summary.by_source),
          renderSetupQualityBreakdownHtml("Theo strategy", summary.by_strategy)
        ].filter(Boolean).join("")
      : "";
    return `
      <section class="fp-setup-quality-lab" aria-label="Setup Coach Quality Lab">
        <div class="fp-setup-quality-head">
          <div>
            <span class="fp-settings-section-label">Quality Lab</span>
            <strong>${Math.max(0, Number(summary.evidence_count) || 0)} evidence vòng đời</strong>
          </div>
          <button class="fp-setup-quality-export" type="button" ${hasData ? "" : "disabled"}>Xuất JSON</button>
        </div>
        ${renderSetupDatasetReadinessHtml(assessment)}
        <div class="fp-setup-quality-metrics">
          <div><strong>${Math.max(0, Number(summary.resolved) || 0)}</strong><span>Đã có kết quả</span></div>
          <div><strong>${formatRate(summary.confirmation_rate)}</strong><span>Tỷ lệ xác nhận</span></div>
          <div><strong>${formatRate(summary.follow_through_rate)}</strong><span>Tiếp diễn sau xác nhận</span></div>
          <div><strong>${formatRate(summary.useful_rate)}</strong><span>Người dùng thấy hữu ích</span></div>
        </div>
        <div class="fp-setup-quality-feedback-summary">
          <span>${feedbackCount} phản hồi</span>
          <span class="fp-quality-useful">${Math.max(0, Number(summary.useful) || 0)} hữu ích</span>
          <span class="fp-quality-noisy">${Math.max(0, Number(summary.noisy) || 0)} nhiễu</span>
          <span class="fp-quality-wrong">${Math.max(0, Number(summary.wrong_context) || 0)} sai bối cảnh</span>
        </div>
        ${breakdowns ? `<div class="fp-setup-quality-breakdowns">${breakdowns}</div>` : ""}
        ${hasExperienceCapability("setupAnalytics")
          ? `<p class="fp-setup-quality-scope">Replay kiểm chứng trạng thái và transition. MFE/MAE không được dựng lại nếu thiếu snapshot trung gian.</p>`
          : ""}
      </section>
    `;
  }

  function renderSetupDatasetReadinessHtml(assessment) {
    if (!assessment) {
      return "";
    }
    if (assessment.status === "integrity_failed") {
      return `
        <div class="fp-setup-readiness fp-integrity-failed">
          <strong>Dataset lỗi integrity</strong>
          <span>Export/replay không khớp. Không dùng dữ liệu này để đánh giá.</span>
        </div>
      `;
    }
    const total = Math.max(0, Number(assessment.counts?.total_records) || 0);
    const target = Math.max(0, Number(assessment.thresholds?.min_records) || 0);
    const ready = assessment.status === "data_quality_ready";
    const missing = (assessment.requirements || [])
      .filter((item) => !item.pass)
      .slice(0, 3)
      .map((item) => formatSetupDatasetRequirement(item))
      .filter(Boolean);
    const strategy = assessment.selected_strategy_version
      ? ` · ${assessment.selected_strategy_version}`
      : "";
    return `
      <div class="fp-setup-readiness${ready ? " fp-ready" : ""}">
        <strong>${ready ? "Dataset đủ sạch để audit" : `Đang thu dữ liệu ${total}/${target}`}${escapeHtml(strategy)}</strong>
        <span>${ready
          ? "Chỉ đủ phân tích vòng đời/outcome quan sát được; không chứng minh lợi nhuận."
          : escapeHtml(missing.length ? `Còn thiếu: ${missing.join(" · ")}` : "Cần thêm setup có vòng đời và provenance đầy đủ.")}</span>
      </div>
    `;
  }

  function formatSetupDatasetRequirement(requirement) {
    const labels = {
      records: "số setup",
      resolved_plans: "setup đã có kết quả",
      resolved_reviews: "hậu kiểm đã kết thúc",
      unique_input_rate: "input độc lập",
      lifecycle_evidence_rate: "evidence vòng đời",
      explicit_provenance_rate: "provenance mới",
      metric_replay_rate: "MFE/MAE có checkpoint",
      outcome_coverage_rate: "coverage hậu kiểm",
      unique_symbols: "độ đa dạng mã",
      unique_timeframes: "độ đa dạng khung",
      largest_bucket_share: "độ lệch mẫu"
    };
    return labels[requirement?.key] || requirement?.key || "";
  }

  function renderSetupQualityBreakdownHtml(label, groups) {
    const items = (Array.isArray(groups) ? groups : []).slice(0, 4);
    if (!items.length) {
      return "";
    }
    return `
      <div class="fp-setup-quality-breakdown">
        <span>${escapeHtml(label)}</span>
        <div>
          ${items.map((item) => `
            <span class="fp-setup-quality-chip">
              <strong>${escapeHtml(item.key || "--")}</strong>
              <small>${Math.max(0, Number(item.confirmed) || 0)}/${Math.max(0, Number(item.resolved) || 0)} xác nhận</small>
            </span>
          `).join("")}
        </div>
      </div>
    `;
  }

  function renderSetupPlanCardHtml(plan) {
    const statusLabels = {
      watching: "Đang theo dõi",
      confirmed: "Đã xác nhận",
      invalidated: "Đã bác bỏ",
      expired: "Hết hạn",
      cancelled: "Đã ngừng"
    };
    const confirmation = plan.conditions?.confirmation?.label || "Chưa xác định";
    const invalidation = plan.conditions?.invalidation?.label || "Không áp dụng";
    const transitionPrice = firstFinite(plan.transition?.price, plan.transition?.market_price);
    const transitionLine = plan.status === "watching"
      ? `Hết hạn ${formatDate(plan.expires_at)}`
      : `${statusLabels[plan.status] || plan.status} lúc ${formatTimeOnly(plan.transition?.occurred_at || plan.updated_at)}${transitionPrice !== null ? ` · giá ${formatPrice(transitionPrice)}` : ""}`;
    const evaluationLabel = plan.evaluation_mode === "bar_close" ? "Theo nến đóng" : "Theo giá tức thời";
    const review = (state.setupReviews || []).find((item) => item.plan_id === plan.id) || null;
    const qualityRecord = (state.setupQualityRecords || []).find((item) => item.plan_id === plan.id) || null;
    const reviewStatusLabels = {
      tracking: "Đang kiểm chứng tiếp diễn",
      follow_through: "Có diễn biến tiếp nối",
      failed: "Mất điều kiện sau xác nhận",
      timed_out: "Chưa có kết luận trong thời hạn"
    };
    const setupAnalyticsEnabled = hasExperienceCapability("setupAnalytics");
    const archived = Boolean(plan.archived_at);
    const journal = plan.journal || {};
    const reviewBlock = review ? `
      <div class="fp-setup-review fp-review-${escapeHtml(review.status)}">
        <div class="fp-setup-review-head">
          <span>Setup Coach</span>
          <strong>${escapeHtml(reviewStatusLabels[review.status] || review.status)}</strong>
        </div>
        ${setupAnalyticsEnabled ? `
          <div class="fp-setup-review-metrics">
            <span>MFE <strong>${formatSetupMetricPercent(review.mfe_percent)}</strong></span>
            <span>MAE <strong>${formatSetupMetricPercent(review.mae_percent)}</strong></span>
          </div>
          <div class="fp-setup-review-rules">
            <span>Mốc quan sát <strong>${escapeHtml(formatSetupReviewCondition(review.observation_target))}</strong></span>
            <span>Mất điều kiện <strong>${escapeHtml(formatSetupReviewCondition(review.failure_condition))}</strong></span>
          </div>
        ` : `<p>${review.status === "tracking" ? "Radar đang đo mức đi thuận và đi ngược sau điểm xác nhận." : "Kết quả được ghi từ giá quan sát sau điểm xác nhận."}</p>`}
      </div>
    ` : "";
    const feedbackLabels = {
      useful: "Hữu ích",
      noisy: "Nhiễu",
      wrong_context: "Sai bối cảnh"
    };
    const qualityBlock = ["confirmed", "invalidated", "expired"].includes(plan.status) && !archived ? `
      <div class="fp-setup-quality-feedback">
        <div>
          <span>Setup này có giúp bạn ra quyết định tốt hơn?</span>
          ${setupAnalyticsEnabled
            ? `<small>${Array.isArray(qualityRecord?.evidence) ? qualityRecord.evidence.length : 0} evidence vòng đời · replay transition</small>`
            : ""}
        </div>
        <div class="fp-setup-feedback-actions">
          ${Object.entries(feedbackLabels).map(([value, label]) => `
            <button
              class="fp-setup-feedback${qualityRecord?.feedback === value ? " fp-active" : ""}"
              type="button"
              data-plan-id="${escapeHtml(plan.id)}"
              data-feedback="${value}"
              aria-pressed="${qualityRecord?.feedback === value ? "true" : "false"}"
            >${escapeHtml(label)}</button>
          `).join("")}
        </div>
      </div>
    ` : "";
    const intendedActionLabels = {
      observe: "Chỉ quan sát",
      long: "Kịch bản mua / giá tăng",
      short: "Kịch bản bán / giá giảm",
      skip: "Bỏ qua"
    };
    const journalBlock = `
      <details class="fp-setup-journal" ${plan.status === "watching" && !archived ? "" : ""}>
        <summary>Nhật ký quyết định</summary>
        <div class="fp-setup-journal-grid">
          <label><span>Hành động dự kiến</span><select class="fp-setup-journal-action" ${archived ? "disabled" : ""}>
            ${Object.entries(intendedActionLabels).map(([value, label]) => `<option value="${value}" ${journal.intended_action === value ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
          </select></label>
          <label><span>Vùng vào từ</span><input class="fp-setup-entry-lower" type="number" min="0" step="any" value="${escapeHtml(journal.entry_zone?.lower ?? "")}" ${archived ? "disabled" : ""} /></label>
          <label><span>Vùng vào đến</span><input class="fp-setup-entry-upper" type="number" min="0" step="any" value="${escapeHtml(journal.entry_zone?.upper ?? "")}" ${archived ? "disabled" : ""} /></label>
          <label><span>Stop</span><input class="fp-setup-stop-price" type="number" min="0" step="any" value="${escapeHtml(journal.stop_price ?? "")}" ${archived ? "disabled" : ""} /></label>
          <label><span>Mục tiêu</span><input class="fp-setup-target-price" type="number" min="0" step="any" value="${escapeHtml(journal.target_price ?? "")}" ${archived ? "disabled" : ""} /></label>
          <label><span>Khối lượng dự kiến</span><input class="fp-setup-position-size" type="number" min="0" step="any" value="${escapeHtml(journal.position_size ?? "")}" ${archived ? "disabled" : ""} /></label>
          <label><span>Rủi ro tài khoản (%)</span><input class="fp-setup-risk-percent" type="number" min="0" max="100" step="0.1" value="${escapeHtml(journal.risk_percent ?? "")}" ${archived ? "disabled" : ""} /></label>
          <label class="fp-setup-journal-wide"><span>Tags, ngăn cách bằng dấu phẩy</span><input class="fp-setup-tags" type="text" maxlength="240" value="${escapeHtml((journal.tags || []).join(", "))}" ${archived ? "disabled" : ""} /></label>
          <label class="fp-setup-journal-wide"><span>Ghi chú</span><textarea class="fp-setup-note" maxlength="2000" ${archived ? "disabled" : ""}>${escapeHtml(journal.note || "")}</textarea></label>
          <label class="fp-setup-journal-wide"><span>Lý do bỏ qua (nếu có)</span><input class="fp-setup-skip-reason" type="text" maxlength="500" value="${escapeHtml(journal.skip_reason || "")}" ${archived ? "disabled" : ""} /></label>
        </div>
        ${archived ? `<small>Đã lưu trữ ${escapeHtml(formatDate(plan.archived_at))}</small>` : `<button class="fp-setup-plan-save" type="button" data-plan-id="${escapeHtml(plan.id)}">Lưu nhật ký</button>`}
      </details>
    `;
    return `
      <article class="fp-setup-plan-card fp-setup-status-${escapeHtml(plan.status || "watching")}">
        <div class="fp-setup-plan-head">
          <div>
            <strong>${escapeHtml(plan.symbol || "--")} · ${escapeHtml(formatSetupPlanTimeframe(plan.timeframe))}</strong>
            <span>${escapeHtml(formatCandleTimestamp(plan.anchor?.timestamp, plan.timeframe || DEFAULT_TIMEFRAME))} · ${evaluationLabel}</span>
          </div>
          <span class="fp-setup-status">${escapeHtml(statusLabels[plan.status] || "Không rõ")}</span>
        </div>
        <p class="fp-setup-thesis">${escapeHtml(plan.thesis?.label || "Setup Candle Battle")}</p>
        <div class="fp-setup-condition fp-confirm"><span>Xác nhận</span><strong>${escapeHtml(confirmation)}</strong></div>
        <div class="fp-setup-condition fp-invalidate"><span>Bác bỏ</span><strong>${escapeHtml(invalidation)}</strong></div>
        ${journalBlock}
        ${reviewBlock}
        ${qualityBlock}
        <div class="fp-setup-plan-foot">
          <small>${escapeHtml(transitionLine)}</small>
          ${archived ? "" : `<button class="fp-setup-plan-remove" type="button" data-plan-id="${escapeHtml(plan.id)}">${plan.status === "watching" ? "Ngừng" : "Lưu trữ"}</button>`}
        </div>
      </article>
    `;
  }

  function formatSetupReviewCondition(condition) {
    if (!condition || !Number.isFinite(Number(condition.price))) {
      return "--";
    }
    return `${condition.type === "price_above" ? "Trên" : "Dưới"} ${formatPrice(condition.price)}`;
  }

  function renderRadarViewHtml() {
    const settings = state.radarSettings || {};
    const alerts = state.radarAlerts || [];
    const visibleAlerts = filterRadarAlerts(alerts);
    const unreadCount = countUnreadRadarAlerts(alerts);
    const snoozedCount = alerts.filter((alert) => isRadarAlertSnoozed(alert)).length;
    const activeFilter = state.radarAlertUi.filter || "all";
    return `
      <div class="fp-radar-view">
        <section class="fp-radar-status-row">
          <div>
            <strong>Radar bảng điện</strong>
            <span>${settings.enabled ? "Đang đọc các mã hiện trên màn hình" : "Chỉ chạy khi bạn bật và tab iBoard đang mở"}</span>
          </div>
          <button class="fp-radar-toggle${settings.enabled ? " fp-active" : ""}" type="button" aria-pressed="${String(Boolean(settings.enabled))}">
            ${settings.enabled ? "Tắt" : "Bật"}
          </button>
        </section>

        <details class="fp-radar-config"><summary>Quy tắc và email cảnh báo</summary>
        <section class="fp-radar-rules">
          <span class="fp-settings-section-label">Tín hiệu chính</span>
          <p><strong>Khối lượng đã khớp</strong> trong 60 giây tăng từ ×${escapeHtml(settings.volumeSpikeRatio)} so với nhịp 5 phút gần nhất.</p>
          <small>Giá tăng/giảm xác định hướng dòng tiền. Lệnh chờ mua bán chỉ là dữ kiện phụ, không tự tạo cảnh báo.</small>
        </section>

        <section class="fp-alert-email-settings">
          <div class="fp-alert-email-head">
            <div>
              <span class="fp-settings-section-label">Email cảnh báo mạnh</span>
              <small>${settings.emailEnabled ? "Đã bật trong cài đặt bảo mật" : "Chưa bật"}</small>
            </div>
            <span class="fp-setup-radar-state${settings.emailEnabled ? " fp-active" : ""}">${settings.emailEnabled ? "ON" : "OFF"}</span>
          </div>
          <div class="fp-alert-policy-summary">
            <strong>Chỉ gửi khi KL ≥ ×${escapeHtml(settings.emailMinVolumeRatio)} và giá đổi ≥ ${escapeHtml(settings.emailMinPriceMovePct)}%</strong>
            <span>Gom ${escapeHtml(settings.emailGroupMinutes)} phút · nghỉ ${escapeHtml(settings.emailCooldownMinutes)} phút/mã · tối đa ${escapeHtml(settings.emailHourlyLimit)}/giờ và ${escapeHtml(settings.emailDailyLimit)}/ngày.</span>
          </div>
          <button class="fp-open-options" type="button">Cấu hình email an toàn</button>
          ${state.radarMailStatus ? `<div class="fp-alert-mail-status">${escapeHtml(state.radarMailStatus)}</div>` : ""}
        </section>

        </details>
        <section class="fp-alert-history">
          <div class="fp-alert-history-head">
            <span class="fp-settings-section-label">Cảnh báo gần đây</span>
            <button class="fp-alert-mark-all" type="button" ${unreadCount ? "" : "disabled"}>Đọc tất cả</button>
          </div>
          <div class="fp-alert-filters" role="group" aria-label="Lọc cảnh báo">
            ${[
              ["all", "Tất cả", alerts.length - snoozedCount],
              ["unread", "Chưa đọc", unreadCount],
              ["strong", "Mạnh", alerts.filter((alert) => alert.severity === "strong" && !isRadarAlertSnoozed(alert)).length],
              ["snoozed", "Tạm hoãn", snoozedCount]
            ].map(([filter, label, count]) => `
              <button class="fp-alert-filter${activeFilter === filter ? " fp-active" : ""}" type="button" data-filter="${filter}" aria-pressed="${String(activeFilter === filter)}">
                ${escapeHtml(label)} <span>${count}</span>
              </button>
            `).join("")}
          </div>
          ${visibleAlerts.length
            ? visibleAlerts.slice(0, 20).map(renderRadarAlertItemHtml).join("")
            : `<p class="fp-alert-empty">${alerts.length ? "Không có cảnh báo phù hợp bộ lọc." : "Chưa có biến động vượt ngưỡng."}</p>`}
        </section>
      </div>
    `;
  }

  function renderRadarAlertItemHtml(alert) {
    const strong = alert.severity === "strong";
    const eventId = String(alert.event_id || "");
    const read = isRadarAlertRead(alert);
    const snoozed = isRadarAlertSnoozed(alert);
    const snoozedUntil = Number(state.radarAlertUi.snoozedUntil?.[eventId]) || 0;
    const rules = (alert.triggered_rules || []).map((rule) => rule.label).filter(Boolean).join(" · ");
    const emailLabel = alert.email_status === "sent"
      ? "Đã gửi mail"
      : alert.email_status === "failed"
        ? "Gửi mail lỗi"
        : alert.email_status === "queued"
          ? "Đang gom để gửi mail"
          : alert.email_status === "skipped"
            ? "Không gửi mail để tránh làm phiền"
        : alert.email_status === "pending"
          ? "Đang gửi mail"
          : "Thông báo trong ứng dụng";
    return `
      <article class="fp-alert-item fp-alert-${strong ? "strong" : "attention"}${read ? " fp-alert-read-state" : " fp-alert-unread"}${snoozed ? " fp-alert-snoozed" : ""}">
        <div>
          <strong>${escapeHtml(alert.symbol || "--")} · ${escapeHtml(alert.signal_label || "Biến động")}</strong>
          <span>${strong ? "Mạnh" : "Chú ý"} · ${escapeHtml(formatTimeOnly(alert.detected_at))}</span>
        </div>
        <p>${escapeHtml(rules || "Biến động thị trường")}</p>
        <small>${escapeHtml(snoozed ? `Tạm hoãn đến ${formatTimeOnly(new Date(snoozedUntil).toISOString())}` : emailLabel)}</small>
        ${eventId ? `
          <div class="fp-alert-item-actions">
            <button class="fp-alert-read" type="button" data-event-id="${escapeHtml(eventId)}" data-read="${String(read)}">${read ? "Đánh dấu chưa đọc" : "Đánh dấu đã đọc"}</button>
            <button class="fp-alert-snooze" type="button" data-event-id="${escapeHtml(eventId)}" data-snoozed="${String(snoozed)}">${snoozed ? "Bỏ tạm hoãn" : "Tạm hoãn 1 giờ"}</button>
          </div>
        ` : ""}
      </article>
    `;
  }

  function normalizeRadarAlertUiState(value, now = Date.now()) {
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const readEventIds = Array.from(new Set(
      (Array.isArray(source.read_event_ids) ? source.read_event_ids : source.readEventIds || [])
        .map((eventId) => String(eventId || "").trim())
        .filter(Boolean)
    )).slice(0, 500);
    const snoozedSource = source.snoozed_until || source.snoozedUntil || {};
    const snoozedUntil = Object.fromEntries(Object.entries(
      snoozedSource && typeof snoozedSource === "object" && !Array.isArray(snoozedSource) ? snoozedSource : {}
    )
      .map(([eventId, timestamp]) => [String(eventId || "").trim(), Number(timestamp)])
      .filter(([eventId, timestamp]) => eventId && Number.isFinite(timestamp) && timestamp > now)
      .sort((left, right) => right[1] - left[1])
      .slice(0, 200));
    const filter = ["all", "unread", "strong", "snoozed"].includes(source.filter) ? source.filter : "all";
    return { readEventIds, snoozedUntil, filter };
  }

  function serializeRadarAlertUiState() {
    return {
      schema_version: "finpilot-alert-ui-v1",
      read_event_ids: [...state.radarAlertUi.readEventIds],
      snoozed_until: { ...state.radarAlertUi.snoozedUntil },
      filter: state.radarAlertUi.filter,
      updated_at: new Date().toISOString()
    };
  }

  function isRadarAlertRead(alert) {
    const eventId = String(alert?.event_id || "");
    return Boolean(eventId && state.radarAlertUi.readEventIds.includes(eventId));
  }

  function isRadarAlertSnoozed(alert, now = Date.now()) {
    const eventId = String(alert?.event_id || "");
    return Boolean(eventId && Number(state.radarAlertUi.snoozedUntil?.[eventId]) > now);
  }

  function countUnreadRadarAlerts(alerts = state.radarAlerts) {
    return (Array.isArray(alerts) ? alerts : []).filter((alert) => (
      !isRadarAlertRead(alert) && !isRadarAlertSnoozed(alert)
    )).length;
  }

  function filterRadarAlerts(alerts = state.radarAlerts) {
    const filter = state.radarAlertUi.filter || "all";
    return (Array.isArray(alerts) ? alerts : []).filter((alert) => {
      const snoozed = isRadarAlertSnoozed(alert);
      if (filter === "snoozed") return snoozed;
      if (snoozed) return false;
      if (filter === "unread") return !isRadarAlertRead(alert);
      if (filter === "strong") return alert?.severity === "strong";
      return true;
    });
  }

  function syncRadarUnreadCount() {
    state.radarUnread = countUnreadRadarAlerts();
    syncLauncherAlertState();
    scheduleRadarSnoozeRefresh();
    return state.radarUnread;
  }

  function scheduleRadarSnoozeRefresh() {
    window.clearTimeout(state.radarSnoozeTimer);
    state.radarSnoozeTimer = null;
    const now = Date.now();
    const nextExpiry = Object.values(state.radarAlertUi.snoozedUntil || {})
      .map(Number)
      .filter((timestamp) => Number.isFinite(timestamp) && timestamp > now)
      .sort((left, right) => left - right)[0];
    if (!nextExpiry) {
      return;
    }
    state.radarSnoozeTimer = window.setTimeout(() => {
      state.radarAlertUi = normalizeRadarAlertUiState(state.radarAlertUi);
      syncRadarUnreadCount();
      if (state.chatOpen && state.chatView === "alerts") {
        renderChatPanel();
      }
      void chrome.storage.local.set({ [RADAR_ALERT_UI_STORAGE_KEY]: serializeRadarAlertUiState() });
    }, Math.min(2147483647, Math.max(50, nextExpiry - now + 25)));
  }

  async function updateRadarAlertUi(mutator, failureMessage) {
    const previous = normalizeRadarAlertUiState(state.radarAlertUi, 0);
    mutator(state.radarAlertUi);
    state.radarAlertUi = normalizeRadarAlertUiState(state.radarAlertUi);
    syncRadarUnreadCount();
    if (state.chatOpen && state.chatView === "alerts") {
      renderChatPanel();
    }
    try {
      await chrome.storage.local.set({ [RADAR_ALERT_UI_STORAGE_KEY]: serializeRadarAlertUiState() });
      return true;
    } catch (error) {
      state.radarAlertUi = previous;
      syncRadarUnreadCount();
      if (state.chatOpen && state.chatView === "alerts") {
        renderChatPanel();
      }
      console.warn("[FinPilot] Could not persist alert UI state", error);
      showToast("Không lưu được cảnh báo", failureMessage || "Hãy thử lại sau.");
      return false;
    }
  }

  async function setRadarAlertFilter(filter) {
    const nextFilter = ["all", "unread", "strong", "snoozed"].includes(filter) ? filter : "all";
    await updateRadarAlertUi((uiState) => { uiState.filter = nextFilter; }, "Bộ lọc đã quay lại trạng thái trước đó.");
    window.setTimeout(() => getRoot()?.querySelector(`.fp-alert-filter[data-filter="${nextFilter}"]`)?.focus(), 0);
  }

  async function setRadarAlertRead(eventId, read) {
    const normalizedId = String(eventId || "").trim();
    if (!normalizedId) return;
    await updateRadarAlertUi((uiState) => {
      const ids = new Set(uiState.readEventIds);
      if (read) ids.add(normalizedId);
      else ids.delete(normalizedId);
      uiState.readEventIds = [...ids];
    }, "Trạng thái đã đọc chưa được lưu.");
  }

  async function markAllRadarAlertsRead() {
    await updateRadarAlertUi((uiState) => {
      uiState.readEventIds = Array.from(new Set([
        ...uiState.readEventIds,
        ...(state.radarAlerts || []).map((alert) => String(alert?.event_id || "")).filter(Boolean)
      ]));
    }, "Chưa đánh dấu được toàn bộ cảnh báo.");
  }

  async function setRadarAlertSnoozed(eventId, snoozed) {
    const normalizedId = String(eventId || "").trim();
    if (!normalizedId) return;
    await updateRadarAlertUi((uiState) => {
      if (snoozed) uiState.snoozedUntil[normalizedId] = Date.now() + RADAR_SNOOZE_DURATION_MS;
      else delete uiState.snoozedUntil[normalizedId];
    }, "Trạng thái tạm hoãn chưa được lưu.");
  }

  function normalizeRadarEmailStatuses(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return {};
    }
    return Object.fromEntries(Object.entries(value)
      .filter(([eventId, item]) => eventId && item && typeof item === "object")
      .slice(0, 200));
  }

  function applyRadarEmailStatuses(alerts, statuses = state.radarEmailStatuses) {
    return (Array.isArray(alerts) ? alerts : []).map((alert) => {
      const status = statuses?.[alert?.event_id];
      if (!status?.status || status.status === "processing") {
        return alert;
      }
      return {
        ...alert,
        email_status: status.status,
        email_error: status.error || ""
      };
    });
  }

  function syncRadarAlertHistory(history) {
    state.radarAlertHistory = Array.isArray(history) ? history : [];
    state.radarAlerts = applyRadarEmailStatuses(state.radarAlertHistory);
    return state.radarAlerts;
  }

  async function loadRadarState() {
    const engine = globalThis.FinPilotRadarEngine;
    if (!engine) {
      console.warn("[FinPilot] Radar engine is unavailable");
      return;
    }
    try {
      const stored = await chrome.storage.local.get([
        RADAR_SETTINGS_STORAGE_KEY,
        RADAR_HISTORY_STORAGE_KEY,
        RADAR_EMAIL_STATUS_STORAGE_KEY,
        RADAR_ALERT_UI_STORAGE_KEY
      ]);
      state.radarSettings = engine.normalizeSettings(stored?.[RADAR_SETTINGS_STORAGE_KEY] || {});
      state.radarEmailStatuses = normalizeRadarEmailStatuses(stored?.[RADAR_EMAIL_STATUS_STORAGE_KEY]);
      state.radarAlertUi = normalizeRadarAlertUiState(stored?.[RADAR_ALERT_UI_STORAGE_KEY]);
      const history = Array.isArray(stored?.[RADAR_HISTORY_STORAGE_KEY])
        ? stored[RADAR_HISTORY_STORAGE_KEY].filter((item) => item && typeof item === "object").slice(0, 100)
        : [];
      syncRadarAlertHistory(history);
      syncRadarUnreadCount();
      renderChatPanel();
    } catch (error) {
      console.warn("[FinPilot] Could not load Radar state", error);
    }
  }

  async function loadSetupPlans() {
    const planEngine = globalThis.FinPilotSetupPlanEngine;
    const reviewEngine = globalThis.FinPilotSetupReviewEngine;
    const qualityEngine = globalThis.FinPilotSetupQualityEngine;
    if (!planEngine?.normalizeSetupPlans) {
      console.warn("[FinPilot] Setup Plan engine is unavailable");
      return;
    }
    try {
      const stored = await chrome.storage.local.get([
        SETUP_PLANS_STORAGE_KEY,
        SETUP_REVIEWS_STORAGE_KEY,
        SETUP_QUALITY_STORAGE_KEY,
        SETUP_LIFECYCLE_HEALTH_STORAGE_KEY
      ]);
      const storedPlans = Array.isArray(stored?.[SETUP_PLANS_STORAGE_KEY])
        ? stored[SETUP_PLANS_STORAGE_KEY]
        : [];
      state.setupPlans = planEngine.normalizeSetupPlans(storedPlans);
      state.setupReviews = reviewEngine?.normalizeSetupReviews
        ? reviewEngine.normalizeSetupReviews(stored?.[SETUP_REVIEWS_STORAGE_KEY] || [])
        : [];
      state.setupQualityRecords = qualityEngine?.normalizeSetupQualityRecords
        ? qualityEngine.normalizeSetupQualityRecords(stored?.[SETUP_QUALITY_STORAGE_KEY] || [])
        : [];
      state.setupLifecycleHealth = normalizeSetupLifecycleHealth(stored?.[SETUP_LIFECYCLE_HEALTH_STORAGE_KEY]);
      renderChatPanel();
    } catch (error) {
      console.warn("[FinPilot] Could not load setup plans", error);
    }
  }

  function wireRadarStorageSync() {
    if (state.radarStorageSyncWired || !chrome.storage?.onChanged) {
      return;
    }
    state.radarStorageSyncWired = true;
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") {
        return;
      }
      const experienceModeChange = changes[EXPERIENCE_MODE_STORAGE_KEY];
      if (experienceModeChange) {
        state.chatMode = normalizeExperienceMode(experienceModeChange.newValue);
        applyExperienceMode();
        renderChatPanel();
      }
      const settingsChange = changes[RADAR_SETTINGS_STORAGE_KEY];
      if (settingsChange) {
        const radarEngine = globalThis.FinPilotRadarEngine;
        if (radarEngine?.normalizeSettings) {
          state.radarSettings = radarEngine.normalizeSettings(settingsChange.newValue || {});
          startRadarMonitoring();
          if (state.chatOpen && ["alerts", "plans"].includes(state.chatView)) {
            renderChatPanel();
          }
        }
      }
      const emailStatusesChange = changes[RADAR_EMAIL_STATUS_STORAGE_KEY];
      if (emailStatusesChange) {
        state.radarEmailStatuses = normalizeRadarEmailStatuses(emailStatusesChange.newValue);
      }
      const historyChange = changes[RADAR_HISTORY_STORAGE_KEY];
      if (historyChange) {
        const history = Array.isArray(historyChange.newValue)
          ? historyChange.newValue.filter((item) => item && typeof item === "object").slice(0, 100)
          : [];
        syncRadarAlertHistory(history);
      }
      if (emailStatusesChange && !historyChange) {
        state.radarAlerts = applyRadarEmailStatuses(state.radarAlertHistory);
      }
      const alertUiChange = changes[RADAR_ALERT_UI_STORAGE_KEY];
      if (alertUiChange) {
        state.radarAlertUi = normalizeRadarAlertUiState(alertUiChange.newValue);
      }
      if (historyChange || alertUiChange) {
        syncRadarUnreadCount();
      }
      if ((historyChange || emailStatusesChange || alertUiChange) && state.chatOpen && state.chatView === "alerts") {
        renderChatPanel();
      }
      const setupPlansChange = changes[SETUP_PLANS_STORAGE_KEY];
      if (setupPlansChange) {
        const engine = globalThis.FinPilotSetupPlanEngine;
        state.setupPlans = engine?.normalizeSetupPlans
          ? engine.normalizeSetupPlans(setupPlansChange.newValue || [])
          : [];
        syncSetupTrackingControls();
        if (state.chatOpen && state.chatView === "plans") {
          renderChatPanel();
        }
      }
      const setupReviewsChange = changes[SETUP_REVIEWS_STORAGE_KEY];
      if (setupReviewsChange) {
        const reviewEngine = globalThis.FinPilotSetupReviewEngine;
        state.setupReviews = reviewEngine?.normalizeSetupReviews
          ? reviewEngine.normalizeSetupReviews(setupReviewsChange.newValue || [])
          : [];
        if (state.chatOpen && state.chatView === "plans") {
          renderChatPanel();
        }
      }
      const setupQualityChange = changes[SETUP_QUALITY_STORAGE_KEY];
      if (setupQualityChange) {
        const qualityEngine = globalThis.FinPilotSetupQualityEngine;
        state.setupQualityRecords = qualityEngine?.normalizeSetupQualityRecords
          ? qualityEngine.normalizeSetupQualityRecords(setupQualityChange.newValue || [])
          : [];
        if (state.chatOpen && state.chatView === "plans") {
          renderChatPanel();
        }
      }
      const setupHealthChange = changes[SETUP_LIFECYCLE_HEALTH_STORAGE_KEY];
      if (setupHealthChange) {
        state.setupLifecycleHealth = normalizeSetupLifecycleHealth(setupHealthChange.newValue);
        if (state.chatOpen && state.chatView === "plans") {
          renderChatPanel();
        }
      }
    });
  }

  function normalizeSetupLifecycleHealth(value) {
    if (!value || value.schema_version !== "finpilot-setup-lifecycle-health-v1") {
      return null;
    }
    return {
      status: value.status === "degraded" ? "degraded" : "healthy",
      reason: String(value.reason || ""),
      error: String(value.error || ""),
      checked_at: String(value.checked_at || ""),
      last_success_at: value.last_success_at ? String(value.last_success_at) : null,
      deferred_plans: Math.max(0, Number(value.deferred_plans) || 0),
      deferred_reviews: Math.max(0, Number(value.deferred_reviews) || 0)
    };
  }

  async function persistRadarSettings() {
    await chrome.storage.local.set({ [RADAR_SETTINGS_STORAGE_KEY]: state.radarSettings });
  }

  function queueSetupPlanStorageMutation(callback) {
    const run = async () => {
      if (navigator.locks?.request) {
        return navigator.locks.request(SETUP_STORAGE_LOCK_NAME, callback);
      }
      return callback();
    };
    state.setupPlanMutation = Promise.resolve(state.setupPlanMutation)
      .catch(() => {})
      .then(run);
    return state.setupPlanMutation;
  }

  async function readStoredSetupPlans() {
    const engine = globalThis.FinPilotSetupPlanEngine;
    const stored = await chrome.storage.local.get([SETUP_PLANS_STORAGE_KEY]);
    return engine?.normalizeSetupPlans
      ? engine.normalizeSetupPlans(stored?.[SETUP_PLANS_STORAGE_KEY] || [])
      : [];
  }

  async function readStoredSetupReviews() {
    const engine = globalThis.FinPilotSetupReviewEngine;
    if (!engine?.normalizeSetupReviews) {
      return [];
    }
    const stored = await chrome.storage.local.get([SETUP_REVIEWS_STORAGE_KEY]);
    return engine.normalizeSetupReviews(stored?.[SETUP_REVIEWS_STORAGE_KEY] || []);
  }

  async function readStoredSetupQualityRecords() {
    const engine = globalThis.FinPilotSetupQualityEngine;
    if (!engine?.normalizeSetupQualityRecords) {
      return [];
    }
    const stored = await chrome.storage.local.get([SETUP_QUALITY_STORAGE_KEY]);
    return engine.normalizeSetupQualityRecords(stored?.[SETUP_QUALITY_STORAGE_KEY] || []);
  }

  async function insertRadarAlertHistory(alert) {
    const response = await sendRuntimeMessage({
      type: "FINPILOT_ALERT_HISTORY_MUTATE",
      action: "insert",
      payload: {
        alert,
        cooldownMs: Math.max(1, Number(state.radarSettings?.cooldownMinutes) || 15) * 60 * 1000
      }
    }, 15000);
    if (!response?.ok) {
      throw new Error(response?.error || "Background chưa lưu được cảnh báo");
    }
    return response.result;
  }

  async function patchRadarAlertEmailStatus(eventId, status, errorMessage = "") {
    const response = await sendRuntimeMessage({
      type: "FINPILOT_ALERT_HISTORY_MUTATE",
      action: "patch_email_status",
      payload: { eventId, status, error: errorMessage }
    }, 15000);
    if (!response?.ok) {
      throw new Error(response?.error || "Background chưa cập nhật trạng thái email");
    }
    return response.result;
  }

  function findWatchingSetupPlan(symbol, timeframe, anchorTimestamp, plans = state.setupPlans) {
    const normalizedSymbol = normalizeTicker(symbol);
    const normalizedTimeframe = normalizeSetupTimeframeIdentity(timeframe);
    const anchorTime = Date.parse(anchorTimestamp);
    if (!normalizedSymbol || !Number.isFinite(anchorTime)) {
      return null;
    }
    return (plans || []).find((plan) => (
      plan?.status === "watching"
      && normalizeTicker(plan.symbol) === normalizedSymbol
      && normalizeSetupTimeframeIdentity(plan.timeframe) === normalizedTimeframe
      && Date.parse(plan.anchor?.timestamp) === anchorTime
    )) || null;
  }

  function normalizeSetupTimeframeIdentity(timeframe) {
    const raw = String(timeframe || DEFAULT_TIMEFRAME).trim();
    const minuteMatch = raw.match(/^(\d{1,4})$/)
      || raw.match(/^(\d{1,4})m$/)
      || raw.match(/^(\d{1,4})\s*(?:min|mins|minute|minutes)$/i);
    if (minuteMatch && Number(minuteMatch[1]) > 0) {
      return String(Number(minuteMatch[1]));
    }
    const upper = raw.toUpperCase();
    if (upper === "D" || upper === "1D") return "1D";
    if (upper === "W" || upper === "1W") return "1W";
    if (upper === "M" || upper === "1M") return "1M";
    return upper;
  }

  async function trackCurrentWidgetSetup(button) {
    const current = state.currentWidget;
    const selected = current?.context?.selected;
    const battle = current?.battle || current?.analysis?.battle_context || current?.context?.battleContext;
    if (!selected || !battle?.available) {
      showToast("Chưa tạo được setup", "Cần một Candle Battle có OHLCV và điều kiện xác nhận/bác bỏ rõ ràng.");
      return;
    }
    button.disabled = true;
    await createAndStoreSetupPlan({
      source: "widget",
      symbol: current.analysis?.symbol || selected.symbol,
      timeframe: current.timeframe || current.context?.timeframe || selected.timeframe,
      selected,
      battle
    }, button);
  }

  async function trackSignalMarkerSetup(button) {
    const markerIndex = Number(button?.dataset?.markerIndex);
    const selection = resolveSignalMarkerSelection(markerIndex);
    const battle = selection?.analysis?.battle_context || selection?.context?.battleContext || buildCandleBattleContext(selection?.context);
    if (!selection?.context?.selected || !battle?.available) {
      showToast("Chưa tạo được setup", "Battle Beacon này chưa có đủ dữ liệu xác nhận/bác bỏ.");
      return;
    }
    if (!isLatestClosedSignalMarker(selection.marker, selection.payload)) {
      showToast("Không theo dõi tín hiệu lịch sử", "Chỉ Battle Beacon ở nến vừa đóng mới được chuyển thành setup live.");
      button.disabled = true;
      return;
    }
    button.disabled = true;
    await createAndStoreSetupPlan({
      source: "battle_beacon",
      symbol: selection.symbol,
      timeframe: selection.context.timeframe || selection.payload?.timeframe,
      selected: selection.context.selected,
      battle
    }, button);
  }

  async function createAndStoreSetupPlan(input, button) {
    const engine = globalThis.FinPilotSetupPlanEngine;
    const qualityEngine = globalThis.FinPilotSetupQualityEngine;
    if (!engine?.createSetupPlan || !engine?.normalizeSetupPlans) {
      showToast("Không thể theo dõi setup", "Setup Plan engine chưa được nạp.");
      if (button) button.disabled = false;
      return null;
    }
    const existing = findWatchingSetupPlan(input.symbol, input.timeframe, input.selected?.timestamp);
    if (existing) {
      syncSetupTrackButton(button, true);
      showToast("Setup đã được theo dõi", `${existing.symbol} · ${formatSetupPlanTimeframe(existing.timeframe)}`);
      return existing;
    }
    try {
      const createdAt = Date.now();
      const plan = engine.createSetupPlan({
        ...input,
        activationAt: createdAt,
        evaluationMode: "bar_close",
        strategyVersion: engine.STRATEGY_VERSION || "setup-coach-v2"
      }, createdAt);
      if (!plan) {
        throw new Error("Setup không hợp lệ");
      }
      const response = await sendRuntimeMessage({
        type: "FINPILOT_SETUP_MUTATE",
        action: "create_plan",
        payload: { plan, now: createdAt }
      }, 15000);
      if (!response?.ok) {
        throw new Error(response?.error || "Background chưa lưu được setup");
      }
      const mutation = response.result;
      state.setupPlans = mutation.plans;
      state.setupQualityRecords = mutation.qualityRecords;
      if (mutation.quotaBlocked) {
        if (button) button.disabled = false;
        showToast(
          "Đã đạt giới hạn setup đang theo dõi",
          `Bạn đang có ${mutation.quota.active_count}/${mutation.quota.limit} setup hoạt động. Hãy lưu trữ setup cũ trước khi tạo kế hoạch mới.`,
          5200
        );
        return null;
      }
      if (!mutation.created) {
        syncSetupTrackButton(button, true);
        syncSetupTrackingControls();
        showToast("Setup đã được theo dõi", `${mutation.plan.symbol} · ${formatSetupPlanTimeframe(mutation.plan.timeframe)}`);
        return mutation.plan;
      }
      let radarAutoEnabled = false;
      let radarEnableFailed = false;
      try {
        radarAutoEnabled = await ensureRadarForSetupPlans();
      } catch (error) {
        radarEnableFailed = true;
        console.warn("[FinPilot] Setup saved but Radar could not be enabled", error);
      }
      syncSetupTrackButton(button, true);
      syncSetupTrackingControls();
      if (state.chatOpen && state.chatView === "plans") {
        renderChatPanel();
      }
      const confirmLabel = mutation.plan?.conditions?.confirmation?.label;
      const invalidLabel = mutation.plan?.conditions?.invalidation?.label;
      const levelHint = [confirmLabel ? `Xác nhận: ${confirmLabel}` : null, invalidLabel ? `Bác bỏ: ${invalidLabel}` : null]
        .filter(Boolean)
        .join(" · ");
      const nextStep = radarEnableFailed
        ? "Kế hoạch đã lưu nhưng Radar chưa bật được. Hãy bật Radar và mở chart mã này để chờ nến đóng mới."
        : radarAutoEnabled
        ? "Radar đã tự bật. Khi có feed hoặc lịch sử SSI hợp lệ, setup sẽ được đánh giá ở nến đã đóng."
        : "Setup sẽ được đánh giá ở nến đã đóng; nếu tab đóng, background sẽ thử đối chiếu lịch sử SSI.";
      showToast(
        `Đang theo dõi ${mutation.plan.symbol}`,
        `${levelHint ? `${levelHint}. ` : ""}${nextStep} Mở mục Kế hoạch trong FinPilot để xem tiến trình.`,
        5200
      );
      return mutation.plan;
    } catch (error) {
      console.warn("[FinPilot] Could not create setup plan", error);
      showToast("Không thể theo dõi setup", error?.message || "Dữ liệu setup chưa hợp lệ.");
      if (button) button.disabled = false;
      return null;
    }
  }

  async function ensureRadarForSetupPlans() {
    const radarEngine = globalThis.FinPilotRadarEngine;
    if (!radarEngine?.normalizeSettings || state.radarSettings?.enabled) {
      return false;
    }
    const previousSettings = state.radarSettings;
    state.radarSettings = radarEngine.normalizeSettings({ ...state.radarSettings, enabled: true });
    try {
      await persistRadarSettings();
      startRadarMonitoring();
      return true;
    } catch (error) {
      state.radarSettings = previousSettings;
      startRadarMonitoring();
      throw error;
    }
  }

  function syncSetupTrackButton(button, tracked) {
    if (!button) {
      return;
    }
    button.disabled = Boolean(tracked);
    button.classList.toggle("fp-active", Boolean(tracked));
    button.textContent = tracked
      ? (button.classList.contains("fp-signal-track") ? "✓" : "Đang theo dõi")
      : (button.classList.contains("fp-signal-track") ? "+" : "Theo dõi setup");
  }

  function syncSetupTrackingControls() {
    const current = state.currentWidget;
    const currentButton = getRoot()?.querySelector(".fp-widget .fp-setup-track");
    if (currentButton && current?.context?.selected) {
      const tracked = findWatchingSetupPlan(
        current.analysis?.symbol || current.context.selected.symbol,
        current.timeframe || current.context.timeframe || current.context.selected.timeframe,
        current.context.selected.timestamp
      );
      syncSetupTrackButton(currentButton, Boolean(tracked));
    }
    if (state.signalHeatmapEnabled && state.signalPayload) {
      renderSignalHeatmap();
    }
  }

  async function removeSetupPlan(planId) {
    const id = String(planId || "").trim();
    const existing = (state.setupPlans || []).find((plan) => plan.id === id);
    if (!existing) {
      return;
    }
    const engine = globalThis.FinPilotSetupPlanEngine;
    if (!engine?.cancelSetupPlan || !engine?.archiveSetupPlan) {
      showToast("Không thể cập nhật kế hoạch", "Setup Plan engine chưa hỗ trợ lưu lịch sử an toàn.");
      return;
    }
    try {
      const response = await sendRuntimeMessage({
        type: "FINPILOT_SETUP_MUTATE",
        action: "cancel_or_archive",
        payload: { planId: id, now: Date.now() }
      }, 15000);
      if (!response?.ok) {
        throw new Error(response?.error || "Background chưa cập nhật được setup");
      }
      const mutation = response.result;
      state.setupPlans = mutation.plans;
    } catch (error) {
      showToast("Không thể cập nhật kế hoạch", "Chrome storage chưa lưu được thay đổi.");
      return;
    }
    syncSetupTrackingControls();
    renderChatPanel();
    showToast(existing.status === "watching" ? "Đã ngừng theo dõi setup" : "Đã lưu trữ setup", `${existing.symbol} · ${formatSetupPlanTimeframe(existing.timeframe)}`);
  }

  async function updateSetupPlanJournal(button) {
    const id = String(button?.dataset?.planId || "").trim();
    const card = button?.closest(".fp-setup-plan-card");
    const engine = globalThis.FinPilotSetupPlanEngine;
    if (!id || !card || !engine?.updateSetupJournal) {
      return;
    }
    const readNumber = (selector) => {
      const raw = String(card.querySelector(selector)?.value || "").trim();
      return raw === "" ? null : Number(raw);
    };
    const lower = readNumber(".fp-setup-entry-lower");
    const upper = readNumber(".fp-setup-entry-upper");
    const patch = {
      intended_action: card.querySelector(".fp-setup-journal-action")?.value || "observe",
      entry_zone: lower === null && upper === null ? null : { lower, upper },
      stop_price: readNumber(".fp-setup-stop-price"),
      target_price: readNumber(".fp-setup-target-price"),
      position_size: readNumber(".fp-setup-position-size"),
      risk_percent: readNumber(".fp-setup-risk-percent"),
      tags: String(card.querySelector(".fp-setup-tags")?.value || "")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      note: String(card.querySelector(".fp-setup-note")?.value || ""),
      skip_reason: String(card.querySelector(".fp-setup-skip-reason")?.value || "")
    };
    button.disabled = true;
    try {
      const response = await sendRuntimeMessage({
        type: "FINPILOT_SETUP_MUTATE",
        action: "update_journal",
        payload: { planId: id, patch, now: Date.now() }
      }, 15000);
      if (!response?.ok) {
        throw new Error(response?.error || "Background chưa lưu được nhật ký setup");
      }
      const mutation = response.result;
      state.setupPlans = mutation.plans;
      renderChatPanel();
      showToast("Đã lưu nhật ký setup", `${mutation.plan.symbol} · ${formatSetupPlanTimeframe(mutation.plan.timeframe)}`);
    } catch (error) {
      button.disabled = false;
      showToast("Chưa lưu được nhật ký", error?.message || "Kiểm tra lại vùng giá và mức rủi ro.");
    }
  }

  async function updateSetupQualityFeedback(planId, feedback) {
    const id = String(planId || "").trim();
    const selectedFeedback = String(feedback || "").trim();
    const qualityEngine = globalThis.FinPilotSetupQualityEngine;
    if (!id || !qualityEngine?.setSetupFeedback || !qualityEngine?.upsertSetupQualityRecord) {
      return;
    }
    const plan = (state.setupPlans || []).find((item) => item.id === id);
    if (!plan || plan.status === "watching") {
      showToast("Chưa thể đánh giá setup", "Hãy chờ setup có kết quả trước khi gửi phản hồi.");
      return;
    }
    try {
      const response = await sendRuntimeMessage({
        type: "FINPILOT_SETUP_MUTATE",
        action: "set_feedback",
        payload: { planId: id, feedback: selectedFeedback, now: Date.now() }
      }, 15000);
      if (!response?.ok) {
        throw new Error(response?.error || "Background chưa lưu được phản hồi setup");
      }
      const mutation = response.result;
      state.setupQualityRecords = mutation.qualityRecords;
      renderChatPanel();
      const labels = { useful: "Hữu ích", noisy: "Nhiễu", wrong_context: "Sai bối cảnh" };
      showToast(
        mutation.feedback ? "Đã ghi nhận phản hồi" : "Đã bỏ phản hồi",
        mutation.feedback ? `${plan.symbol} · ${labels[mutation.feedback] || mutation.feedback}` : `${plan.symbol} · ${formatSetupPlanTimeframe(plan.timeframe)}`
      );
    } catch (error) {
      console.warn("[FinPilot] Could not save Setup Coach feedback", error);
      showToast("Chưa lưu được phản hồi", "Chrome storage chưa cập nhật được Quality Lab.");
    }
  }

  async function exportSetupQualityData() {
    if (!hasExperienceCapability("setupAnalytics")) {
      showToast("Quality Lab thuộc Pro", "Chuyển sang Pro để xem và xuất dữ liệu hậu kiểm.");
      return;
    }
    const qualityEngine = globalThis.FinPilotSetupQualityEngine;
    const planEngine = globalThis.FinPilotSetupPlanEngine;
    const reviewEngine = globalThis.FinPilotSetupReviewEngine;
    if (!qualityEngine?.buildSetupQualityExport || !planEngine?.normalizeSetupPlans) {
      showToast("Chưa thể xuất dữ liệu", "Setup Quality engine chưa được nạp.");
      return;
    }
    try {
      const stored = await chrome.storage.local.get([
        SETUP_PLANS_STORAGE_KEY,
        SETUP_REVIEWS_STORAGE_KEY,
        SETUP_QUALITY_STORAGE_KEY
      ]);
      const snapshot = {
        plans: planEngine.normalizeSetupPlans(stored?.[SETUP_PLANS_STORAGE_KEY] || []),
        reviews: reviewEngine?.normalizeSetupReviews
          ? reviewEngine.normalizeSetupReviews(stored?.[SETUP_REVIEWS_STORAGE_KEY] || [])
          : [],
        qualityRecords: qualityEngine.normalizeSetupQualityRecords(stored?.[SETUP_QUALITY_STORAGE_KEY] || [])
      };
      const payload = qualityEngine.buildSetupQualityExport(
        snapshot.plans,
        snapshot.reviews,
        snapshot.qualityRecords,
        Date.now()
      );
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `finpilot-setup-quality-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Đã xuất dữ liệu Quality Lab", `${payload.quality_records?.length || 0} setup · replay kiểm chứng trạng thái/transition.`);
    } catch (error) {
      console.warn("[FinPilot] Could not export Setup Coach quality data", error);
      showToast("Xuất dữ liệu thất bại", error?.message || "Quality Lab chưa tạo được file JSON.");
    }
  }

  function startRadarMonitoring() {
    const engine = globalThis.FinPilotRadarEngine;
    if (!engine) {
      return;
    }
    if (!state.radarController) {
      state.radarController = engine.createRadarController({
        settings: state.radarSettings,
        isActive: () => document.visibilityState === "visible" && Boolean(state.radarSettings?.enabled),
        readSnapshot: readRadarSnapshot,
        getChartContext: getRadarChartContext,
        onSnapshot: handleRadarSnapshot,
        onAlert: handleRadarAlert,
        onError: (error) => console.warn("[FinPilot] Radar sample failed", error)
      });
    }
    state.radarController.updateSettings(state.radarSettings);
    if (state.radarSettings?.enabled) {
      installRadarDomObserver();
    } else {
      disconnectRadarDomObserver();
    }
    syncLauncherAlertState();
  }

  function installRadarDomObserver() {
    const attach = () => {
      if (!state.radarSettings?.enabled) {
        return;
      }
      const host = findMainAgGridViewportV2();
      if (!host || host === state.radarObserverHost) {
        return;
      }
      state.radarObserver?.disconnect();
      state.radarObserver = new MutationObserver(() => {
        state.radarDirty = true;
      });
      state.radarObserver.observe(host, { childList: true, characterData: true, subtree: true });
      state.radarObserverHost = host;
      state.radarDirty = true;
    };
    attach();
    window.clearInterval(state.radarObserverTimer);
    state.radarObserverTimer = window.setInterval(attach, 10000);
  }

  function disconnectRadarDomObserver() {
    state.radarObserver?.disconnect();
    state.radarObserver = null;
    state.radarObserverHost = null;
    window.clearInterval(state.radarObserverTimer);
    state.radarObserverTimer = null;
  }

  function readRadarSnapshot() {
    const now = Date.now();
    state.radarSampleAttemptCount += 1;
    const root = globalThis.document?.getElementById?.(ROOT_ID);
    if (root) {
      root.dataset.radarSampleAttemptCount = String(state.radarSampleAttemptCount);
    }
    const wsItems = readWsFeedSnapshot(now);
    const domItems = readDomRadarSnapshot(now);
    const candleEngine = globalThis.FinPilotCandleDataEngine;
    const merged = candleEngine?.mergeMarketSnapshots
      ? candleEngine.mergeMarketSnapshots(
        { ticks: wsItems, captured_at: now },
        { ticks: domItems, captured_at: now },
        {
          now,
          wsMaxAgeMs: WS_FEED_FRESH_MS,
          domMaxAgeMs: RADAR_DOM_SNAPSHOT_TTL_MS
        }
      )
      : { ticks: wsItems.length ? wsItems : domItems };

    const snapshots = (merged.ticks || [])
      .filter((tick) => tick?.freshness?.status !== "stale")
      .map((tick) => ({
        symbol: tick.symbol,
        matched_price: tick.price ?? tick.matched_price,
        change_percent: tick.change_percent,
        volume: tick.volume,
        bid_volume: tick.bid_volume,
        ask_volume: tick.ask_volume,
        captured_at_ms: tick.received_time_ms ?? tick.event_time_ms ?? now,
        source: tick.source,
        provenance: tick.provenance,
        field_sources: tick.field_sources,
        quality_flags: tick.quality_flags
      }))
      .filter(shouldEmitRadarSnapshot);
    if (root) {
      root.dataset.radarLastSampleItemCount = String(snapshots.length);
    }
    return snapshots;
  }

  function readDomRadarSnapshot(now) {
    const shouldRefresh = state.radarDirty
      || !state.radarLastSampleAt
      || now - state.radarLastSampleAt >= RADAR_DOM_SNAPSHOT_TTL_MS;
    if (shouldRefresh) {
      state.radarDirty = false;
      state.radarLastSampleAt = now;
      const nextSymbols = new Set();
      for (const item of scanAgGridRenderedRowsOnlyV2()) {
        if (!item?.symbol) {
          continue;
        }
        nextSymbols.add(item.symbol);
        if (Number.isFinite(item.matched_price) && item.matched_price > 0) {
          state.wsFeedPriceRefBySymbol.set(item.symbol, item.matched_price);
          state.wsFeedPriceRefAtBySymbol.set(item.symbol, now);
        }
        state.radarDomTicksBySymbol.set(item.symbol, {
          symbol: item.symbol,
          matched_price: item.matched_price,
          change_percent: item.change_percent,
          volume: item.volume,
          bid_volume: item.bid_volume,
          ask_volume: item.ask_volume,
          event_time: now,
          received_time: now,
          volume_mode: "cumulative",
          provider: "ssi",
          transport: "dom",
          source: "dom"
        });
      }
      for (const symbol of state.radarDomTicksBySymbol.keys()) {
        if (!nextSymbols.has(symbol)) {
          state.radarDomTicksBySymbol.delete(symbol);
        }
      }
    }
    return [...state.radarDomTicksBySymbol.values()];
  }

  function shouldEmitRadarSnapshot(item) {
    const symbol = normalizeTicker(item?.symbol);
    if (!symbol) {
      return false;
    }
    const signature = JSON.stringify([
      item.captured_at_ms,
      item.matched_price,
      item.change_percent,
      item.volume,
      item.bid_volume,
      item.ask_volume,
      item.source
    ]);
    if (state.radarLastSnapshotSignatureBySymbol.get(symbol) === signature) {
      return false;
    }
    state.radarLastSnapshotSignatureBySymbol.set(symbol, signature);
    return true;
  }

  function wireWsFeed() {
    window.addEventListener("message", (event) => {
      if (event.origin !== WS_FEED_ORIGIN && event.origin !== window.location.origin) {
        return;
      }
      const message = event.data;
      if (!message || message.source !== WS_FEED_SOURCE || message.type !== WS_FEED_FRAMES_TYPE) {
        return;
      }
      if (!acceptWsFeedBatch(event, message)) {
        return;
      }
      const engine = globalThis.FinPilotWsFeedEngine;
      if (!engine || !Array.isArray(message.frames)) {
        return;
      }
      const parsedTicks = [];
      for (const frame of message.frames.slice(0, WS_FEED_MAX_FRAMES_PER_BATCH)) {
        const parsed = engine.parseFrame(frame);
        parsedTicks.push(...parsed.ticks);
        if (parsedTicks.length >= engine.MAX_TICKS_PER_FRAME) {
          break;
        }
      }
      if (!parsedTicks.length) {
        return;
      }
      const now = Date.now();
      refreshWsFeedPriceReferences(now);
      let accepted = 0;
      for (const raw of parsedTicks.slice(0, engine.MAX_TICKS_PER_FRAME)) {
        const tick = engine.normalizeTick({ ...raw, received_time: now });
        if (!tick) {
          continue;
        }
        const reference = state.wsFeedPriceRefBySymbol.get(tick.symbol);
        const referenceAt = state.wsFeedPriceRefAtBySymbol.get(tick.symbol);
        // Without a board-rendered reference price the feed's decimal scale
        // is unverifiable, so the tick is unusable for move-percent rules.
        if (
          !Number.isFinite(reference)
          || reference <= 0
          || !Number.isFinite(referenceAt)
          || now - referenceAt > WS_FEED_REFERENCE_TTL_MS
        ) {
          continue;
        }
        const price = engine.reconcilePriceScale(tick.matched_price, reference);
        if (price === null) {
          continue;
        }
        const normalizedTick = normalizeWsCandleTick({
          ...tick,
          matched_price: price,
          price,
          received_time: now,
          event_time: tick.event_time ?? now
        });
        if (!normalizedTick) {
          continue;
        }
        state.wsFeedTicksBySymbol.set(tick.symbol, normalizedTick);
        ingestWsTickIntoCandleAggregators(normalizedTick, now);
        accepted += 1;
      }
      if (!accepted) {
        return;
      }
      state.wsFeedTickCount += accepted;
      state.wsFeedLastTickAt = now;
      state.radarDirty = true;
      maybeSampleRadarFromWsFeed(now);
    });
  }

  function acceptWsFeedBatch(event, message) {
    if (
      message?.schemaVersion !== WS_FEED_BATCH_SCHEMA_VERSION
      || !Array.isArray(message.frames)
      || message.frames.length > WS_FEED_MAX_FRAMES_PER_BATCH
      || !message.frames.every((frame) => typeof frame === "string" && frame.length > 0)
      || !Number.isSafeInteger(message.frameCount)
      || message.frameCount !== message.frames.length
      || !Number.isSafeInteger(message.sequence)
      || message.sequence < 1
      || typeof message.channelId !== "string"
      || !/^ws-[a-f0-9]{64}$/i.test(message.channelId)
      || !Number.isFinite(Number(message.capturedAtMs))
      || !event?.source
    ) {
      return false;
    }
    const sourceWindow = event.source;
    let previous = null;
    try {
      previous = state.wsFeedChannelStates.get(sourceWindow) || null;
    } catch (_error) {
      return false;
    }
    if (previous && (
      previous.channelId !== message.channelId
      || message.sequence <= previous.sequence
    )) {
      return false;
    }
    try {
      state.wsFeedChannelStates.set(sourceWindow, {
        channelId: message.channelId,
        sequence: message.sequence
      });
    } catch (_error) {
      return false;
    }
    return true;
  }

  function readWsFeedSnapshot(now) {
    const items = [];
    for (const [symbol, tick] of state.wsFeedTicksBySymbol) {
      const receivedAt = Number(tick.received_time_ms ?? Date.parse(tick.received_time || ""));
      if (!Number.isFinite(receivedAt) || now - receivedAt > WS_FEED_TICK_TTL_MS) {
        state.wsFeedTicksBySymbol.delete(symbol);
        continue;
      }
      if (now - receivedAt > WS_FEED_FRESH_MS) {
        continue;
      }
      items.push({
        ...tick,
        symbol,
        captured_at_ms: receivedAt
      });
    }
    return items;
  }

  function refreshWsFeedPriceReferences(now) {
    if (now - state.wsFeedLastReferenceScanAt < WS_FEED_REFERENCE_REFRESH_MS) {
      return;
    }
    state.wsFeedLastReferenceScanAt = now;
    try {
      for (const item of scanAgGridRenderedRowsOnlyV2()) {
        if (item?.symbol && Number.isFinite(item.matched_price) && item.matched_price > 0) {
          state.wsFeedPriceRefBySymbol.set(item.symbol, item.matched_price);
          state.wsFeedPriceRefAtBySymbol.set(item.symbol, now);
        }
      }
    } catch (error) {
      // Reference refresh is opportunistic; the DOM fallback path still works.
    }
  }

  function normalizeWsCandleTick(raw) {
    const candleEngine = globalThis.FinPilotCandleDataEngine;
    if (!candleEngine?.normalizeTick) {
      return null;
    }
    const defaults = {
      provider: "ssi",
      transport: "shared-worker",
      source: "ws",
      volumeMode: raw?.volume_mode || "cumulative",
      receivedTime: raw?.received_time || Date.now()
    };
    return candleEngine.normalizeTick(raw, defaults)
      || candleEngine.normalizeTick({ ...raw, event_time: defaults.receivedTime }, defaults);
  }

  function ingestWsTickIntoCandleAggregators(tick, now) {
    const candleEngine = globalThis.FinPilotCandleDataEngine;
    if (!candleEngine?.createTickToCandleAggregator || !tick?.symbol) {
      return;
    }
    const timeframes = new Set(["1m"]);
    for (const plan of state.setupPlans || []) {
      if (
        plan?.status === "watching"
        && plan.evaluation_mode === "bar_close"
        && normalizeTicker(plan.symbol) === tick.symbol
      ) {
        const timeframe = candleEngine.normalizeTimeframe(plan.timeframe);
        if (timeframe) {
          timeframes.add(timeframe);
        }
      }
    }
    for (const timeframe of timeframes) {
      let aggregator = state.wsCandleAggregatorsByTimeframe.get(timeframe);
      if (!aggregator) {
        aggregator = candleEngine.createTickToCandleAggregator({
          timeframe,
          provider: "ssi",
          transport: "shared-worker",
          source: "ws",
          volumeMode: "cumulative"
        });
        state.wsCandleAggregatorsByTimeframe.set(timeframe, aggregator);
      }
      const result = aggregator.ingestTick(tick, { now });
      if (!result?.accepted) {
        continue;
      }
      const finalized = aggregator.getCandles({ symbol: tick.symbol, includePartial: false });
      for (const candle of finalized.slice(-2)) {
        const key = `${candle.symbol}|${candle.timeframe}|${candle.timestamp}`;
        if (state.wsCandleLastFinalizedByKey.has(key)) {
          continue;
        }
        state.wsCandleLastFinalizedByKey.set(key, now);
        if (!hasWatchingBarCloseSetup(candle.symbol, candle.timeframe)) {
          continue;
        }
        void handleRadarSnapshot({
          symbol: candle.symbol,
          timeframe: candle.timeframe,
          price: candle.close,
          capturedAt: Date.parse(candle.end_time) || now,
          isBarClosed: true,
          barTimestamp: candle.timestamp,
          source: "ws_candle",
          candle
        }).catch((error) => {
          console.warn("[FinPilot] Could not evaluate WS-built closed candle", error);
        });
      }
    }
    if (state.wsCandleLastFinalizedByKey.size > 500) {
      const oldest = [...state.wsCandleLastFinalizedByKey.entries()]
        .sort((left, right) => left[1] - right[1])
        .slice(0, state.wsCandleLastFinalizedByKey.size - 500);
      oldest.forEach(([key]) => state.wsCandleLastFinalizedByKey.delete(key));
    }
  }

  function hasWatchingBarCloseSetup(symbol, timeframe) {
    const candleEngine = globalThis.FinPilotCandleDataEngine;
    const normalizedTimeframe = candleEngine?.normalizeTimeframe?.(timeframe) || String(timeframe || "");
    return (state.setupPlans || []).some((plan) => (
      plan?.status === "watching"
      && plan.evaluation_mode === "bar_close"
      && normalizeTicker(plan.symbol) === normalizeTicker(symbol)
      && (candleEngine?.normalizeTimeframe?.(plan.timeframe) || String(plan.timeframe || "")) === normalizedTimeframe
    ));
  }

  function maybeSampleRadarFromWsFeed(now) {
    const root = globalThis.document?.getElementById?.(ROOT_ID);
    if (root) {
      root.dataset.wsFeedTickCount = String(state.wsFeedTickCount);
      root.dataset.wsFeedLastTickAt = String(state.wsFeedLastTickAt);
    }
    if (!state.radarController || !state.radarSettings?.enabled) {
      return;
    }
    if (now - state.wsFeedLastEmitAt < 1000) {
      return;
    }
    state.wsFeedLastEmitAt = now;
    void state.radarController.sampleNow?.()?.catch?.((error) => {
      console.warn("[FinPilot] WS-triggered radar sample failed", error);
    });
  }

  function getRadarChartContext(symbol) {
    const current = state.currentWidget;
    const currentSymbol = normalizeTicker(current?.analysis?.symbol || current?.context?.selected?.symbol);
    if (!current || currentSymbol !== normalizeTicker(symbol)) {
      return null;
    }
    const market = current.analysis?.market_context || current.context?.marketContext || {};
    return {
      symbol: currentSymbol,
      support: firstFinite(market.nearest_support),
      resistance: firstFinite(market.nearest_resistance)
    };
  }

  async function handleRadarSnapshot(snapshot) {
    const normalizedSymbol = normalizeTicker(snapshot?.symbol);
    state.radarSnapshotCount += 1;
    state.radarLastSnapshotSymbol = normalizedSymbol;
    const root = globalThis.document?.getElementById?.(ROOT_ID);
    if (root) {
      root.dataset.radarSnapshotCount = String(state.radarSnapshotCount);
      root.dataset.radarLastSnapshotSymbol = state.radarLastSnapshotSymbol;
    }
    const evaluatedAt = snapshot?.capturedAt || Date.now();
    const explicitTimeframe = snapshot?.timeframe
      ? normalizeSetupTimeframeIdentity(snapshot.timeframe)
      : null;
    const candidateTimeframes = explicitTimeframe
      ? [explicitTimeframe]
      : [...new Set([
          ...(state.setupPlans || [])
            .filter((plan) => plan?.status === "watching" && normalizeTicker(plan.symbol) === normalizedSymbol)
            .map((plan) => normalizeSetupTimeframeIdentity(plan.timeframe)),
          ...(state.setupReviews || [])
            .filter((review) => review?.status === "tracking" && normalizeTicker(review.symbol) === normalizedSymbol)
            .map((review) => normalizeSetupTimeframeIdentity(review.timeframe))
        ].filter(Boolean))];
    if (!normalizedSymbol || !candidateTimeframes.length) {
      return;
    }
    let mutation = null;
    const emittedAlerts = [];
    let changed = false;
    try {
      for (const timeframe of candidateTimeframes) {
        const response = await sendRuntimeMessage({
          type: "FINPILOT_SETUP_MUTATE",
          action: "evaluate_snapshot",
          payload: { snapshot: { ...snapshot, symbol: normalizedSymbol, timeframe }, evaluatedAt }
        }, 20000);
        if (!response?.ok) {
          throw new Error(response?.error || "Background chưa đánh giá được setup");
        }
        mutation = response.result;
        changed = changed || Boolean(mutation?.changed);
        emittedAlerts.push(...(mutation?.alerts || []));
      }
    } catch (error) {
      console.warn("[FinPilot] Could not persist Setup Coach transition", error);
      throw error;
    }
    if (!mutation) {
      return;
    }
    state.setupPlans = mutation.plans;
    state.setupReviews = mutation.reviews;
    state.setupQualityRecords = mutation.qualityRecords;
    if (!changed) {
      return;
    }
    syncRadarAlertHistory(mutation.history);
    syncRadarUnreadCount();
    for (const alert of emittedAlerts) {
      if (alert.setup_review_status) {
        await handleSetupReviewAlert(alert);
      } else {
        await handleSetupPlanAlert(alert);
      }
    }
    syncSetupTrackingControls();
    if (state.chatOpen && state.chatView === "plans") {
      renderChatPanel();
    }
  }

  function buildSetupReviewAlert(review, transition) {
    if (!review || !transition?.event_id || transition.to_status !== review.status) {
      return null;
    }
    const statusLabels = {
      follow_through: "Setup có diễn biến tiếp nối",
      failed: "Setup mất điều kiện sau xác nhận",
      timed_out: "Hậu kiểm setup đã hết thời gian"
    };
    const conditionLabel = transition.condition
      ? `${transition.condition.type === "price_above" ? "Giá vượt" : "Giá xuống dưới"} ${formatPrice(transition.condition.price)}`
      : "Hết cửa sổ hậu kiểm";
    return {
      event_id: transition.event_id,
      symbol: review.symbol,
      detected_at: transition.occurred_at,
      severity: review.status === "follow_through" ? "strong" : "attention",
      signal_type: `setup_review_${review.status}`,
      signal_label: statusLabels[review.status] || "Hậu kiểm setup cập nhật",
      triggered_rules: [{ type: `setup_review_${review.status}`, label: conditionLabel }],
      market_snapshot: {
        price: transition.price,
        captured_at: transition.captured_at,
        timeframe: review.timeframe,
        mfe_percent: review.mfe_percent,
        mae_percent: review.mae_percent
      },
      source: "Setup Coach",
      setup_plan_id: review.plan_id,
      setup_review_status: review.status,
      email_status: "local"
    };
  }

  async function handleSetupReviewAlert(alert) {
    const statusLabels = {
      follow_through: "Setup có tiếp diễn sau xác nhận",
      failed: "Setup thất bại sau xác nhận",
      timed_out: "Setup kết thúc hậu kiểm"
    };
    const metricText = `MFE ${formatSetupMetricPercent(alert.market_snapshot?.mfe_percent)} · MAE ${formatSetupMetricPercent(alert.market_snapshot?.mae_percent)}`;
    showToast(statusLabels[alert.setup_review_status] || "Hậu kiểm setup cập nhật", `${alert.symbol} · ${metricText}`, 6500);
    if (state.chatOpen && ["alerts", "plans"].includes(state.chatView)) {
      renderChatPanel();
    }
  }

  async function handleSetupPlanAlert(alert) {
    // Setup transitions stay in-app because smart email requires separate volume and price-move evidence.
    const statusLabels = {
      confirmed: "Setup đã xác nhận",
      invalidated: "Setup đã bị bác bỏ",
      expired: "Setup đã hết hạn"
    };
    const ruleText = (alert.triggered_rules || []).map((rule) => rule.label).filter(Boolean).join(" · ");
    showToast(statusLabels[alert.setup_plan_status] || "Setup đã đổi trạng thái", `${alert.symbol}${ruleText ? ` · ${ruleText}` : ""}`, 6500);
    if (state.chatOpen && ["alerts", "plans"].includes(state.chatView)) {
      renderChatPanel();
    }
  }

  function isDuplicateRadarAlert(existing, candidate) {
    if (existing?.event_id && existing.event_id === candidate?.event_id) {
      return true;
    }
    const engine = globalThis.FinPilotRadarEngine;
    if (!engine?.buildRadarFingerprint) {
      return false;
    }
    const existingAt = Date.parse(existing?.detected_at);
    const candidateAt = Date.parse(candidate?.detected_at);
    if (!Number.isFinite(existingAt) || !Number.isFinite(candidateAt)) {
      return false;
    }
    const existingFingerprint = engine.buildRadarFingerprint(
      existing?.symbol,
      existing?.signal_type,
      existing?.triggered_rules
    );
    const candidateFingerprint = engine.buildRadarFingerprint(
      candidate?.symbol,
      candidate?.signal_type,
      candidate?.triggered_rules
    );
    const cooldownMs = Math.max(1, Number(state.radarSettings?.cooldownMinutes) || 15) * 60 * 1000;
    return existingFingerprint === candidateFingerprint
      && Math.abs(candidateAt - existingAt) < cooldownMs;
  }

  async function handleRadarAlert(alert) {
    const shouldEmail = Boolean(state.radarSettings?.emailEnabled)
      && (state.radarSettings?.emailMode === "immediate" || alert.severity === "strong");
    const storedAlert = { ...alert, email_status: shouldEmail ? "pending" : "local" };
    let inserted = false;
    try {
      const mutation = await insertRadarAlertHistory(storedAlert);
      inserted = mutation.inserted;
      syncRadarAlertHistory(mutation.history);
    } catch (error) {
      console.warn("[FinPilot] Could not persist Radar alert history", error);
      throw error;
    }
    if (!inserted) {
      return;
    }
    syncRadarUnreadCount();
    const ruleText = (alert.triggered_rules || []).map((rule) => rule.label).join(" · ");
    showToast(
      `${alert.severity === "strong" ? "Cảnh báo mạnh" : "Chú ý"}: ${alert.symbol}`,
      ruleText || "Biến động vượt ngưỡng Radar",
      6500
    );
    if (state.chatOpen && state.chatView === "alerts") {
      renderChatPanel();
    }
    if (!shouldEmail) {
      return;
    }
    try {
      const response = await sendRuntimeMessage({ type: "FINPILOT_ALERT_SEND", payload: alert }, 45000);
      if (response?.ok && response.result?.queued) {
        storedAlert.email_status = "queued";
        storedAlert.email_error = "";
      } else if (response?.ok && response.result?.sent) {
        storedAlert.email_status = "sent";
        storedAlert.email_error = "";
      } else if (response?.ok && response.result?.skipped) {
        storedAlert.email_status = "skipped";
        storedAlert.email_error = response.result.reason || "Không đủ điều kiện gửi mail";
      } else if (response?.ok && response.result?.pending) {
        storedAlert.email_status = "pending";
        storedAlert.email_error = "";
      } else {
        storedAlert.email_status = "failed";
        storedAlert.email_error = response?.error || "Không gửi được email";
      }
    } catch (error) {
      storedAlert.email_status = "failed";
      storedAlert.email_error = error?.message || "Không gửi được email";
    }
    try {
      const mutation = await patchRadarAlertEmailStatus(
        storedAlert.event_id,
        storedAlert.email_status,
        storedAlert.email_error || ""
      );
      syncRadarAlertHistory(mutation.history);
    } catch (error) {
      const currentAlert = (state.radarAlerts || []).find((item) => item.event_id === storedAlert.event_id);
      if (currentAlert) {
        currentAlert.email_status = storedAlert.email_status;
        currentAlert.email_error = storedAlert.email_error || "";
      }
      console.warn("[FinPilot] Could not persist Radar email status", error);
    }
    if (state.chatOpen && state.chatView === "alerts") {
      renderChatPanel();
    }
  }

  async function toggleRadarEnabled() {
    const previousSettings = state.radarSettings;
    state.radarSettings = globalThis.FinPilotRadarEngine.normalizeSettings({
      ...state.radarSettings,
      enabled: !state.radarSettings?.enabled
    });
    try {
      await persistRadarSettings();
      startRadarMonitoring();
      state.radarMailStatus = state.radarSettings.enabled ? "Radar đã bật" : "Radar đã tắt";
    } catch (error) {
      state.radarSettings = previousSettings;
      startRadarMonitoring();
      state.radarMailStatus = "Không lưu được trạng thái Radar";
    }
    renderChatPanel();
  }

  function renderChatMessage(message) {
    const role = message.role === "user" ? "user" : "assistant";
    const meta = message.meta ? `<div class="fp-chat-meta">${escapeHtml(message.meta)}</div>` : "";
    const canCopy = role === "assistant" && message.copyReady && sanitizeChatDisplayText(message.text).trim().length > 0;
    const canShowEvidence = role === "assistant"
      && message.copyReady
      && Boolean(message.evidence)
      && hasExperienceCapability("rawEvidence");
    const showingEvidence = canShowEvidence && Boolean(message.showEvidence);
    const copyButton = canCopy
      ? `<button class="fp-chat-copy" type="button" data-message-id="${message.id}" title="Sao chép" aria-label="Sao chép câu trả lời">${copyIconHtml()}</button>`
      : "";
    let evidenceButton = canShowEvidence
      ? `<button class="fp-chat-evidence${showingEvidence ? " fp-active" : ""}" type="button" data-message-id="${message.id}" title="${showingEvidence ? "Quay lại câu trả lời" : "Xem dữ liệu đầu vào"}" aria-label="Xem dữ liệu đầu vào">${evidenceIconHtml()}</button>`
      : "";
    if (canShowEvidence) {
      evidenceButton = `<button class="fp-chat-evidence${showingEvidence ? " fp-active" : ""}" type="button" data-message-id="${message.id}" title="Vì sao AI kết luận vậy?" aria-label="Vì sao AI kết luận vậy?">${evidenceIconHtml()}<span>Vì sao?</span></button>`;
    }
    const sourceChips = renderMessageSourceChips(message);
    const body = showingEvidence
      ? renderEvidenceHtml(message.evidence)
      : `<span>${formatChatText(message.text)}</span>`;
    return `
      <div class="fp-chat-message fp-chat-${role}">
        ${role === "assistant" ? `<span class="fp-chat-avatar" aria-hidden="true">✦</span>` : ""}
        ${body}
        ${sourceChips}
        ${copyButton || evidenceButton ? `<div class="fp-chat-actions">${copyButton}${evidenceButton}</div>` : ""}
        ${meta}
      </div>
    `;
  }

  function renderChatToolsHtml() {
    const mode = state.chatMode === "advanced" ? "advanced" : "f0";
    return `
      <div class="fp-chat-mode-inline">
        <div class="fp-chat-mode-group" aria-label="Chế độ trả lời">
          <button class="fp-chat-mode${mode === "f0" ? " fp-active" : ""}" type="button" data-mode="f0">F0</button>
          <button class="fp-chat-mode${mode === "advanced" ? " fp-active" : ""}" type="button" data-mode="advanced">Pro</button>
        </div>
      </div>
    `;
  }

  function renderExperienceModeMatrixHtml() {
    const activeMode = normalizeExperienceMode(state.chatMode);
    const modes = [
      {
        key: "f0",
        features: "Thuật ngữ · một nến · quét bảng · Radar · theo dõi setup"
      },
      {
        key: "advanced",
        features: "Cụm/khoảng nến · ba kịch bản · evidence · Setup Analytics"
      }
    ];
    return `
      <div class="fp-mode-matrix" aria-label="So sánh chế độ F0 và Pro">
        ${modes.map(({ key, features }) => {
          const config = getExperienceModeCapabilities(key);
          return `
            <article class="fp-mode-card${activeMode === key ? " fp-active" : ""}">
              <div><strong>${escapeHtml(config.label)}</strong><span>${activeMode === key ? "Đang dùng" : ""}</span></div>
              <p>${escapeHtml(config.description)}</p>
              <small>${escapeHtml(features)}</small>
            </article>
          `;
        }).join("")}
      </div>
    `;
  }

  function renderProFeatureGateHtml(title, description) {
    return `
      <section class="fp-pro-feature-gate" aria-label="Tính năng Pro">
        <div><span>PRO</span><strong>${escapeHtml(title)}</strong></div>
        <p>${escapeHtml(description)}</p>
        <button class="fp-chat-mode" type="button" data-mode="advanced">Chuyển sang Pro</button>
      </section>
    `;
  }

  function renderHistoryToggleHtml() {
    const count = (state.analysisHistory || []).length;
    if (!count) {
      return "";
    }
    return `<button class="fp-chat-history-toggle${state.historyOpen ? " fp-active" : ""}" type="button">Lịch sử</button>`;
  }

  function renderMessageSourceChips(message) {
    const evidence = message?.evidence;
    if (!evidence || message.showEvidence) {
      return "";
    }
    const input = evidence.model_input || {};
    const chips = [];
    const schema = String(input.schema_version || "");
    const isWatchlistScan = schema.includes("watchlist") || String(evidence.type || "").includes("watchlist");
    const source = String(evidence.source || "").toLowerCase();
    if (source.includes("tradingview") || source.includes("ssi chart history")) {
      chips.push("Chart OHLCV");
    }
    if (isSnapshotEvidence(evidence)) {
      chips.push("Bảng điện hiện tại");
    }
    if (isWatchlistScan) {
      chips.push("Quét bảng");
    } else if (input.schema_version || input.selected_candle || input.selected_cluster || input.recent_window) {
      chips.push("OHLCV");
    }
    if ((evidence.news_coverage?.available_items || 0) > 0) {
      chips.push("Tin tức");
    }
    const usesAi = isAiEvidence(evidence);
    if (evidence.ai_cache) {
      chips.push("AI cache");
    } else if (message.copyReady && !isWatchlistScan && usesAi) {
      chips.push("AI");
    } else if (message.copyReady && !isWatchlistScan) {
      chips.push("Phân tích local");
    }
    if (evidence.confidence?.label) {
      chips.push(formatConfidenceChip(evidence));
    }
    if (!chips.length) {
      return "";
    }
    return `<div class="fp-source-chips">${chips.slice(0, 5).map((chip) => `<span>${escapeHtml(chip)}</span>`).join("")}</div>`;
  }

  function formatConfidenceChip(evidence) {
    const label = evidence?.confidence?.label || "";
    if (isSnapshotEvidence(evidence)) {
      return `Dữ liệu ${label}: snapshot`;
    }
    return `Dữ liệu ${label}`;
  }

  function renderAnalysisHistoryHtml() {
    const items = state.analysisHistory || [];
    if (!items.length || !state.historyOpen) {
      return "";
    }

    return `
      <div class="fp-chat-history">
        <div class="fp-chat-history-list">
          ${items.slice(0, 5).map((item) => `
            <button class="fp-chat-history-item" type="button" data-history-id="${escapeHtml(item.id)}">
              <span class="fp-history-dot" aria-hidden="true"></span>
              <span class="fp-history-body">
                <strong>${escapeHtml(item.title || "Phân tích")}</strong>
                <span>${escapeHtml(item.subtitle || "")}</span>
                <em>${escapeHtml(buildHistoryPreview(item))}</em>
              </span>
            </button>
          `).join("")}
        </div>
      </div>
    `;
  }

  function formatChatText(text) {
    return renderGlossaryHtml(sanitizeChatDisplayText(text)).replace(/\n/g, "<br>");
  }

  function renderPredictionCardsHtml(evidence) {
    const input = evidence?.model_input || {};
    if (input.schema_version !== "finpilot-chat-prediction-v1") {
      return "";
    }
    const scenarios = input.prediction_context?.scenarios || {};
    const cards = [
      {
        key: "base",
        label: "Cơ sở",
        title: scenarios.base_case?.label || "Chờ xác nhận",
        body: scenarios.base_case?.watch || scenarios.base_case?.reason || "",
        tone: "neutral",
        featured: true
      },
      {
        key: "bull",
        label: "Tích cực",
        title: scenarios.bull_case?.label || "Vượt cản",
        body: scenarios.bull_case?.trigger || "",
        tone: "bull"
      },
      {
        key: "bear",
        label: "Rủi ro",
        title: scenarios.bear_case?.label || "Thủng hỗ trợ",
        body: scenarios.bear_case?.trigger || "",
        tone: "bear"
      }
    ];

    const levels = [
      ["HT", input.computed_context?.nearest_support],
      ["KC", input.computed_context?.nearest_resistance],
      ["RSI", input.computed_context?.rsi14]
    ]
      .filter(([, value]) => value !== null && value !== undefined && value !== "")
      .map(([label, value]) => `${label} ${label === "RSI" ? formatIndicator(value) : formatPrice(value)}`)
      .join(" · ");

    return `
      <div class="fp-prediction-cards" aria-label="Kịch bản dự đoán">
        <div class="fp-prediction-head">
          <span>Kịch bản</span>
          <em>ngắn hạn</em>
        </div>
        <div class="fp-prediction-grid">
          ${cards.map((card) => `
            <div class="fp-prediction-card fp-${card.tone}${card.featured ? " fp-featured" : ""}">
              <div class="fp-prediction-label">${escapeHtml(card.label)}</div>
              <strong>${escapeHtml(card.title)}</strong>
              <p>${escapeHtml(card.body || "Theo dõi thêm giá và khối lượng.")}</p>
            </div>
          `).join("")}
        </div>
        ${levels ? `<div class="fp-prediction-levels">${escapeHtml(levels)}</div>` : ""}
      </div>
    `;
  }

  function renderGlossaryHtml(text) {
    const source = String(text || "");
    const matcher = buildGlossaryMatcher();
    if (!matcher) {
      return escapeHtml(source);
    }

    let cursor = 0;
    let html = "";
    let match;
    while ((match = matcher.exec(source)) !== null) {
      if (match.index > cursor) {
        html += escapeHtml(source.slice(cursor, match.index));
      }
      const entry = findGlossaryEntry(match[0]);
      if (entry) {
        html += `<span class="fp-glossary-term" data-term="${escapeHtml(entry.term)}">${escapeHtml(match[0])}</span>`;
      } else {
        html += escapeHtml(match[0]);
      }
      cursor = match.index + match[0].length;
    }

    if (cursor < source.length) {
      html += escapeHtml(source.slice(cursor));
    }
    return html;
  }

  function sanitizeChatDisplayText(text) {
    return fixRsiDisplayContradictions(String(text || ""))
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*\n]+)\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/^\s*[-*]\s+/gm, "")
      .replace(/[*_]{2,}/g, "")
      .replace(/\*/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trimStart();
  }

  function fixRsiDisplayContradictions(text) {
    return String(text || "")
      .replace(/RSI\s*(?:chỉ|ở mức|=|là)?\s*(2\d(?:[.,]\d+)?|30(?:[.,]0+)?)\s*([^.!?\n]{0,100})quá nóng/gi, (_match, rsi, middle) => {
        return `RSI ${rsi} ${String(middle || "").trimStart()}quá bán`;
      })
      .replace(/RSI\s*(?:chỉ|ở mức|=|là)?\s*(1\d(?:[.,]\d+)?|[0-9](?:[.,]\d+)?)\s*([^.!?\n]{0,100})quá nóng/gi, (_match, rsi, middle) => {
        return `RSI ${rsi} ${String(middle || "").trimStart()}quá bán`;
      });
  }

  function copyIconHtml(copied = false) {
    return copied
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1"/></svg>';
  }

  function settingsIconHtml() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.5 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.5a1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.5 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.14.37.36.7.64.96.3.27.7.42 1.1.44H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15Z"/></svg>';
  }

  function refreshIconHtml() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.34 5.66"/><path d="M20 4v7h-7"/></svg>';
  }

  function scanIconHtml() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10M12 7v10"/></svg>';
  }

  function eyeIconHtml() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.1 12a10.5 10.5 0 0 1 19.8 0 10.5 10.5 0 0 1-19.8 0Z"/><circle cx="12" cy="12" r="3"/></svg>';
  }

  function evidenceIconHtml() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>';
  }

  function markCopyButtonDone(button) {
    button.classList.add("fp-copied");
    button.innerHTML = copyIconHtml(true);
    window.setTimeout(() => {
      button.classList.remove("fp-copied");
      button.innerHTML = copyIconHtml(false);
    }, 1100);
  }

  async function copyChatMessage(button) {
    const id = Number(button?.dataset?.messageId);
    const message = state.chatMessages.find((item) => item.id === id);
    const text = hasExperienceCapability("rawEvidence") && message?.showEvidence && message?.evidence
      ? formatEvidencePayload(message.evidence)
      : sanitizeChatDisplayText(message?.text || "").trim();
    if (!text) {
      return;
    }

    try {
      await navigator.clipboard.writeText(text);
      markCopyButtonDone(button);
    } catch (error) {
      console.warn("[FinPilot] Copy failed", error);
    }
  }

  function toggleChatEvidence(button) {
    if (!hasExperienceCapability("rawEvidence")) {
      showToast("Evidence chi tiết thuộc Pro", "F0 vẫn hiển thị nguồn dữ liệu tóm tắt dưới câu trả lời.");
      return;
    }
    const id = Number(button?.dataset?.messageId);
    const message = state.chatMessages.find((item) => item.id === id);
    if (!message?.evidence) {
      return;
    }
    message.showEvidence = !message.showEvidence;
    renderChatPanel();
  }

  function openEvidenceLink(link) {
    const url = link?.dataset?.url;
    if (!url) {
      return;
    }
    try {
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      console.warn("[FinPilot] Could not open evidence link", error);
    }
  }

  function renderEvidenceHtml(evidence) {
    const sources = Array.isArray(evidence?.news_sources) ? evidence.news_sources : [];
    const usesAi = isAiEvidence(evidence);
    const newsHeading = usesAi ? "Nguồn tin tức đã đưa vào AI" : "Nguồn tin tức dùng trong phân tích";
    const emptyNewsText = isSnapshotEvidence(evidence)
      ? "Ảnh chụp bảng điện hiện tại không dùng tin tức để xếp hạng nhanh."
      : "Không có tin đủ điều kiện trước thời điểm phân tích trong payload này.";
    const sourceHtml = sources.length > 0
      ? `
        <div class="fp-evidence-news">
          <div class="fp-evidence-label">${escapeHtml(newsHeading)}</div>
          ${sources.map((item) => `
            <button class="fp-evidence-link" type="button" data-url="${escapeHtml(item.source_url || "")}" title="Mở bài báo">
              <span>${escapeHtml(item.source_name || "Nguồn")}</span>
              <strong>${escapeHtml(item.title || "Bài báo")}</strong>
              <small>${escapeHtml(item.published_at || "")} · ${escapeHtml(item.relevance || "")}</small>
            </button>
          `).join("")}
        </div>
      `
      : `
        <div class="fp-evidence-news">
          <div class="fp-evidence-label">Nguồn tin tức</div>
          <p>${escapeHtml(emptyNewsText)}</p>
        </div>
      `;

    return `
      <div class="fp-chat-evidence-panel">
        ${renderEvidenceAttributionHtml(evidence)}
        ${renderPredictionCardsHtml(evidence)}
        ${sourceHtml}
        ${renderEvidenceSummaryHtml(evidence)}
      </div>
    `;
  }

  function renderEvidenceAttributionHtml(evidence) {
    const confidence = evidence?.confidence || {};
    const sourceLabel = formatEvidenceSourceLabel(evidence);
    const reason = confidence.human_reason || buildEvidenceHumanReason(evidence);
    return `
      <div class="fp-evidence-attribution">
        <div>
          <span>Nguồn chính</span>
          <strong>${escapeHtml(sourceLabel)}</strong>
        </div>
        <div>
          <span>Mức dữ liệu</span>
          <strong>${escapeHtml(formatConfidenceLabel(confidence))}</strong>
        </div>
        ${reason ? `<p>${escapeHtml(reason)}</p>` : ""}
      </div>
    `;
  }

  function buildEvidenceHumanReason(evidence) {
    const input = evidence?.model_input || {};
    const isSnapshot = isSnapshotEvidence(evidence);
    if (isSnapshot) {
      return "Đây là ảnh chụp bảng điện tại thời điểm quét, phù hợp để sàng lọc nhanh nhưng chưa thay thế OHLCV chart.";
    }
    if (input.selected_candle || input.selected_cluster || input.recent_window) {
      return "Có OHLCV từ chart nên phân tích bám sát cây nến/cụm nến hơn.";
    }
    return "";
  }

  function formatConfidenceLabel(confidence) {
    return confidence?.label || "--";
  }

  function renderEvidenceSummaryHtml(evidence) {
    const input = evidence?.model_input || {};
    const selected = input.selected_candle || input.selected_cluster?.end_candle || {};
    const computed = input.computed_context || {};
    const history = input.history_context || {};
    const scanContext = input.scan_context || {};
    const battle = input.battle_context || {};
    const localCount = Array.isArray(input.local_window)
      ? input.local_window.length
      : Array.isArray(input.selected_cluster?.bars)
        ? input.selected_cluster.bars.length
        : Array.isArray(input.recent_window?.bars)
          ? input.recent_window.bars.length
          : 0;
    const historyCount = Array.isArray(history.bars) ? history.bars.length : 0;
    const levelAlert = buildLevelAlertText(computed);
    const rows = [
      ["Mức dữ liệu", evidence?.confidence?.label || ""],
      ["Mã", input.symbol || selected.symbol],
      ["Khung", input.timeframe || selected.timeframe],
      ["Nến/cụm", selected.timestamp || input.selected_cluster?.from || input.date_context?.matched_date],
      ["OHLCV", selected.open !== undefined
        ? `O ${formatPrice(selected.open)} / H ${formatPrice(selected.high)} / L ${formatPrice(selected.low)} / C ${formatPrice(selected.close)} / KL ${formatCompactNumber(selected.volume)}`
        : ""],
      ["Bối cảnh", `${localCount || "--"} nến chi tiết · ${historyCount || computed.lookback_bars || "--"} nến nền`],
      ["Thế trận", battle.label ? `${battle.label} · cường độ ${battle.intensity_label || battle.intensity || "--"}` : ""],
      ["Quan sát", battle.observation || ""],
      ["Xác nhận", battle.confirmation?.label || ""],
      ["Bác bỏ", battle.invalidation?.label || ""],
      ["Xu hướng", computed.trend_label || history.summary?.trend_label],
      ["MA/RSI", [
        computed.ma20 !== undefined ? `MA20 ${formatPrice(computed.ma20)}` : null,
        computed.ma50 !== undefined ? `MA50 ${formatPrice(computed.ma50)}` : null,
        computed.rsi14 !== undefined ? `RSI ${formatIndicator(computed.rsi14)}` : null
      ].filter(Boolean).join(" · ")],
      ["Hỗ trợ/kháng cự", [
        computed.nearest_support !== undefined ? `HT ${formatPrice(computed.nearest_support)}` : null,
        computed.nearest_resistance !== undefined ? `KC ${formatPrice(computed.nearest_resistance)}` : null
      ].filter(Boolean).join(" · ")],
      ["News", `${evidence?.news_coverage?.available_items || 0} tin đủ điều kiện`],
      ["Chất lượng quét", scanContext.quality ? `${formatScanQualityLabel(scanContext.quality)} · ${scanContext.source || "--"}` : ""],
      ["Nguồn", formatEvidenceSourceLabel(evidence)]
    ].filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== "");
    if (levelAlert) {
      rows.splice(Math.max(0, rows.length - 2), 0, ["Cảnh báo", levelAlert]);
    }

    return `
      <div class="fp-evidence-summary">
        <div class="fp-evidence-label">${isAiEvidence(evidence) ? "Yếu tố AI đã dùng" : "Dữ liệu dùng để phân tích"}</div>
        ${rows.map(([label, value]) => `
          <div class="fp-evidence-row">
            <span>${escapeHtml(label)}</span>
            <strong>${escapeHtml(String(value))}</strong>
          </div>
        `).join("")}
      </div>
    `;
  }

  function formatScanQualityLabel(quality) {
    if (quality === "good") {
      return "Tốt";
    }
    if (quality === "partial") {
      return "Một phần";
    }
    if (quality === "low") {
      return "Thấp";
    }
    return String(quality || "--");
  }

  function formatEvidenceSourceLabel(evidence) {
    const source = String(evidence?.source || "").trim();
    const lower = source.toLowerCase();
    if (lower.includes("ssi chart history")) {
      return "SSI chart history API (OHLCV)";
    }
    if (isSnapshotEvidence(evidence)) {
      return "Bảng điện hiện tại (ảnh chụp DOM)";
    }
    if (lower.includes("tradingview")) {
      return "TradingView chart memory (OHLCV)";
    }
    if (lower.includes("mock")) {
      return "Dữ liệu demo đóng băng";
    }
    return source || "--";
  }

  function isAiEvidence(evidence) {
    const type = String(evidence?.type || "");
    return Boolean(evidence?.ai_cache) || type.startsWith("ai_");
  }

  function isSnapshotEvidence(evidence) {
    const type = String(evidence?.type || "").toLowerCase();
    const source = String(evidence?.source || "").toLowerCase();
    return type.includes("watchlist")
      || type.includes("live_market")
      || source.includes("ssi dom")
      || source.includes("board row")
      || source.includes("bảng điện");
  }

  function formatEvidencePayload(evidence) {
    try {
      return JSON.stringify(evidence, null, 2);
    } catch (error) {
      return String(evidence || "");
    }
  }

  async function copyCurrentWidget(button) {
    const widget = button?.closest(".fp-widget");
    if (!widget) {
      return;
    }

    const parts = [
      widget.querySelector(".fp-widget-symbol")?.textContent,
      widget.querySelector(".fp-widget-time")?.textContent,
      widget.querySelector(".fp-widget-title")?.textContent,
      widget.querySelector(".fp-widget-reason")?.textContent,
      widget.querySelector(".fp-context-line")?.textContent,
      widget.querySelector(".fp-market-line")?.textContent,
      widget.querySelector(".fp-ai-action")?.textContent,
      widget.querySelector(".fp-widget-footer")?.textContent
    ]
      .map((part) => sanitizeChatDisplayText(part || "").trim())
      .filter(Boolean);

    try {
      await navigator.clipboard.writeText(parts.join("\n"));
      markCopyButtonDone(button);
    } catch (error) {
      console.warn("[FinPilot] Widget copy failed", error);
    }
  }

  function buildGlossaryMatcher() {
    const aliases = GLOSSARY_ENTRIES
      .flatMap((entry) => [entry.term, ...(entry.aliases || [])])
      .map((alias) => String(alias || "").trim())
      .filter((alias) => alias.length >= 3 || /^[A-Z0-9]{3,}$/.test(alias))
      .sort((a, b) => b.length - a.length);

    if (aliases.length === 0) {
      return null;
    }

    return new RegExp(`(${aliases.map(escapeRegExp).join("|")})`, "gi");
  }

  function findGlossaryEntry(value) {
    const folded = foldText(value);
    if (!folded) {
      return null;
    }

    return GLOSSARY_ENTRIES.find((entry) => {
      const aliases = [entry.term, ...(entry.aliases || [])].map(foldText);
      return aliases.includes(folded) || aliases.some((alias) => alias.length >= 4 && folded.includes(alias));
    }) || null;
  }

  function appendGlossaryText(container, text) {
    const source = String(text || "");
    const matcher = buildGlossaryMatcher();
    if (!matcher) {
      container.appendChild(document.createTextNode(source));
      return;
    }

    let cursor = 0;
    let match;
    while ((match = matcher.exec(source)) !== null) {
      if (match.index > cursor) {
        container.appendChild(document.createTextNode(source.slice(cursor, match.index)));
      }
      const entry = findGlossaryEntry(match[0]);
      if (entry) {
        const term = document.createElement("span");
        term.className = "fp-glossary-term";
        term.dataset.term = entry.term;
        term.textContent = match[0];
        container.appendChild(term);
      } else {
        container.appendChild(document.createTextNode(match[0]));
      }
      cursor = match.index + match[0].length;
    }

    if (cursor < source.length) {
      container.appendChild(document.createTextNode(source.slice(cursor)));
    }
  }

  function handleFinPilotTextSelection(event) {
    window.setTimeout(() => {
      const root = getRoot();
      const target = event.target instanceof Element ? event.target : null;
      if (!root || !target || !root.contains(target)) {
        hideLookupButton();
        return;
      }
      if (target.closest(".fp-chat-input, .fp-lookup-button, .fp-glossary-popover")) {
        return;
      }

      const selection = window.getSelection();
      const selectedText = String(selection?.toString() || "").replace(/\s+/g, " ").trim();
      if (!selection || selectedText.length < 2 || selectedText.length > 90 || selection.rangeCount === 0) {
        hideLookupButton();
        return;
      }

      const anchorElement = selection.anchorNode?.nodeType === Node.ELEMENT_NODE
        ? selection.anchorNode
        : selection.anchorNode?.parentElement;
      const focusElement = selection.focusNode?.nodeType === Node.ELEMENT_NODE
        ? selection.focusNode
        : selection.focusNode?.parentElement;
      if (!anchorElement || !focusElement || !root.contains(anchorElement) || !root.contains(focusElement)) {
        hideLookupButton();
        return;
      }

      const rect = selection.getRangeAt(0).getBoundingClientRect();
      state.lookupSelection = { text: selectedText, rect };
      showLookupButton(rect);
    }, 0);
  }

  function showLookupButton(rect) {
    const button = getRoot()?.querySelector(".fp-lookup-button");
    if (!button || !rect) {
      return;
    }

    const left = Math.min(window.innerWidth - 92, Math.max(10, rect.left + rect.width / 2 - 40));
    const top = Math.min(window.innerHeight - 42, Math.max(10, rect.top - 38));
    button.style.left = `${Math.round(left)}px`;
    button.style.top = `${Math.round(top)}px`;
    button.classList.remove("fp-hidden");
  }

  function hideLookupButton() {
    getRoot()?.querySelector(".fp-lookup-button")?.classList.add("fp-hidden");
  }

  async function handleLookupSelection() {
    const selected = state.lookupSelection;
    const text = String(selected?.text || "").trim();
    if (!text) {
      return;
    }

    hideLookupButton();
    const entry = findGlossaryEntry(text);
    if (entry) {
      showGlossaryPopover(renderGlossaryEntryHtml(entry, text, "Từ điển FinPilot"), selected.rect);
      return;
    }

    showGlossaryPopover(renderGlossaryLoadingHtml(text), selected.rect);
    const answer = await askAiForLookup(text);
    showGlossaryPopover(renderGlossaryAiHtml(text, answer), selected.rect);
  }

  function showGlossaryForTerm(term, event) {
    const entry = findGlossaryEntry(term);
    if (!entry) {
      return;
    }
    showGlossaryPopover(renderGlossaryEntryHtml(entry, term, "Từ điển FinPilot"), {
      left: event.clientX,
      top: event.clientY,
      width: 1,
      height: 1
    });
  }

  function renderGlossaryEntryHtml(entry, selectedText, source) {
    return `
      <div class="fp-glossary-head">
        <strong>${escapeHtml(entry.term)}</strong>
        <button class="fp-glossary-close" type="button" aria-label="Đóng">×</button>
      </div>
      <div class="fp-glossary-source">${escapeHtml(source)}${selectedText && foldText(selectedText) !== foldText(entry.term) ? ` · "${escapeHtml(selectedText)}"` : ""}</div>
      <p>${escapeHtml(entry.meaning)}</p>
      <p><b>Ví dụ:</b> ${escapeHtml(entry.example)}</p>
      <p><b>Cần nhìn:</b> ${escapeHtml(entry.watch)}</p>
    `;
  }

  function renderGlossaryLoadingHtml(text) {
    const modeLabel = getExperienceModeCapabilities().label;
    return `
      <div class="fp-glossary-head">
        <strong>${escapeHtml(text)}</strong>
        <button class="fp-glossary-close" type="button" aria-label="Đóng">×</button>
      </div>
      <div class="fp-glossary-source">AI đang tra nghĩa · ${escapeHtml(modeLabel)}</div>
      <p>Đang giải thích cụm này theo mức chi tiết của chế độ ${escapeHtml(modeLabel)}...</p>
    `;
  }

  function renderGlossaryAiHtml(text, answer) {
    return `
      <div class="fp-glossary-head">
        <strong>${escapeHtml(text)}</strong>
        <button class="fp-glossary-close" type="button" aria-label="Đóng">×</button>
      </div>
      <div class="fp-glossary-source">AI tra nghĩa theo ngữ cảnh</div>
      <p>${escapeHtml(answer || "Mình chưa giải thích được cụm này. Bạn thử chọn ngắn hơn một chút nhé.")}</p>
    `;
  }

  function showGlossaryPopover(html, rect) {
    const popover = getRoot()?.querySelector(".fp-glossary-popover");
    if (!popover) {
      return;
    }

    popover.innerHTML = html;
    popover.classList.remove("fp-hidden");
    const width = 292;
    const left = Math.min(window.innerWidth - width - 12, Math.max(12, rect?.left || 20));
    const top = Math.min(window.innerHeight - 190, Math.max(12, (rect?.top || 20) + (rect?.height || 0) + 10));
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  function hideGlossaryPopover() {
    getRoot()?.querySelector(".fp-glossary-popover")?.classList.add("fp-hidden");
  }

  async function askAiForLookup(text) {
    try {
      const response = await sendRuntimeMessage({
        type: "FINPILOT_CHAT",
        mode: "lookup",
        payload: {
          question: `Giải thích thuật ngữ/cụm từ "${text}" theo chế độ ${getExperienceModeCapabilities().label}.`,
          selected_text: text,
          current_symbol: state.activeSymbol,
          current_timeframe: inferCurrentTimeframe(),
          conversation_context: buildConversationContextForAi()
        },
        cacheKey: ["lookup", text, state.activeSymbol || ""].join("|")
      });
      return response?.ok && response.result?.answer ? response.result.answer : null;
    } catch (error) {
      console.warn("[FinPilot] AI lookup failed", error);
      return null;
    }
  }

  function pushChatMessage(role, text, meta = "", options = {}) {
    const id = ++state.chatSeq;
    state.chatMessages.push({
      role,
      text,
      meta,
      id,
      copyReady: Boolean(options.copyReady),
      evidence: options.evidence || null,
      showEvidence: Boolean(options.showEvidence)
    });
    if (state.chatMessages.length > 24) {
      state.chatMessages = state.chatMessages.slice(-24);
    }
    return id;
  }

  function updateChatMessage(id, patch) {
    const message = state.chatMessages.find((item) => item.id === id);
    if (!message) {
      return;
    }
    Object.assign(message, patch);
    renderChatPanel();
  }

  function addAnalysisHistory(entry) {
    const item = {
      id: `history-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      title: entry.title || "Phân tích",
      subtitle: entry.subtitle || "",
      text: entry.text || "",
      evidence: entry.evidence || null,
      source: entry.source || "analysis"
    };
    state.analysisHistory = [item, ...(state.analysisHistory || [])].slice(0, 5);
    void saveStoredAnalysisHistory();
  }

  async function loadStoredAnalysisHistory() {
    try {
      const stored = await chrome.storage.local.get([HISTORY_STORAGE_KEY]);
      const items = Array.isArray(stored?.[HISTORY_STORAGE_KEY])
        ? stored[HISTORY_STORAGE_KEY]
        : [];
      state.analysisHistory = items
        .filter((item) => item && typeof item === "object")
        .slice(0, 5);
      renderChatPanel();
    } catch (error) {
      console.warn("[FinPilot] Could not load analysis history", error);
    }
  }

  async function saveStoredAnalysisHistory() {
    try {
      await chrome.storage.local.set({
        [HISTORY_STORAGE_KEY]: (state.analysisHistory || []).slice(0, 5)
      });
    } catch (error) {
      console.warn("[FinPilot] Could not save analysis history", error);
    }
  }

  function toggleAnalysisHistory() {
    switchChatView(state.chatView === "history" ? "chat" : "history");
  }

  function showAnalysisHistoryItem(button) {
    const id = button?.dataset?.historyId;
    const item = (state.analysisHistory || []).find((candidate) => candidate.id === id);
    if (!item) {
      return;
    }
    pushChatMessage("assistant", item.text, item.subtitle || "Lịch sử phân tích", {
      copyReady: true,
      evidence: item.evidence || null
    });
    state.historyOpen = false;
    state.chatView = "chat";
    renderChatPanel();
  }

  function saveAnswerToHistory(query, answer) {
    if (!answer?.text) {
      return;
    }
    if (answer.meta === "Giải thích thuật ngữ F0") {
      return;
    }
    const input = answer.evidence?.model_input || {};
    const type = inferHistoryType(input);
    const title = type === "Chat"
      ? buildHistoryQuestionTitle(query)
      : input.symbol
        ? `${input.symbol} · ${type}`
        : type;
    addAnalysisHistory({
      title,
      subtitle: answer.meta || "Phân tích AI",
      text: answer.text,
      evidence: answer.evidence || null,
      source: answer.evidence?.source || "chat"
    });
  }

  function inferHistoryType(input) {
    if (input.schema_version === "finpilot-chat-prediction-v1") {
      return "Dự đoán";
    }
    if (input.selected_cluster) {
      return "Cụm nến";
    }
    if (input.selected_candle) {
      return "Nến";
    }
    if (input.scan_context) {
      return "Quét bảng";
    }
    return "Chat";
  }

  function buildHistoryQuestionTitle(query) {
    const text = normalizeText(query || "");
    if (!text) {
      return "Hỏi nhanh";
    }
    return text.length > 44 ? `${text.slice(0, 44).trim()}...` : text;
  }

  function buildHistoryPreview(item) {
    const text = normalizeText(item?.text || "");
    if (!text) {
      return "Bấm để xem lại phân tích";
    }
    return text.length > 78 ? `${text.slice(0, 78).trim()}...` : text;
  }

  function appendChatMessageDelta(id, delta) {
    const message = state.chatMessages.find((item) => item.id === id);
    if (!message) {
      return;
    }
    message.text = `${message.text || ""}${delta}`;
    renderChatPanel();
  }

  function handleChatExample(button) {
    const query = button?.dataset?.query || "";
    state.chatOpen = true;
    renderChatPanel();
    const input = getRoot()?.querySelector(".fp-chat-input");
    if (input) {
      input.value = query;
      input.focus();
    }
  }

  async function handleChatSubmit() {
    if (state.chatPending) {
      return;
    }

    const input = getRoot()?.querySelector(".fp-chat-input");
    const query = String(input?.value || "").trim();
    if (!query) {
      return;
    }

    if (input) {
      input.value = "";
    }

    state.historyOpen = false;
    pushChatMessage("user", query);
    const assistantMessageId = pushChatMessage("assistant", "Đang chờ AI trả lời...", "AI đang suy nghĩ");
    state.chatPending = true;
    renderChatPanel();

    try {
      const answer = await answerChatQuery(query, {
        onStatus(text, meta) {
          updateChatMessage(assistantMessageId, {
            text,
            meta,
            copyReady: false
          });
        },
        onStreamStart() {
          updateChatMessage(assistantMessageId, { text: "", meta: "AI đang nhả chữ...", copyReady: false });
        },
        onDelta(delta) {
          appendChatMessageDelta(assistantMessageId, delta);
        }
      });
      updateChatMessage(assistantMessageId, {
        text: answer.text,
        meta: answer.meta || "",
        copyReady: true,
        evidence: answer.evidence || null,
        showEvidence: false
      });
      if (answer.memory) {
        updateChatMemory(answer.memory);
      }
      saveAnswerToHistory(query, answer);
    } catch (error) {
      updateChatMessage(assistantMessageId, {
        text: error?.message || "Mình chưa xử lý được câu hỏi này. Bạn thử viết rõ mã cổ phiếu và ngày nhé.",
        meta: "Không dùng dữ liệu đoán mò"
      });
    } finally {
      state.chatPending = false;
      renderChatPanel();
    }
  }

  function selectLiveMarketSource({ requestedSymbol, modalSymbol, modalHasDepth, scanSymbol }) {
    const normalizeSymbol = (value) => String(value || "").trim().toUpperCase();
    const requested = normalizeSymbol(requestedSymbol);
    if (!requested) {
      return "unavailable";
    }

    if (normalizeSymbol(modalSymbol) === requested && modalHasDepth === true) {
      return "modal";
    }
    if (normalizeSymbol(scanSymbol) === requested) {
      return "watchlist";
    }
    return "unavailable";
  }

  async function answerChatQuery(query, streamHooks = null) {
    syncActiveSymbolFromPage();
    const intent = parseChatIntent(query);

    if (intent.kind === "prediction" && !hasExperienceCapability("predictionScenarios")) {
      return buildModeRestrictionAnswer("predictionScenarios");
    }
    if (intent.kind === "historical_range" && !hasExperienceCapability("clusterAnalysis")) {
      return buildModeRestrictionAnswer("clusterAnalysis");
    }

    if (intent.kind === "live_market") {
      const requestedSymbol = normalizeTicker(intent.symbol || state.chatMemory.lastSymbol || state.activeSymbol);
      const liveContext = collectIboardContext(resolveDockHost()) || state.lastIboardContext || {};
      const modalSymbol = liveContext.symbol || liveContext.priceContext?.symbol;
      let liveSource = selectLiveMarketSource({
        requestedSymbol,
        modalSymbol,
        modalHasDepth: hasLiveMarketDepth(liveContext),
        scanSymbol: null
      });
      let scan = null;
      let row = null;

      if (liveSource !== "modal") {
        scan = await scanVisibleWatchlistV2();
        row = findWatchlistItemForSymbol(scan, requestedSymbol);
        liveSource = selectLiveMarketSource({
          requestedSymbol,
          modalSymbol,
          modalHasDepth: hasLiveMarketDepth(liveContext),
          scanSymbol: row?.symbol
        });
      }

      if (liveSource === "unavailable") {
        return {
          text: requestedSymbol
            ? `Mình chưa đọc được dữ liệu live đúng mã ${requestedSymbol} trên bảng điện hiện tại.`
            : "Mình chưa xác định được mã cần đọc dữ liệu live trên bảng điện hiện tại.",
          meta: "Không có dữ liệu live đúng mã"
        };
      }

      const usesModal = liveSource === "modal";
      const text = usesModal
        ? buildLiveMarketPressureAnswer(liveContext)
        : buildWatchlistRowInvestigationAnswer(row);
      const evidenceType = usesModal ? "live_market_dom_snapshot" : "watchlist_symbol_snapshot";
      const evidenceSource = usesModal ? "SSI DOM realtime snapshot" : "SSI board row snapshot";
      const memorySource = usesModal ? "ssi-dom" : "ssi-board-row";
      const evidencePayload = usesModal
        ? {
            symbol: requestedSymbol,
            captured_at: liveContext.capturedAt || new Date().toISOString(),
            price_context: liveContext.priceContext || {},
            order_book: liveContext.orderBook || {},
            tape: liveContext.tape || [],
            chart_context: liveContext.chartContext || {}
          }
        : {
            symbol: requestedSymbol,
            captured_at: scan?.captured_at || new Date().toISOString(),
            watchlist_row: row,
            scan_source: scan?.source,
            scan_item_count: scan?.item_count
          };

      return {
        text,
        meta: "Nguồn: bảng điện hiện tại",
        evidence: buildChatEvidence({
          type: evidenceType,
          source: evidenceSource,
          question: query,
          payload: evidencePayload
        }),
        memory: buildChatMemoryUpdate({
          query,
          answerText: text,
          symbol: requestedSymbol,
          timeframe: intent.timeframe,
          intent: "live_market",
          source: memorySource,
          payloadType: "live"
        })
      };
    }

    if (intent.kind === "prediction") {
      if (!intent.symbol) {
        return {
          text: "Bạn cho mình mã muốn dự đoán nhé. Ví dụ: “dự đoán ACB tuần tới” hoặc “kịch bản FPT sắp tới”.",
          meta: "Cần mã cổ phiếu"
        };
      }

      streamHooks?.onStatus?.("Đang đọc OHLCV và dựng ba kịch bản...", "Chuẩn bị dữ liệu");
      const predictionResult = await findPredictionContextForChat(intent);
      if (!predictionResult || !resultMatchesRequestedSymbol(predictionResult, intent)) {
        return {
          text: `Mình chưa có đủ dữ liệu ${intent.symbol} để dựng kịch bản dự đoán. Bạn mở đúng chart ${intent.symbol} hoặc hỏi mã có dữ liệu demo rồi thử lại nhé.`,
          meta: "Không có OHLCV đúng mã"
        };
      }

      streamHooks?.onStatus?.("Đang đối chiếu tin tức trước thời điểm phân tích...", "Kiểm tra nguồn tin");
      const enrichedPredictionResult = await enrichPredictionWithCafeFNews(predictionResult);
      if (!hasExperienceCapability("predictionScenarios")) {
        return buildModeRestrictionAnswer("predictionScenarios");
      }
      streamHooks?.onStatus?.("AI đang phân tích ba kịch bản...", "Đang chờ AI");
      const aiAnswer = await askAiForPrediction(query, enrichedPredictionResult, streamHooks);
      if (aiAnswer) {
        return {
          ...aiAnswer,
          memory: buildChatMemoryUpdateFromPrediction(query, aiAnswer.text, enrichedPredictionResult)
        };
      }

      const fallbackText = buildLocalPredictionAnswer(enrichedPredictionResult);
      return {
        text: fallbackText,
        meta: enrichedPredictionResult.meta,
        evidence: buildChatEvidence({
          type: "local_prediction_payload",
          source: enrichedPredictionResult.meta,
          question: query,
          payload: buildPredictionPayload(enrichedPredictionResult, query)
        }),
        memory: buildChatMemoryUpdateFromPrediction(query, fallbackText, enrichedPredictionResult)
      };
    }

    if (intent.kind === "historical_range") {
      if (!intent.symbol || !intent.range) {
        return {
          text: "Bạn cho mình đủ mã và khoảng thời gian nhé. Ví dụ: “phân tích FPT trong tháng 6/2026”.",
          meta: "Cần mã + khoảng thời gian"
        };
      }

      streamHooks?.onStatus?.("Đang đọc chuỗi OHLCV đúng khoảng thời gian...", "Chuẩn bị dữ liệu");
      const rangeResult = await findHistoricalRangeContextForChat(intent);
      if (!rangeResult || !resultMatchesRequestedSymbol(rangeResult, intent)) {
        return {
          text: [
            `Mình chưa gom được đủ nến ${intent.symbol} cho ${intent.range.label}.`,
            "Mình đã thử dữ liệu lịch sử SSI và chart memory nhưng chưa có OHLCV đủ tin cậy cho khoảng này."
          ].join(" "),
          meta: "Không có OHLCV theo khoảng"
        };
      }

      streamHooks?.onStatus?.("Đang lọc tin tức không vượt quá ngày cuối cụm...", "Kiểm tra nguồn tin");
      const enrichedRangeResult = await enrichHistoricalRangeWithCafeFNews(rangeResult, intent);
      if (!hasExperienceCapability("clusterAnalysis")) {
        return buildModeRestrictionAnswer("clusterAnalysis");
      }
      streamHooks?.onStatus?.("AI đang so sánh cụm nến với bối cảnh...", "Đang chờ AI");
      const aiAnswer = await askAiForChatCluster(query, enrichedRangeResult, streamHooks);
      if (aiAnswer) {
        return {
          ...aiAnswer,
          memory: buildChatMemoryUpdateFromCluster(query, aiAnswer.text, enrichedRangeResult)
        };
      }

      const fallbackText = buildLocalClusterAnswer(enrichedRangeResult);
      return {
        text: fallbackText,
        meta: enrichedRangeResult.meta,
        evidence: buildChatEvidence({
          type: "local_range_payload",
          source: enrichedRangeResult.meta,
          question: query,
          payload: buildClusterDeepDivePayload(enrichedRangeResult, query)
        }),
        memory: buildChatMemoryUpdateFromCluster(query, fallbackText, enrichedRangeResult)
      };
    }

    if (intent.kind === "historical_candle") {
      if (!intent.symbol || !intent.dateKey) {
        return {
          text: "Bạn cho mình đủ mã và ngày nhé. Ví dụ: “Tại sao ngày 12/5/2025 nến FPT giảm?”.",
          meta: "Cần mã + ngày"
        };
      }

      streamHooks?.onStatus?.("Đang đọc OHLCV của phiên được hỏi...", "Chuẩn bị dữ liệu");
      const contextResult = await findHistoricalContextForChat(intent);
      if (!contextResult || !resultMatchesRequestedSymbol(contextResult, intent)) {
        return {
          text: [
            `Mình chưa đọc được nến ${intent.symbol} ngày ${formatDateKeyVi(intent.dateKey)} từ dữ liệu lịch sử SSI hoặc chart memory.`,
            "Ngày đó có thể không phải phiên giao dịch hoặc nguồn đang tạm thiếu dữ liệu. Mình sẽ không lấy khớp lệnh hiện tại để giải thích nến quá khứ."
          ].join(" "),
          meta: "Không có OHLCV lịch sử trong cache chart"
        };
      }

      streamHooks?.onStatus?.("Đang lọc tin tức xuất hiện trước cây nến...", "Kiểm tra nguồn tin");
      const enrichedContextResult = await enrichHistoricalContextWithCafeFNews(contextResult, intent);
      streamHooks?.onStatus?.("AI đang phân tích cây nến và bối cảnh...", "Đang chờ AI");
      const aiAnswer = await askAiForChatCandle(query, enrichedContextResult, streamHooks);
      if (aiAnswer) {
        return {
          ...aiAnswer,
          memory: buildChatMemoryUpdateFromContext(query, aiAnswer.text, enrichedContextResult, "historical_candle")
        };
      }

      const fallbackText = buildLocalHistoricalAnswer(enrichedContextResult);
      return {
        text: fallbackText,
        meta: enrichedContextResult.meta,
        evidence: buildChatEvidence({
          type: "local_historical_candle_payload",
          source: enrichedContextResult.meta,
          question: query,
          payload: buildDeepDivePayload(enrichedContextResult, query)
        }),
        memory: buildChatMemoryUpdateFromContext(query, fallbackText, enrichedContextResult, "historical_candle")
      };
    }

    const glossary = buildGlossaryAnswer(query);
    if (glossary) {
      return {
        text: glossary,
        meta: "Giải thích thuật ngữ F0",
        memory: buildChatMemoryUpdate({
          query,
          answerText: glossary,
          symbol: state.chatMemory.lastSymbol,
          dateKey: state.chatMemory.lastDateKey,
          timeframe: state.chatMemory.lastTimeframe,
          intent: "glossary",
          source: "chat",
          payloadType: "general"
        })
      };
    }

    const localConversation = buildLocalConversationAnswer(query);
    if (localConversation) {
      return {
        text: localConversation,
        meta: "Trợ lý FinPilot",
        memory: buildChatMemoryUpdate({
          query,
          answerText: localConversation,
          symbol: state.chatMemory.lastSymbol,
          dateKey: state.chatMemory.lastDateKey,
          timeframe: state.chatMemory.lastTimeframe,
          intent: "conversation",
          source: "chat",
          payloadType: "general"
        })
      };
    }

    const aiGeneral = await askAiForGeneralChat(query, streamHooks);
    if (aiGeneral) {
      return {
        ...aiGeneral,
        memory: buildChatMemoryUpdate({
          query,
          answerText: aiGeneral.text,
          symbol: state.chatMemory.lastSymbol,
          dateKey: state.chatMemory.lastDateKey,
          timeframe: state.chatMemory.lastTimeframe,
          intent: "general_education",
          source: "chat",
          payloadType: "general"
        })
      };
    }

    const fallbackText = "Mình chưa kết nối được với AI lúc này. Bạn vẫn có thể hỏi về thuật ngữ, bảng điện hoặc dùng Alt + Click để phân tích nến; còn câu hỏi trò chuyện mở cần kết nối AI trong phần Cài đặt.";
    return {
      text: fallbackText,
      meta: "Gợi ý cách hỏi",
      memory: buildChatMemoryUpdate({
        query,
        answerText: fallbackText,
        intent: "clarification",
        source: "chat",
        payloadType: "general"
      })
    };
  }

  function buildLocalConversationAnswer(query) {
    const folded = foldText(query).trim().replace(/[!?.,]+$/g, "").trim();
    if (/^(e|alo|hello|hi|hey|chao|xin chao|finpilot)$/.test(folded)) {
      return "Mình đây. Bạn cứ hỏi tự nhiên nhé, từ chuyện chứng khoán, thuật ngữ F0 đến một mã hoặc cây nến cụ thể.";
    }
    if (/^(cam on|thanks|thank you|ok cam on|tot qua)$/.test(folded)) {
      return "Không có gì. Khi cần, bạn cứ hỏi tiếp ngay trong cuộc trò chuyện này, mình vẫn nhớ ngữ cảnh gần nhất.";
    }
    if (/^(ban la ai|may la ai|finpilot la gi)$/.test(folded)) {
      return "Mình là FinPilot, trợ lý giúp bạn đọc nến, hiểu lực mua bán và giải thích thuật ngữ chứng khoán theo cách dễ hiểu.";
    }
    return null;
  }

  function updateChatMemory(update) {
    if (!update || typeof update !== "object") {
      return;
    }

    state.chatMemory = {
      ...state.chatMemory,
      ...Object.fromEntries(
        Object.entries(update).filter(([, value]) => value !== undefined)
      ),
      updatedAt: new Date().toISOString()
    };
    renderChatPanel();
  }

  function buildChatMemoryUpdateFromContext(query, answerText, contextResult, intent) {
    const selected = contextResult?.context?.selected || null;
    return buildChatMemoryUpdate({
      query,
      answerText,
      symbol: contextResult?.symbol || selected?.symbol,
      dateKey: selected?.timestamp ? localDateKey(selected.timestamp) : null,
      timestamp: selected?.timestamp || null,
      timeframe: contextResult?.context?.timeframe || selected?.timeframe || DEFAULT_TIMEFRAME,
      intent,
      source: contextResult?.meta || "TradingView chart memory",
      payloadType: "candle"
    });
  }

  function buildChatMemoryUpdate({
    query,
    answerText,
    symbol,
    dateKey,
    timestamp,
    timeframe,
    intent,
    source,
    payloadType
  }) {
    return {
      lastSymbol: normalizeTicker(symbol) || symbol || undefined,
      lastDateKey: dateKey || undefined,
      lastTimestamp: timestamp || undefined,
      lastTimeframe: timeframe || undefined,
      lastIntent: intent || undefined,
      lastTopic: summarizeForMemory(query, 90),
      lastSummary: summarizeForMemory(answerText, 180),
      lastSource: source || undefined,
      lastPayloadType: payloadType || undefined
    };
  }

  function summarizeForMemory(value, maxLength) {
    const text = String(value || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) {
      return null;
    }
    return text.length > maxLength ? `${text.slice(0, Math.max(0, maxLength - 1)).trim()}…` : text;
  }

  function buildConversationContextForAi() {
    const memory = state.chatMemory || {};
    return {
      last_symbol: memory.lastSymbol || null,
      last_date: memory.lastDateKey || null,
      last_timestamp: memory.lastTimestamp || null,
      last_timeframe: memory.lastTimeframe || null,
      last_intent: memory.lastIntent || null,
      last_topic: memory.lastTopic || null,
      last_answer_summary: memory.lastSummary || null,
      last_source: memory.lastSource || null,
      last_payload_type: memory.lastPayloadType || null,
      answer_style: state.chatMode === "advanced" ? "advanced" : "f0",
      instruction: [
        "Dùng ngữ cảnh này để hiểu các câu hỏi nối tiếp như 'vậy', 'đoạn đó', 'phiên đó'.",
        "Nếu câu hỏi mới nêu mã/ngày khác, hãy ưu tiên câu hỏi mới hơn memory.",
        "Không dùng memory để bịa dữ liệu không có trong current payload."
      ].join(" ")
    };
  }

  function parseChatIntent(query) {
    const text = String(query || "");
    const folded = foldText(text);
    const explicitTicker = extractTickerFromQuery(text);
    const memory = state.chatMemory || {};
    const parsedDateKey = parseDateKeyFromQuery(text);
    const parsedRange = parseRangeFromQuery(text);
    const explicitTimeframe = parseTimeframeFromQuery(text);
    const timeframe = explicitTimeframe
      || ((parsedDateKey || parsedRange) ? DEFAULT_TIMEFRAME : inferCurrentTimeframe());
    const hasGlossaryTopic = Boolean(buildGlossaryAnswer(text));
    const asksDefinition = /\b(?:la gi|nghia la gi|la sao|co nghia gi|dung de lam gi)\b/.test(folded)
      || (!explicitTicker
        && hasGlossaryTopic
        && /\b(?:co nguy hiem|tot hay xau|nen hieu|nen dung|co nen so|co dang lo)\b/.test(folded));
    const followUpToMemory = hasUsableChatMemory() && includesAny(folded, [
      "vay",
      "doan do",
      "cay do",
      "phien do",
      "nen do",
      "luc do",
      "so voi",
      "co phai",
      "co nguy hiem",
      "rui ro",
      "tiep",
      "giai thich them",
      "vi sao"
    ]);

    const asksLivePressure = !asksDefinition && includesAny(folded, [
      "dieu tra",
      "phan tich hom nay",
      "hom nay",
      "ngay hom nay",
      "ep gia",
      "do gia",
      "keo gia",
      "luc mua",
      "luc ban",
      "ben mua",
      "ben ban",
      "hien tai"
    ]) && !parsedDateKey && !parsedRange;

    const asksPrediction = includesAny(folded, [
      "du doan",
      "du phong",
      "kich ban",
      "sap toi",
      "tuan toi",
      "phien toi",
      "ngay mai",
      "gia se",
      "co len",
      "co giam",
      "muc tieu",
      "target"
    ]);
    const asksHistorical = Boolean(parsedDateKey)
      || includesAny(folded, ["tai sao ngay", "phien", "cay nen", "nen ngay"])
      || followUpToMemory;
    const asksRange = Boolean(parsedRange)
      || includesAny(folded, ["trong thang", "ca thang", "thang vua qua", "thang nay"]);
    const symbol = explicitTicker
      || ((asksHistorical || asksRange || asksPrediction) ? normalizeTicker(memory.lastSymbol) : null)
      || state.activeSymbol
      || inferSymbolFromPage();
    const dateKey = parsedDateKey || (asksHistorical ? memory.lastDateKey : null);

    if (asksDefinition && !explicitTicker) {
      return { kind: "general_education", symbol: null, timeframe };
    }

    if (asksLivePressure && !asksPrediction) {
      return { kind: "live_market", symbol, timeframe };
    }

    if (asksPrediction) {
      return {
        kind: "prediction",
        symbol,
        range: parsedRange,
        timeframe: explicitTimeframe || DEFAULT_TIMEFRAME
      };
    }

    if (asksRange) {
      return { kind: "historical_range", symbol, range: parsedRange, timeframe };
    }

    if (asksHistorical) {
      return { kind: "historical_candle", symbol, dateKey, timeframe };
    }

    return { kind: "general_education", symbol, timeframe };
  }

  function extractTickerFromQuery(query) {
    const text = String(query || "");
    const exchangeMatch = text.match(/\b(?:HOSE|HNX|UPCOM)\s*:\s*([A-Z]{3})\b/i);
    if (exchangeMatch) {
      return normalizeQueryTicker(exchangeMatch[1]);
    }

    const exactUpper = text.match(/(?:^|[^A-Za-z0-9])([A-Z]{3})(?=$|[^A-Za-z0-9]|[a-z])/);
    if (exactUpper) {
      return normalizeQueryTicker(exactUpper[1]);
    }

    const folded = foldText(text);
    const contextual = folded.match(/\b(?:ma|co phieu|cp)\s*([a-z]{3})\b/)
      || folded.match(/\b([a-z]{3})(?=\s*(?:trong|thang|ngay|nam|phien|nen|du doan|sap toi|tuan toi|hom nay|hien tai)\b)/)
      || folded.match(/\b([a-z]{3})(?=(?:trong|thang|ngay|nam|phien|nen)\b)/);
    return contextual ? normalizeQueryTicker(contextual[1]) : null;
  }

  function normalizeQueryTicker(value) {
    const ticker = normalizeTicker(value);
    if (!ticker || isNonStockIntentToken(ticker)) {
      return null;
    }
    return ticker;
  }

  function isNonStockIntentToken(token) {
    return ["RSI", "FOMO", "MACD", "MA20", "MA50", "MA100", "MA200", "ETF", "HOSE", "HNX"].includes(String(token || "").toUpperCase());
  }

  function hasUsableChatMemory() {
    const memory = state.chatMemory || {};
    return Boolean(memory.lastSymbol || memory.lastDateKey || memory.lastSummary);
  }

  function resultMatchesRequestedSymbol(result, intent) {
    const expected = normalizeTicker(intent?.symbol);
    if (!expected) {
      return true;
    }
    const actual = normalizeTicker(
      result?.symbol ||
      result?.context?.selected?.symbol ||
      result?.end?.symbol ||
      result?.start?.symbol
    );
    return actual === expected;
  }

  function hasMockCandlesForSymbol(symbol) {
    const normalized = normalizeTicker(symbol);
    return Boolean(normalized && state.data?.historical_candles?.[normalized]?.length);
  }

  function shouldSkipTradingViewLookupForSymbol(symbol) {
    const expected = normalizeTicker(symbol);
    if (!expected || hasMockCandlesForSymbol(expected)) {
      return false;
    }
    const currentSymbol = normalizeTicker(
      inferSymbolFromTradingViewFrame() ||
      state.activeSymbol ||
      inferSymbolFromPage()
    );
    return Boolean(currentSymbol && currentSymbol !== expected);
  }

  function payloadMatchesRequestedSymbol(payload, intent) {
    const expected = normalizeTicker(intent?.symbol);
    if (!expected) {
      return true;
    }
    const payloadSymbol = normalizeTicker(payload?.symbol || payload?.clicked_candle?.symbol);
    if (payloadSymbol) {
      return payloadSymbol === expected;
    }
    const requestedSymbol = normalizeTicker(payload?.diagnostics?.historicalRequest?.symbol);
    return requestedSymbol === expected;
  }

  function parseDateKeyFromQuery(query) {
    const match = String(query || "").match(/(?:ngày\s*)?(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?/i);
    if (!match) {
      return null;
    }

    const day = Number(match[1]);
    const month = Number(match[2]);
    let year = match[3] ? Number(match[3]) : inferCurrentContextYear();
    if (year < 100) {
      year += 2000;
    }

    if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) {
      return null;
    }
    if (day < 1 || day > 31 || month < 1 || month > 12 || year < 2000 || year > 2100) {
      return null;
    }

    return [
      String(year).padStart(4, "0"),
      String(month).padStart(2, "0"),
      String(day).padStart(2, "0")
    ].join("-");
  }

  function parseRangeFromQuery(query) {
    const folded = foldText(query);
    const monthMatch = folded.match(/\bthang\s*(\d{1,2})(?:\s*(?:\/|-|\s+nam\s+)\s*(\d{2,4}))?/);
    if (!monthMatch) {
      return null;
    }

    const month = Number(monthMatch[1]);
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return null;
    }

    const current = getVietnamDateParts();
    let year = monthMatch[2] ? Number(monthMatch[2]) : current.year;
    if (year < 100) {
      year += 2000;
    }
    if (!monthMatch[2] && month > current.month) {
      year -= 1;
    }
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return null;
    }

    const isCurrentMonth = year === current.year && month === current.month;
    const endDay = isCurrentMonth
      ? current.day
      : new Date(year, month, 0).getDate();
    const startDateKey = [
      String(year).padStart(4, "0"),
      String(month).padStart(2, "0"),
      "01"
    ].join("-");
    const endDateKey = [
      String(year).padStart(4, "0"),
      String(month).padStart(2, "0"),
      String(endDay).padStart(2, "0")
    ].join("-");

    return {
      type: "month",
      startDateKey,
      endDateKey,
      label: `tháng ${month}/${year}${isCurrentMonth ? " tới hiện tại" : ""}`
    };
  }

  function getVietnamDateParts(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "Asia/Ho_Chi_Minh"
    }).formatToParts(date);
    const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return {
      year: Number(lookup.year),
      month: Number(lookup.month),
      day: Number(lookup.day)
    };
  }

  function inferCurrentContextYear() {
    const timestamp = state.currentWidget?.context?.selected?.timestamp
      || state.lastTvPayload?.clicked_candle?.timestamp;
    const date = timestamp ? new Date(timestamp) : new Date();
    return Number.isNaN(date.getTime()) ? new Date().getFullYear() : date.getFullYear();
  }

  function parseTimeframeFromQuery(query) {
    const folded = foldText(query);
    const minuteMatch = folded.match(/\b(\d{1,3})\s*(?:m|phut|p)\b/);
    if (minuteMatch) {
      return `${Number(minuteMatch[1])}m`;
    }
    if (/\b(?:1w|weekly|khung tuan|nen tuan)\b/.test(folded)) {
      return "1W";
    }
    if (/\b(?:1d|daily|khung ngay|nen ngay)\b/.test(folded)) {
      return "1D";
    }
    return null;
  }

  function inferCurrentTimeframe() {
    return state.currentWidget?.context?.timeframe
      || state.lastTvPayload?.timeframe
      || DEFAULT_TIMEFRAME;
  }

  async function findHistoricalContextForChat(intent) {
    const fromMock = buildMockChatContextForIntent(intent);
    const fromCurrent = fromMock
      || buildChatContextFromPayload(state.lastTvPayload, intent)
      || buildChatContextFromCurrentWidget(intent)
      || buildChatContextFromPayload(window.__finpilotLastTradingViewBars, intent);
    if (fromCurrent) {
      return fromCurrent;
    }

    const fromSsiHistory = await loadHistoricalContextFromSsi(intent);
    if (fromSsiHistory) {
      return fromSsiHistory;
    }

    if (shouldSkipTradingViewLookupForSymbol(intent.symbol)) {
      return null;
    }

    const bridge = window.FinPilotTradingViewBridge;
    if (!bridge || typeof bridge.requestExtractionForDate !== "function") {
      return null;
    }

    try {
      const payload = await bridge.requestExtractionForDate({
        symbol: intent.symbol,
        timeframe: intent.timeframe || DEFAULT_TIMEFRAME,
        dateKey: intent.dateKey
      });
      const loaded = buildChatContextFromPayload(payload, intent);
      if (loaded) {
        state.lastTvPayload = payload;
      }
      return loaded;
    } catch (error) {
      console.warn("[FinPilot] Historical chat extraction failed", error);
      return null;
    }
  }

  async function findHistoricalRangeContextForChat(intent) {
    const fromCurrent = buildRangeContextFromPayload(state.lastTvPayload, intent)
      || buildRangeContextFromCurrentWidget(intent)
      || buildRangeContextFromPayload(window.__finpilotLastTradingViewBars, intent)
      || buildMockRangeContextForIntent(intent);
    if (fromCurrent) {
      return fromCurrent;
    }

    const fromSsiHistory = await loadHistoricalRangeFromSsi(intent);
    if (fromSsiHistory) {
      return fromSsiHistory;
    }

    if (shouldSkipTradingViewLookupForSymbol(intent.symbol)) {
      return null;
    }

    const bridge = window.FinPilotTradingViewBridge;
    if (bridge && typeof bridge.requestExtractionForDate === "function") {
      try {
        const payload = await bridge.requestExtractionForDate({
          symbol: intent.symbol,
          timeframe: intent.timeframe || DEFAULT_TIMEFRAME,
          dateKey: intent.range.endDateKey
        });
        const loaded = buildRangeContextFromPayload(payload, intent);
        if (loaded) {
          state.lastTvPayload = payload;
          return loaded;
        }
      } catch (error) {
        console.warn("[FinPilot] Historical range extraction failed", error);
      }
    }

    return null;
  }

  async function loadHistoricalContextFromSsi(intent) {
    try {
      const response = await sendRuntimeMessage({
        type: "FINPILOT_SSI_HISTORY",
        payload: {
          symbol: intent.symbol,
          timeframe: intent.timeframe || DEFAULT_TIMEFRAME,
          dateKey: intent.dateKey
        }
      }, 9000);
      if (!response?.ok || !response.result) {
        return null;
      }
      const loaded = buildChatContextFromPayload(response.result, intent);
      if (!loaded) {
        return null;
      }
      const historicalRequest = response.result.diagnostics?.historicalRequest || {};
      loaded.context.source = "ssi-chart-history-api";
      loaded.meta = historicalRequest.nearestUsed
        ? `Nguồn: SSI chart history API · phiên gần nhất ${formatDateKeyVi(historicalRequest.matchedDateKey)}`
        : "Nguồn: SSI chart history API";
      state.lastTvPayload = response.result;
      return loaded;
    } catch (error) {
      console.warn("[FinPilot] SSI historical fallback failed", error);
      return null;
    }
  }

  async function loadHistoricalRangeFromSsi(intent) {
    try {
      const response = await sendRuntimeMessage({
        type: "FINPILOT_SSI_HISTORY",
        payload: {
          symbol: intent.symbol,
          timeframe: intent.timeframe || DEFAULT_TIMEFRAME,
          dateKey: intent.range.endDateKey
        }
      }, 9000);
      if (!response?.ok || !response.result) {
        return null;
      }
      const loaded = buildRangeContextFromPayload(response.result, intent);
      if (!loaded) {
        return null;
      }
      loaded.context.source = "ssi-chart-history-api";
      loaded.meta = `Nguồn: SSI chart history API · ${intent.range.label} · ${loaded.clusterBars.length} nến`;
      state.lastTvPayload = response.result;
      return loaded;
    } catch (error) {
      console.warn("[FinPilot] SSI historical range fallback failed", error);
      return null;
    }
  }

  function buildRangeContextFromCurrentWidget(intent) {
    const current = state.currentWidget;
    const bars = current?.context?.analysisHistory || current?.context?.candles || [];
    if (!current || !Array.isArray(bars) || bars.length < 2) {
      return null;
    }
    const currentSymbol = normalizeTicker(current.analysis?.symbol || current.context?.selected?.symbol);
    if (intent.symbol && currentSymbol && currentSymbol !== normalizeTicker(intent.symbol)) {
      return null;
    }
    return buildRangeContextFromBars(
      bars,
      normalizeTicker(intent.symbol) || currentSymbol,
      intent,
      "TradingView chart memory"
    );
  }

  function buildRangeContextFromPayload(payload, intent) {
    if (!payload || !intent?.range) {
      return null;
    }
    const payloadSymbol = normalizeTicker(payload.symbol || payload.clicked_candle?.symbol);
    const expectedSymbol = normalizeTicker(intent.symbol);
    if (!payloadMatchesRequestedSymbol(payload, intent)) {
      return null;
    }

    const bars = (payload.analysis_history || payload.sliding_window || [])
      .map((bar) => normalizeTradingViewBar(bar, payload))
      .filter(Boolean);
    return buildRangeContextFromBars(
      bars,
      expectedSymbol || payloadSymbol || intent.symbol,
      intent,
      "TradingView chart memory"
    );
  }

  function buildMockRangeContextForIntent(intent) {
    const symbol = normalizeTicker(intent.symbol);
    if (!symbol || !intent.range || !state.data?.historical_candles?.[symbol]) {
      return null;
    }
    const bars = getCandles(symbol).map((bar) => ({
      ...bar,
      timeframe: intent.timeframe || DEFAULT_TIMEFRAME
    }));
    return buildRangeContextFromBars(bars, symbol, intent, "mock OHLCV demo");
  }

  function buildRangeContextFromBars(bars, symbol, intent, sourceLabel) {
    const normalizedSymbol = normalizeTicker(symbol) || symbol;
    const sortedBars = (bars || [])
      .filter(Boolean)
      .map((bar) => ({ ...bar, symbol: normalizeTicker(bar.symbol) || normalizedSymbol || bar.symbol }))
      .filter((bar) => !normalizedSymbol || normalizeTicker(bar.symbol) === normalizedSymbol)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    if (!intent?.range || sortedBars.length < 2) {
      return null;
    }

    const rangeBars = sortedBars.filter((bar) => {
      const key = localDateKey(bar.timestamp);
      return key >= intent.range.startDateKey && key <= intent.range.endDateKey;
    });
    if (rangeBars.length < 2) {
      return null;
    }

    const end = rangeBars[rangeBars.length - 1];
    const start = rangeBars[0];
    const analysisHistory = sortedBars.filter((bar) => Date.parse(bar.timestamp) <= Date.parse(end.timestamp));
    const marketContext = calculateMarketContext(analysisHistory, end);
    const news = getRelevantNewsForRange(normalizedSymbol, start.timestamp, end.timestamp);

    return {
      symbol: normalizedSymbol,
      timeframe: intent.timeframe || end.timeframe || DEFAULT_TIMEFRAME,
      start,
      end,
      clusterBars: rangeBars,
      context: {
        candles: rangeBars,
        analysisHistory,
        marketContext,
        source: "range-analysis"
      },
      news,
      meta: `Nguồn: ${sourceLabel} · ${intent.range.label} · ${rangeBars.length} nến`
    };
  }

  function getRelevantNewsForRange(symbol, startTimestamp, endTimestamp) {
    if (!state.data?.historical_news || !startTimestamp || !endTimestamp) {
      return [];
    }
    const startTime = Date.parse(startTimestamp) - 7 * 24 * 60 * 60 * 1000;
    const endTime = Date.parse(endTimestamp);
    return (state.data.historical_news || [])
      .filter((item) => Array.isArray(item.symbols) && item.symbols.includes(symbol))
      .filter((item) => {
        const publishedAt = Date.parse(item.published_at);
        return publishedAt <= endTime && publishedAt >= startTime;
      })
      .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
      .slice(0, 5);
  }

  async function enrichHistoricalContextWithCafeFNews(contextResult, intent) {
    const symbol = normalizeTicker(contextResult?.symbol || intent?.symbol);
    const selectedTimestamp = contextResult?.context?.selected?.timestamp;
    if (!symbol || !selectedTimestamp) {
      return contextResult;
    }

    try {
      const response = await sendRuntimeMessage({
        type: "FINPILOT_CAFEF_NEWS",
        payload: {
          symbol,
          timestamp: selectedTimestamp,
          lookbackDays: 30
        }
      }, 7000);
      const cafeFItems = response?.ok && Array.isArray(response.result?.items)
        ? response.result.items
        : [];
      if (cafeFItems.length === 0) {
        return contextResult;
      }

      const mergedNews = mergeNewsItems(contextResult.news || [], cafeFItems, selectedTimestamp);
      const cafeFCount = mergedNews.filter((item) => item.source_name === "CafeF").length;
      const usableNewsCount = getUsableNewsForAi(mergedNews, symbol).length;
      return {
        ...contextResult,
        news: mergedNews,
        meta: usableNewsCount > 0
          ? `${contextResult.meta || "Nguồn: chart memory"} · ${usableNewsCount} tin đủ điều kiện`
          : contextResult.meta
      };
    } catch (error) {
      console.warn("[FinPilot] CafeF news enrichment failed", error);
      return contextResult;
    }
  }

  async function enrichHistoricalRangeWithCafeFNews(rangeResult, intent) {
    const symbol = normalizeTicker(rangeResult?.symbol || intent?.symbol);
    const endTimestamp = rangeResult?.end?.timestamp;
    if (!symbol || !endTimestamp) {
      return rangeResult;
    }

    try {
      const lookbackDays = Math.max(
        14,
        Math.min(90, daysBetweenDateKeys(intent.range.startDateKey, intent.range.endDateKey) + 7)
      );
      const response = await sendRuntimeMessage({
        type: "FINPILOT_CAFEF_NEWS",
        payload: {
          symbol,
          timestamp: endTimestamp,
          lookbackDays
        }
      }, 7000);
      const cafeFItems = response?.ok && Array.isArray(response.result?.items)
        ? response.result.items
        : [];
      if (cafeFItems.length === 0) {
        return rangeResult;
      }

      const mergedNews = mergeNewsItems(rangeResult.news || [], cafeFItems, endTimestamp);
      const cafeFCount = mergedNews.filter((item) => item.source_name === "CafeF").length;
      const usableNewsCount = getUsableNewsForAi(mergedNews, symbol).length;
      return {
        ...rangeResult,
        news: mergedNews,
        meta: usableNewsCount > 0
          ? `${rangeResult.meta || "Nguồn: chart memory"} · ${usableNewsCount} tin đủ điều kiện`
          : rangeResult.meta
      };
    } catch (error) {
      console.warn("[FinPilot] CafeF range news enrichment failed", error);
      return rangeResult;
    }
  }

  async function enrichClusterWithCafeFNews(clusterResult) {
    const symbol = normalizeTicker(clusterResult?.symbol);
    const endTimestamp = clusterResult?.end?.timestamp;
    if (!symbol || !endTimestamp) {
      return clusterResult;
    }

    try {
      const response = await sendRuntimeMessage({
        type: "FINPILOT_CAFEF_NEWS",
        payload: {
          symbol,
          timestamp: endTimestamp,
          lookbackDays: 30
        }
      }, 7000);
      const cafeFItems = response?.ok && Array.isArray(response.result?.items)
        ? response.result.items
        : [];
      const mergedNews = mergeNewsItems(clusterResult.news || [], cafeFItems, endTimestamp);
      const usableNewsCount = getUsableNewsForAi(mergedNews, symbol).length;
      return {
        ...clusterResult,
        news: mergedNews,
        meta: usableNewsCount > 0
          ? `Nguồn: TradingView chart memory · cụm nến · ${usableNewsCount} tin đủ điều kiện`
          : clusterResult.meta
      };
    } catch (error) {
      console.warn("[FinPilot] CafeF cluster news enrichment failed", error);
      return clusterResult;
    }
  }

  async function findPredictionContextForChat(intent) {
    const fromCurrent = buildPredictionContextFromPayload(state.lastTvPayload, intent)
      || buildPredictionContextFromCurrentWidget(intent)
      || buildPredictionContextFromPayload(window.__finpilotLastTradingViewBars, intent)
      || buildMockPredictionContextForIntent(intent);
    if (fromCurrent) {
      return fromCurrent;
    }

    if (shouldSkipTradingViewLookupForSymbol(intent.symbol)) {
      return null;
    }

    const bridge = window.FinPilotTradingViewBridge;
    if (bridge && typeof bridge.requestExtractionForDate === "function") {
      try {
        const today = getVietnamDateParts();
        const dateKey = [
          String(today.year).padStart(4, "0"),
          String(today.month).padStart(2, "0"),
          String(today.day).padStart(2, "0")
        ].join("-");
        const payload = await bridge.requestExtractionForDate({
          symbol: intent.symbol,
          timeframe: intent.timeframe || DEFAULT_TIMEFRAME,
          dateKey
        });
        const loaded = buildPredictionContextFromPayload(payload, intent);
        if (loaded) {
          state.lastTvPayload = payload;
          return loaded;
        }
      } catch (error) {
        console.warn("[FinPilot] Prediction extraction failed", error);
      }
    }

    return null;
  }

  function buildPredictionContextFromCurrentWidget(intent) {
    const current = state.currentWidget;
    const bars = current?.context?.analysisHistory || current?.context?.candles || [];
    if (!current || !Array.isArray(bars) || bars.length < 5) {
      return null;
    }
    const currentSymbol = normalizeTicker(current.analysis?.symbol || current.context?.selected?.symbol);
    if (intent.symbol && currentSymbol && currentSymbol !== normalizeTicker(intent.symbol)) {
      return null;
    }
    return buildPredictionContextFromBars(
      bars,
      normalizeTicker(intent.symbol) || currentSymbol,
      intent.timeframe || current.context?.timeframe || DEFAULT_TIMEFRAME,
      "TradingView chart memory"
    );
  }

  function buildPredictionContextFromPayload(payload, intent) {
    if (!payload) {
      return null;
    }
    const payloadSymbol = normalizeTicker(payload.symbol || payload.clicked_candle?.symbol);
    const expectedSymbol = normalizeTicker(intent.symbol);
    if (!payloadMatchesRequestedSymbol(payload, intent)) {
      return null;
    }
    const bars = (payload.analysis_history || payload.sliding_window || [])
      .map((bar) => normalizeTradingViewBar(bar, payload))
      .filter(Boolean);
    return buildPredictionContextFromBars(
      bars,
      expectedSymbol || payloadSymbol || intent.symbol,
      intent.timeframe || payload.timeframe || DEFAULT_TIMEFRAME,
      "TradingView chart memory"
    );
  }

  function buildMockPredictionContextForIntent(intent) {
    const symbol = normalizeTicker(intent.symbol);
    if (!symbol || !state.data?.historical_candles?.[symbol]) {
      return null;
    }
    const bars = getCandles(symbol).map((bar) => ({
      ...bar,
      timeframe: intent.timeframe || DEFAULT_TIMEFRAME
    }));
    return buildPredictionContextFromBars(
      bars,
      symbol,
      intent.timeframe || DEFAULT_TIMEFRAME,
      "mock OHLCV demo"
    );
  }

  function buildPredictionContextFromBars(bars, symbol, timeframe, sourceLabel) {
    const normalizedSymbol = normalizeTicker(symbol) || symbol;
    const sortedBars = (bars || [])
      .filter(Boolean)
      .map((bar) => ({ ...bar, symbol: normalizeTicker(bar.symbol) || normalizedSymbol || bar.symbol }))
      .filter((bar) => !normalizedSymbol || normalizeTicker(bar.symbol) === normalizedSymbol)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    if (!normalizedSymbol || sortedBars.length < 5) {
      return null;
    }

    const analysisHistory = sortedBars.slice(-AI_HISTORY_BARS);
    const end = analysisHistory[analysisHistory.length - 1];
    const clusterBars = analysisHistory.slice(-15);
    const start = clusterBars[0] || end;
    const marketContext = calculateMarketContext(analysisHistory, end);
    const news = getRelevantNewsForRange(normalizedSymbol, start.timestamp, end.timestamp);
    return {
      symbol: normalizedSymbol,
      timeframe: timeframe || end.timeframe || DEFAULT_TIMEFRAME,
      start,
      end,
      clusterBars,
      context: {
        candles: clusterBars,
        analysisHistory,
        marketContext,
        source: "prediction"
      },
      news,
      meta: `Nguồn: ${sourceLabel} · dự đoán kịch bản · ${analysisHistory.length} nến nền`
    };
  }

  async function enrichPredictionWithCafeFNews(predictionResult) {
    const symbol = normalizeTicker(predictionResult?.symbol);
    const endTimestamp = predictionResult?.end?.timestamp;
    if (!symbol || !endTimestamp) {
      return predictionResult;
    }
    try {
      const response = await sendRuntimeMessage({
        type: "FINPILOT_CAFEF_NEWS",
        payload: {
          symbol,
          timestamp: endTimestamp,
          lookbackDays: 45
        }
      }, 7000);
      const cafeFItems = response?.ok && Array.isArray(response.result?.items)
        ? response.result.items
        : [];
      if (cafeFItems.length === 0) {
        return predictionResult;
      }
      const mergedNews = mergeNewsItems(predictionResult.news || [], cafeFItems, endTimestamp);
      const cafeFCount = mergedNews.filter((item) => item.source_name === "CafeF").length;
      const usableNewsCount = getUsableNewsForAi(mergedNews, symbol).length;
      return {
        ...predictionResult,
        news: mergedNews,
        meta: usableNewsCount > 0
          ? `${predictionResult.meta || "Nguồn: chart memory"} · ${usableNewsCount} tin đủ điều kiện`
          : predictionResult.meta
      };
    } catch (error) {
      console.warn("[FinPilot] CafeF prediction news enrichment failed", error);
      return predictionResult;
    }
  }

  function daysBetweenDateKeys(startDateKey, endDateKey) {
    const start = Date.parse(`${startDateKey}T00:00:00+07:00`);
    const end = Date.parse(`${endDateKey}T00:00:00+07:00`);
    if (Number.isNaN(start) || Number.isNaN(end)) {
      return 30;
    }
    return Math.max(1, Math.round((end - start) / (24 * 60 * 60 * 1000)) + 1);
  }

  function mergeNewsItems(existingNews, extraNews, selectedTimestamp) {
    const candleTime = Date.parse(selectedTimestamp);
    const byKey = new Map();
    [...(existingNews || []), ...(extraNews || [])].forEach((item) => {
      if (!item) {
        return;
      }
      const publishedAt = Date.parse(item.published_at || item.timestamp || "");
      if (Number.isNaN(publishedAt) || publishedAt > candleTime) {
        return;
      }
      const key = item.source_url || item.id || `${item.source_name || ""}|${item.published_at || ""}|${item.title || ""}`;
      if (!byKey.has(key)) {
        byKey.set(key, item);
      }
    });
    return Array.from(byKey.values())
      .sort((a, b) => Date.parse(b.published_at || b.timestamp || "") - Date.parse(a.published_at || a.timestamp || ""))
      .slice(0, 5);
  }

  function buildMockChatContextForIntent(intent) {
    const symbol = normalizeTicker(intent.symbol);
    if (!symbol || !intent.dateKey || !state.data?.historical_candles?.[symbol]) {
      return null;
    }

    const candles = getCandles(symbol).map((bar) => ({
      ...bar,
      timeframe: intent.timeframe || DEFAULT_TIMEFRAME
    }));
    const selected = findBarByDateKey(candles, intent.dateKey);
    if (!selected) {
      return null;
    }

    const analysisHistory = candles.filter((bar) => Date.parse(bar.timestamp) <= Date.parse(selected.timestamp));
    const localWindow = analysisHistory.slice(-15);
    const marketContext = calculateMarketContext(analysisHistory, selected);
    const context = {
      selected,
      candles: localWindow,
      analysisHistory,
      marketContext,
      timeframe: intent.timeframe || DEFAULT_TIMEFRAME,
      source: "mock-news-demo"
    };
    const news = getRelevantNews(symbol, selected.timestamp);
    const cached = getCachedAnalysis(symbol, selected.timestamp);
    const battleContext = buildCandleBattleContext(context);
    context.battleContext = battleContext;
    const analysis = cached
      ? { ...cached, source: "mock-cache", market_context: marketContext, battle_context: battleContext }
      : buildTradingViewCandleAnalysis(symbol, context, { timeframe: context.timeframe }, news);

    return {
      symbol,
      context,
      analysis,
      news,
      payload: null,
      meta: news.length > 0
        ? `Nguồn: mock ${symbol} news demo`
        : "Nguồn: mock OHLCV demo"
    };
  }

  function buildChatContextFromCurrentWidget(intent) {
    const current = state.currentWidget;
    const selected = current?.context?.selected;
    if (!current || !selected || localDateKey(selected.timestamp) !== intent.dateKey) {
      return null;
    }
    const currentSymbol = normalizeTicker(current.analysis?.symbol || selected.symbol);
    if (intent.symbol && currentSymbol && currentSymbol !== normalizeTicker(intent.symbol)) {
      return null;
    }
    const symbol = normalizeTicker(intent.symbol) || currentSymbol;
    return {
      symbol: symbol || intent.symbol,
      context: current.context,
      analysis: current.analysis,
      news: current.news || [],
      payload: state.lastTvPayload,
      meta: "Nguồn: TradingView chart memory"
    };
  }

  function buildChatContextFromPayload(payload, intent) {
    if (!payload || !intent?.dateKey) {
      return null;
    }

    const payloadSymbol = normalizeTicker(payload.symbol || payload.clicked_candle?.symbol);
    const expectedSymbol = normalizeTicker(intent.symbol);
    if (!payloadMatchesRequestedSymbol(payload, intent)) {
      return null;
    }

    const bars = (payload.analysis_history || payload.sliding_window || [])
      .map((bar) => normalizeTradingViewBar(bar, payload))
      .filter(Boolean);
    const historicalRequest = payload.diagnostics?.historicalRequest || {};
    if (
      normalizeSetupTimeframeIdentity(payload.timeframe) !== normalizeSetupTimeframeIdentity(intent.timeframe)
      || normalizeSetupTimeframeIdentity(historicalRequest.timeframe) !== normalizeSetupTimeframeIdentity(intent.timeframe)
    ) {
      return null;
    }
    const nearestAllowed = Boolean(historicalRequest.nearestUsed && historicalRequest.dateKey === intent.dateKey);
    const selected = findBarByDateKey(bars, intent.dateKey)
      || (nearestAllowed ? normalizeTradingViewBar(payload.clicked_candle, payload) : null);
    if (!selected) {
      return null;
    }

    const historicalBars = bars.filter((bar) => Date.parse(bar.timestamp) <= Date.parse(selected.timestamp));
    const candles = historicalBars.slice(-15);
    const syntheticPayload = {
      ...payload,
      symbol: selected.symbol || payloadSymbol || intent.symbol,
      timeframe: payload.timeframe || intent.timeframe || DEFAULT_TIMEFRAME,
      clicked_candle: selected,
      sliding_window: candles,
      analysis_history: historicalBars
    };
    const context = buildTradingViewCandleContext(syntheticPayload);
    context.requestedDateKey = intent.dateKey;
    context.matchedDateKey = localDateKey(selected.timestamp);
    context.nearestSessionUsed = nearestAllowed && context.matchedDateKey !== intent.dateKey;
    const symbol = expectedSymbol || payloadSymbol || normalizeTicker(selected.symbol) || intent.symbol;
    context.selected.symbol = symbol;
    context.candles = (context.candles || []).map((bar) => ({ ...bar, symbol }));
    context.analysisHistory = (context.analysisHistory || []).map((bar) => ({ ...bar, symbol }));
    const news = getRelevantNews(symbol, selected.timestamp);
    const analysis = buildTradingViewCandleAnalysis(symbol, context, syntheticPayload, news);

    return {
      symbol,
      context,
      analysis,
      news,
      payload: syntheticPayload,
      meta: context.nearestSessionUsed
        ? `Nguồn: TradingView chart memory · phiên gần nhất ${formatDateKeyVi(context.matchedDateKey)}`
        : "Nguồn: TradingView chart memory"
    };
  }

  function findBarByDateKey(bars, dateKey) {
    const matches = (bars || []).filter((bar) => localDateKey(bar.timestamp) === dateKey);
    return matches[matches.length - 1] || null;
  }

  function localDateKey(timestamp) {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) {
      return "";
    }
    const parts = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "Asia/Ho_Chi_Minh"
    }).formatToParts(date);
    const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${lookup.year}-${lookup.month}-${lookup.day}`;
  }

  function formatDateKeyVi(dateKey) {
    const [year, month, day] = String(dateKey || "").split("-");
    return day && month && year ? `${day}/${month}/${year}` : dateKey;
  }

  async function askAiForChatCandle(query, contextResult, streamHooks = null) {
    try {
      const payload = buildDeepDivePayload(contextResult, query);
      const message = {
        type: "FINPILOT_CHAT",
        mode: "candle",
        payload,
        cacheKey: [
          "chat-candle",
          contextResult.symbol,
          contextResult.context?.selected?.timestamp || "",
          contextResult.context?.timeframe || DEFAULT_TIMEFRAME,
          newsFingerprint(contextResult.news),
          query
        ].join("|")
      };
      const response = streamHooks
        ? await sendRuntimeStreamMessage(message, streamHooks)
        : await sendRuntimeMessage(message);
      if (response?.ok && response.result?.answer) {
        const answerText = enforceHistoricalDateDisclosure(response.result.answer, contextResult);
        return {
          text: answerText,
          meta: contextResult.meta,
          evidence: buildChatEvidence({
            type: "ai_historical_candle_payload",
            source: contextResult.meta,
            question: query,
            payload,
            ai_cache: Boolean(response.result.cached)
          })
        };
      }
    } catch (error) {
      console.warn("[FinPilot] AI candle chat failed", error);
    }
    return null;
  }

  function enforceHistoricalDateDisclosure(answer, contextResult) {
    const context = contextResult?.context || {};
    if (!context.nearestSessionUsed || !context.requestedDateKey || !context.matchedDateKey) {
      return String(answer || "").trim();
    }
    const prefix = `Ngày ${formatDateKeyVi(context.requestedDateKey)} không có nến giao dịch; mình dùng phiên gần nhất ${formatDateKeyVi(context.matchedDateKey)} để phân tích.`;
    const paragraphs = String(answer || "").trim().split(/\n{2,}/);
    if (paragraphs.length && /không giao dịch|phiên gần nhất/i.test(paragraphs[0])) {
      paragraphs.shift();
    }
    const body = paragraphs.join("\n\n");
    const selected = context.selected;
    const dataLine = selected
      ? `Phiên ${formatDateKeyVi(context.matchedDateKey)}: mở ${formatPrice(selected.open)}, cao ${formatPrice(selected.high)}, thấp ${formatPrice(selected.low)}, đóng ${formatPrice(selected.close)}, khối lượng ${formatCompactNumber(selected.volume)}.`
      : "";
    return [prefix, dataLine, body].filter(Boolean).join("\n\n");
  }

  function newsFingerprint(news) {
    return (news || [])
      .slice(0, 5)
      .map((item) => [
        item.id || "",
        item.source_name || "",
        item.published_at || "",
        item.title || ""
      ].join(":"))
      .join(";");
  }

  function getUsableNewsForAi(news, symbol) {
    const normalizedSymbol = normalizeTicker(symbol);
    return (news || [])
      .filter(Boolean)
      .filter((item) => {
        const relevance = String(item.relevance || "").toLowerCase();
        const category = String(item.category || "").toLowerCase();
        const impactScore = Number(item.impact_score);
        const folded = foldText(`${item.title || ""} ${item.summary || ""}`);
        const nonMaterialCategory = [
          "promotion",
          "corporate_pr",
          "brand_pr",
          "sentiment_non_financial"
        ].includes(category);
        const promotionalContent = /the tin dung|mo the|chu the|uu dai|voucher|giam gia|hoan phi|khuyen mai|qua tang|phong cho san bay|traveloka|agoda|du lich|nghi duong|wellness|thuong nhan vien|truong lien cap|fpt schools|phong hoc|hoc sinh|dna cong nghe|cong trinh giao duc|truong hoc thong minh/.test(folded);
        if (nonMaterialCategory || promotionalContent) {
          return false;
        }
        if (Number.isFinite(impactScore) && impactScore < 55) {
          return false;
        }
        if (["direct", "market_context"].includes(relevance)) {
          return true;
        }
        if (["indirect", "noise"].includes(relevance)) {
          return false;
        }
        return false;
      })
      .slice(0, 5);
  }

  function buildChatEvidence({ type, source, question, payload, ai_cache = false }) {
    const newsItems = Array.isArray(payload?.news_context?.items)
      ? payload.news_context.items
      : [];
    const confidence = estimateEvidenceConfidence(payload, source, newsItems.length, type);
    return {
      type,
      generated_at: new Date().toISOString(),
      source: source || null,
      question: question || null,
      ai_cache,
      confidence,
      news_coverage: {
        status: payload?.news_context?.status || "not_applicable",
        available_items: payload?.news_context?.available_items || newsItems.length || 0,
        rule: payload?.news_context?.instruction || null
      },
      news_sources: newsItems
        .filter((item) => item?.source_url)
        .map((item) => ({
          source_name: item.source_name || "Nguồn tin",
          published_at: item.published_at || null,
          title: item.title || "",
          summary: item.summary || "",
          category: item.category || "",
          relevance: item.relevance || "",
          source_url: item.source_url
        })),
      model_input: payload || {}
    };
  }

  function estimateEvidenceConfidence(payload, source, newsCount, evidenceType = "") {
    const input = payload || {};
    const lowerSource = String(source || "").toLowerCase();
    const normalizedType = String(evidenceType || "").toLowerCase();
    const isSnapshot = normalizedType.includes("watchlist")
      || normalizedType.includes("live_market")
      || lowerSource.includes("ssi dom")
      || lowerSource.includes("board row")
      || input.schema_version === "finpilot-watchlist-scan-v1";
    const historyCount = Array.isArray(input.history_context?.bars)
      ? input.history_context.bars.length
      : input.computed_context?.lookback_bars || 0;
    const detailCount = Array.isArray(input.local_window)
      ? input.local_window.length
      : Array.isArray(input.selected_cluster?.bars)
        ? input.selected_cluster.bars.length
        : Array.isArray(input.recent_window?.bars)
          ? input.recent_window.bars.length
          : 0;
    let score = 20;
    if (lowerSource.includes("tradingview") || lowerSource.includes("ssi chart history")) {
      score += 20;
    }
    if (isSnapshot) {
      score -= 10;
    }
    if (detailCount >= 5) {
      score += 10;
    }
    if (historyCount >= 50) {
      score += 15;
    } else if (historyCount >= 15) {
      score += 8;
    }
    if (newsCount > 0) {
      score += 10;
    }
    score = Math.max(0, Math.min(85, Math.round(score)));
    const label = score >= 70 ? "Tốt" : score >= 45 ? "Khá" : "Hạn chế";
    return {
      score,
      label,
      meaning: "data_coverage_not_prediction_probability",
      human_reason: buildConfidenceReasonTextV2({
        isSnapshot,
        detailCount,
        historyCount,
        newsCount,
        label
      }),
      reasons: {
        source: source || null,
        detail_bars: detailCount,
        history_bars: historyCount,
        news_items: newsCount
      }
    };
  }

  function buildConfidenceReasonTextV2({ isSnapshot, detailCount, historyCount, newsCount, label }) {
    if (isSnapshot) {
      return "Chỉ là ảnh chụp bảng điện hiện tại nên phù hợp để lọc nhanh. Mức dữ liệu không phải xác suất dự đoán đúng.";
    }
    const parts = [];
    if (detailCount > 0) {
      parts.push(`${detailCount} nến chi tiết`);
    }
    if (historyCount > 0) {
      parts.push(`${historyCount} nến nền`);
    }
    if (newsCount > 0) {
      parts.push(`${newsCount} tin tức`);
    }
    if (!parts.length) {
      return `Mức dữ liệu ${String(label || "").toLowerCase()} vì payload còn ít dữ liệu kiểm chứng; đây không phải xác suất dự đoán đúng.`;
    }
    return `Mức dữ liệu ${String(label || "").toLowerCase()} dựa trên ${parts.join(", ")}; đây không phải xác suất dự đoán đúng.`;
  }

  function buildLevelAlertText(market) {
    if (!market || typeof market !== "object") {
      return "";
    }
    const alerts = [];
    const supportDistance = firstFinite(market.distance_to_support_percent);
    const resistanceDistance = firstFinite(market.distance_to_resistance_percent);
    if (supportDistance !== null && supportDistance >= 0 && supportDistance <= 2.5) {
      alerts.push(`Gần hỗ trợ ${formatPrice(market.nearest_support)}`);
    }
    if (resistanceDistance !== null && resistanceDistance >= 0 && resistanceDistance <= 2.5) {
      alerts.push(`Gần kháng cự ${formatPrice(market.nearest_resistance)}`);
    }
    if (market.rsi_state === "oversold") {
      alerts.push("RSI quá bán");
    }
    if (market.rsi_state === "overbought") {
      alerts.push("RSI quá nóng");
    }
    return alerts.join(" · ");
  }

  async function askAiForChatCluster(query, clusterResult, streamHooks = null) {
    try {
      const payload = buildClusterDeepDivePayload(clusterResult, query);
      const message = {
        type: "FINPILOT_CHAT",
        mode: "cluster",
        payload,
        cacheKey: [
          "chat-cluster",
          clusterResult.symbol,
          clusterResult.start?.timestamp || "",
          clusterResult.end?.timestamp || "",
          clusterResult.timeframe || DEFAULT_TIMEFRAME,
          newsFingerprint(clusterResult.news),
          query
        ].join("|")
      };
      const response = streamHooks
        ? await sendRuntimeStreamMessage(message, streamHooks)
        : await sendRuntimeMessage(message);
      if (response?.ok && response.result?.answer) {
        return {
          text: response.result.answer,
          meta: clusterResult.meta,
          evidence: buildChatEvidence({
            type: "ai_cluster_payload",
            source: clusterResult.meta,
            question: query,
            payload,
            ai_cache: Boolean(response.result.cached)
          })
        };
      }
    } catch (error) {
      console.warn("[FinPilot] AI cluster chat failed", error);
    }
    return null;
  }

  async function askAiForPrediction(query, predictionResult, streamHooks = null) {
    try {
      const payload = buildPredictionPayload(predictionResult, query);
      const message = {
        type: "FINPILOT_CHAT",
        mode: "prediction",
        payload,
        cacheKey: [
          "chat-prediction",
          predictionResult.symbol,
          predictionResult.end?.timestamp || "",
          predictionResult.timeframe || DEFAULT_TIMEFRAME,
          newsFingerprint(predictionResult.news),
          query
        ].join("|")
      };
      const response = streamHooks
        ? await sendRuntimeStreamMessage(message, streamHooks)
        : await sendRuntimeMessage(message);
      if (response?.ok && response.result?.answer) {
        return {
          text: response.result.answer,
          meta: predictionResult.meta,
          evidence: buildChatEvidence({
            type: "ai_prediction_payload",
            source: predictionResult.meta,
            question: query,
            payload,
            ai_cache: Boolean(response.result.cached)
          })
        };
      }
    } catch (error) {
      console.warn("[FinPilot] AI prediction chat failed", error);
    }
    return null;
  }

  function buildChatMemoryUpdateFromCluster(query, answerText, clusterResult) {
    return buildChatMemoryUpdate({
      query,
      answerText,
      symbol: clusterResult?.symbol,
      dateKey: clusterResult?.end?.timestamp ? localDateKey(clusterResult.end.timestamp) : null,
      timestamp: clusterResult?.end?.timestamp || null,
      timeframe: clusterResult?.timeframe || DEFAULT_TIMEFRAME,
      intent: "cluster_analysis",
      source: clusterResult?.meta || "TradingView chart memory",
      payloadType: "cluster"
    });
  }

  function buildChatMemoryUpdateFromPrediction(query, answerText, predictionResult) {
    return buildChatMemoryUpdate({
      query,
      answerText,
      symbol: predictionResult?.symbol,
      dateKey: predictionResult?.end?.timestamp ? localDateKey(predictionResult.end.timestamp) : null,
      timestamp: predictionResult?.end?.timestamp || null,
      timeframe: predictionResult?.timeframe || DEFAULT_TIMEFRAME,
      intent: "prediction",
      source: predictionResult?.meta || "TradingView chart memory",
      payloadType: "prediction"
    });
  }

  function buildPredictionPayload(result, query) {
    const symbol = normalizeTicker(result.symbol) || result.symbol;
    const recentBars = (result.clusterBars || []).filter(Boolean);
    const end = result.end || recentBars[recentBars.length - 1] || null;
    const news = getUsableNewsForAi(result.news, symbol);
    const historyBars = (result.context?.analysisHistory || recentBars)
      .filter(Boolean)
      .filter((bar) => !end || Date.parse(bar.timestamp) <= Date.parse(end.timestamp))
      .slice(-AI_HISTORY_BARS);
    const market = result.context?.marketContext || calculateMarketContext(historyBars, end);
    const clusterStats = buildClusterStats(historyBars, recentBars);
    const battleContext = result.battleContext || buildClusterBattleContext(recentBars, historyBars, market);
    const scenarios = buildLocalPredictionScenarios(historyBars, recentBars, market);

    return {
      schema_version: "finpilot-chat-prediction-v1",
      question: query,
      conversation_context: buildConversationContextForAi(),
      symbol,
      timeframe: result.timeframe || DEFAULT_TIMEFRAME,
      selected_candle: compactCandle(end, symbol),
      recent_window: {
        bar_count: recentBars.length,
        bars: recentBars.map((bar) => compactCandle(bar, symbol)),
        stats: clusterStats
      },
      battle_context: battleContext,
      history_context: {
        bars: historyBars.map((bar) => compactCandle(bar, symbol)),
        summary: buildHistorySummary(historyBars, end, market),
        similar_past_clusters: findSimilarPastClusters(historyBars, recentBars)
      },
      computed_context: {
        ...market,
        cluster_stats: clusterStats
      },
      prediction_context: {
        horizon: "ngắn hạn vài phiên tới",
        method: "scenario_based_not_price_promise",
        scenarios,
        rules: [
          "Không được khẳng định chắc chắn giá sẽ lên hoặc xuống.",
          "Mỗi kịch bản phải có điều kiện xác nhận bằng giá/khối lượng/vùng hỗ trợ kháng cự.",
          "Nêu rõ điểm làm kịch bản sai để F0 biết cần quan sát gì."
        ].join(" ")
      },
      news_context: {
        status: news.length > 0 ? "available_news" : "disabled_demo",
        available_items: news.length,
        items: news.slice(0, 5).map((item) => ({
          published_at: item.published_at,
          source_name: item.source_name,
          title: item.title,
          summary: item.summary,
          category: item.category || "unknown",
          relevance: item.relevance || "unknown",
          source_url: item.source_url || null
        })),
        instruction: [
          news.length > 0
            ? "Chỉ dùng tin có trong items và có published_at không sau selected_candle."
            : "Không có news item được gửi trong payload này.",
          "News chỉ là bối cảnh phụ cho kịch bản; không được biến thành dự đoán chắc chắn.",
          "Không bịa tin tức, vĩ mô, lãnh đạo, kết quả kinh doanh hoặc sự kiện ngoài dữ liệu được cung cấp."
        ].join(" ")
      },
      answer_contract: {
        style: state.chatMode === "advanced" ? "prediction_pro" : "prediction_for_f0",
        pronouns: "mình/bạn",
        must_include: [
          "một kịch bản cơ sở có xác suất tương đối cao nhất theo dữ liệu",
          "một kịch bản tốt nếu giá vượt vùng cản kèm khối lượng",
          "một kịch bản xấu nếu thủng vùng đỡ",
          "các mốc cần quan sát: hỗ trợ, kháng cự, MA20/MA50, RSI hoặc khối lượng",
          "câu nhắc rằng đây là kịch bản điều kiện, không phải khuyến nghị mua bán chắc chắn"
        ],
        must_not_include: [
          "khẳng định chắc chắn giá sẽ đạt một mức cụ thể",
          "hô mua, hô bán, all-in, cắt lỗ bắt buộc",
          "tin tức/vĩ mô không có trong payload"
        ]
      }
    };
  }

  function buildClusterDeepDivePayload(result, query) {
    const symbol = normalizeTicker(result.symbol) || result.symbol;
    const clusterBars = (result.clusterBars || []).filter(Boolean);
    const end = result.end || clusterBars[clusterBars.length - 1] || null;
    const rawTimeframe = result.timeframe || DEFAULT_TIMEFRAME;
    const displayTimeframe = getClusterDisplayTimeframe(rawTimeframe);
    const news = getUsableNewsForAi(result.news, symbol);
    const historyBars = (result.context?.analysisHistory || clusterBars)
      .filter(Boolean)
      .filter((bar) => !end || Date.parse(bar.timestamp) <= Date.parse(end.timestamp))
      .slice(-AI_HISTORY_BARS);
    const market = result.context?.marketContext || calculateMarketContext(historyBars, end);
    const clusterStats = buildClusterStats(historyBars, clusterBars);
    const battleContext = result.battleContext || buildClusterBattleContext(clusterBars, historyBars, market);

    return {
      schema_version: "finpilot-chat-cluster-v1",
      question: query,
      conversation_context: buildConversationContextForAi(),
      symbol,
      timeframe: rawTimeframe,
      display_timeframe: displayTimeframe,
      timeframe_instruction: "When answering cluster analysis, do not translate numeric timeframe values like 1 or 5 into 1 minute/5 minutes. If the UI timeframe is not explicit, say 'cum nen dang chon' or 'bieu do dang hien thi'.",
      selected_cluster: {
        start_candle: compactCandle(result.start || clusterBars[0], symbol),
        end_candle: compactCandle(end, symbol),
        bar_count: clusterBars.length,
        bars: clusterBars.map((bar) => compactCandle(bar, symbol))
      },
      battle_context: battleContext,
      history_context: {
        bars: historyBars.map((bar) => compactCandle(bar, symbol)),
        summary: buildHistorySummary(historyBars, end, market),
        similar_past_clusters: findSimilarPastClusters(historyBars, clusterBars)
      },
      computed_context: {
        ...market,
        cluster_stats: clusterStats
      },
      news_context: {
        status: news.length > 0 ? "available_news" : "disabled_demo",
        available_items: news.length,
        items: news.slice(0, 5).map((item) => ({
          published_at: item.published_at,
          source_name: item.source_name,
          title: item.title,
          summary: item.summary,
          category: item.category || "unknown",
          relevance: item.relevance || "unknown",
          source_url: item.source_url || null
        })),
        instruction: [
          news.length > 0
            ? "Chỉ dùng tin có trong items và có published_at không sau end_candle."
            : "Không có news item được gửi trong payload này.",
          "Phân tích theo giá, khối lượng, xu hướng, MA/RSI, vùng hỗ trợ/kháng cự, cụm nến tương tự và news_context nếu có.",
          "Nếu tin có relevance indirect hoặc category sentiment_non_financial, chỉ gọi là yếu tố tâm lý phụ, không được nói là nguyên nhân chắc chắn.",
          "Không nhắc kho tin tức, bảo trì, bản demo hoặc câu 'không có tin tức'.",
          "Không bịa tin tức, vĩ mô, lãnh đạo, kết quả kinh doanh hoặc sự kiện ngoài dữ liệu được cung cấp."
        ].join(" ")
      },
      answer_contract: {
        style: state.chatMode === "advanced" ? "cluster_deep_dive_pro" : "cluster_deep_dive_f0",
        pronouns: "mình/bạn",
        must_include: [
          ...(news.some((item) => ["direct", "market_context"].includes(item.relevance)) ? ["nếu có tin trực tiếp/rõ ràng thì nhắc ngắn gọn như bối cảnh phụ, không coi là nguyên nhân chắc chắn"] : []),
          "bắt đầu từ battle_context: bên nào tạm chiếm ưu thế, cường độ tranh chấp và thế trận thay đổi ra sao",
          "nêu bằng chứng quan sát được từ thân nến, râu nến, vị trí đóng cửa và khối lượng",
          "nêu điều kiện xác nhận và điều kiện bác bỏ kết luận",
          "so sánh cụm được chọn với 180 nến bối cảnh",
          "nhận xét khối lượng của cả cụm so với trung bình",
          "một câu hỏi gợi mở ở cuối"
        ],
        must_not_include: [
          "khuyến nghị mua bán chắc chắn",
          "tin tức/vĩ mô không có trong payload",
          "khớp lệnh hiện tại để giải thích cụm nến quá khứ",
          "khẳng định cá mập, tổ chức hoặc một chủ thể cụ thể đang thao túng chỉ từ OHLCV"
        ]
      }
    };
  }

  function getClusterDisplayTimeframe(timeframe) {
    const value = String(timeframe || "").trim().toUpperCase();
    if (!value || /^\d+$/.test(value)) {
      return "biểu đồ đang hiển thị";
    }
    return value;
  }

  function buildDeepDivePayload(result, query) {
    const context = result.context || {};
    const selected = context.selected || null;
    const symbol = normalizeTicker(result.symbol) || result.symbol;
    const news = getUsableNewsForAi(result.news, symbol);
    const historyBars = (context.analysisHistory || context.candles || [])
      .filter(Boolean)
      .filter((bar) => !selected || Date.parse(bar.timestamp) <= Date.parse(selected.timestamp))
      .slice(-AI_HISTORY_BARS);
    const localWindow = (context.candles || [])
      .filter(Boolean)
      .filter((bar) => !selected || Date.parse(bar.timestamp) <= Date.parse(selected.timestamp))
      .slice(-15);
    const market = context.marketContext || calculateMarketContext(historyBars, selected);
    const battleContext = context.battleContext || buildCandleBattleContext({
      ...context,
      selected,
      analysisHistory: historyBars,
      marketContext: market
    });

    return {
      schema_version: "finpilot-chat-deep-dive-v1",
      question: query,
      conversation_context: buildConversationContextForAi(),
      symbol,
      timeframe: context.timeframe || selected?.timeframe || DEFAULT_TIMEFRAME,
      date_context: {
        requested_date: context.requestedDateKey || (selected?.timestamp ? localDateKey(selected.timestamp) : null),
        matched_date: context.matchedDateKey || (selected?.timestamp ? localDateKey(selected.timestamp) : null),
        nearest_session_used: Boolean(context.nearestSessionUsed),
        instruction: context.nearestSessionUsed
          ? "Ngày người dùng hỏi không có nến đúng ngày trong chart memory; hãy nói rõ đang dùng phiên giao dịch gần nhất thay vì nói như đúng ngày đó."
          : "Dữ liệu khớp đúng ngày người dùng hỏi."
      },
      selected_candle: compactCandle(selected, symbol),
      battle_context: battleContext,
      local_window: localWindow.map((bar) => compactCandle(bar, symbol)),
      history_context: {
        bars: historyBars.map((bar) => compactCandle(bar, symbol)),
        summary: buildHistorySummary(historyBars, selected, market),
        similar_past_patterns: findSimilarPastPatterns(historyBars, selected)
      },
      computed_context: {
        ...market,
        selected_stats: buildSelectedCandleStats(historyBars, selected),
        local_summary: buildLocalHistoricalAnswer(result)
      },
      news_context: {
        status: news.length > 0 ? "available_news" : "disabled_demo",
        available_items: news.length,
        items: news.slice(0, 3).map((item) => ({
          published_at: item.published_at,
          source_name: item.source_name,
          title: item.title,
          summary: item.summary,
          category: item.category || "unknown",
          relevance: item.relevance || "unknown",
          source_url: item.source_url || null
        })),
        instruction: [
          "Chỉ dùng tin có trong items và có published_at không sau selected_candle.",
          "Tin relevance indirect hoặc category sentiment_non_financial chỉ được gọi là yếu tố tâm lý phụ, không được nói là nguyên nhân chắc chắn.",
          "Nếu items rỗng, chỉ phân tích theo giá, khối lượng, xu hướng, MA/RSI và vùng hỗ trợ/kháng cự.",
          "Không bịa tin tức, vĩ mô, lãnh đạo, kết quả kinh doanh hoặc sự kiện ngoài dữ liệu được cung cấp."
        ].join(" ")
      },
      answer_contract: {
        style: "deep_dive_f0",
        pronouns: "mình/bạn",
        must_include: [
          ...(news.some((item) => ["direct", "market_context"].includes(item.relevance)) ? ["nếu có tin trực tiếp/rõ ràng thì nhắc ngắn gọn như bối cảnh phụ và phân biệt với tin tâm lý phụ"] : []),
          "bắt đầu từ battle_context và giải thích bên mua/bên bán đang tranh chấp thế nào",
          "tách rõ điều quan sát được và phần suy luận",
          "nêu điều kiện xác nhận và điều kiện bác bỏ kết luận",
          "so sánh phiên được hỏi với bối cảnh 180 nến nếu đủ dữ liệu",
          "nhận xét khối lượng so với trung bình/lịch sử",
          "nhận xét hỗ trợ/kháng cự hoặc MA/RSI nếu có",
          "một câu hỏi gợi mở ở cuối"
        ],
        must_not_include: [
          "khuyến nghị mua bán chắc chắn",
          "tin tức/vĩ mô không có trong payload",
          "khớp lệnh hiện tại để giải thích nến quá khứ",
          "khẳng định cá mập, tổ chức hoặc một chủ thể cụ thể đang thao túng chỉ từ OHLCV"
        ]
      }
    };
  }

  function compactCandle(bar, symbolOverride = null) {
    if (!bar) {
      return null;
    }
    return {
      timestamp: bar.timestamp,
      symbol: symbolOverride || bar.symbol,
      timeframe: bar.timeframe,
      open: roundMarketValue(bar.open),
      high: roundMarketValue(bar.high),
      low: roundMarketValue(bar.low),
      close: roundMarketValue(bar.close),
      volume: roundMarketValue(bar.volume)
    };
  }

  function buildHistorySummary(historyBars, selected, market) {
    const bars = Array.isArray(historyBars) ? historyBars.filter(Boolean) : [];
    const closes = bars.map((bar) => bar.close).filter(isFiniteNumber);
    const volumes = bars.map((bar) => bar.volume).filter(isFiniteNumber);
    const first = bars[0] || null;
    const last = bars[bars.length - 1] || null;
    const selectedStats = buildSelectedCandleStats(bars, selected);
    const highestClose = closes.length ? Math.max(...closes) : null;
    const lowestClose = closes.length ? Math.min(...closes) : null;
    const averageVolume = averageFinite(volumes);

    return {
      lookback_bars: bars.length,
      from: first?.timestamp || null,
      to: last?.timestamp || null,
      close_change_percent: first && last && first.close
        ? roundMarketValue(((last.close - first.close) / first.close) * 100)
        : null,
      highest_close: roundMarketValue(highestClose),
      lowest_close: roundMarketValue(lowestClose),
      average_volume: roundMarketValue(averageVolume),
      selected_volume_percentile: selectedStats.volume_percentile_lookback,
      selected_move_percent: selectedStats.move_percent,
      trend_label: market?.trend_label || "Chưa đủ dữ liệu",
      nearest_support: market?.nearest_support ?? null,
      nearest_resistance: market?.nearest_resistance ?? null,
      rsi14: market?.rsi14 ?? null,
      ma20: market?.ma20 ?? null,
      ma50: market?.ma50 ?? null
    };
  }

  function buildSelectedCandleStats(historyBars, selected) {
    if (!selected) {
      return {
        move_percent: null,
        range_percent: null,
        volume_ratio20: null,
        volume_percentile_lookback: null,
        candle_shape: "unknown"
      };
    }

    const bars = Array.isArray(historyBars) ? historyBars.filter(Boolean) : [];
    const selectedIndex = bars.findIndex((bar) => bar.timestamp === selected.timestamp);
    const priorBars = selectedIndex >= 0 ? bars.slice(0, selectedIndex) : bars.slice(0, -1);
    const priorVolume20 = averageFinite(priorBars.slice(-20).map((bar) => bar.volume));
    const volumes = priorBars.map((bar) => bar.volume).filter(isFiniteNumber);
    const movePercent = selected.open ? ((selected.close - selected.open) / selected.open) * 100 : null;
    const rangePercent = selected.open ? ((selected.high - selected.low) / selected.open) * 100 : null;
    const volumeRatio20 = priorVolume20 && isFiniteNumber(selected.volume)
      ? selected.volume / priorVolume20
      : null;

    return {
      move_percent: roundMarketValue(movePercent),
      range_percent: roundMarketValue(rangePercent),
      volume_ratio20: roundMarketValue(volumeRatio20),
      volume_percentile_lookback: calculatePercentileRank(volumes, selected.volume),
      candle_shape: classifyCandleShape(selected)
    };
  }

  function findSimilarPastPatterns(historyBars, selected) {
    if (!selected || !Array.isArray(historyBars) || historyBars.length < 25) {
      return [];
    }

    const selectedStats = buildSelectedCandleStats(historyBars, selected);
    const selectedMove = selectedStats.move_percent;
    const selectedVolumeRatio = selectedStats.volume_ratio20;
    const selectedShape = selectedStats.candle_shape;
    const selectedTime = Date.parse(selected.timestamp);
    const candidates = [];

    for (let index = 20; index < historyBars.length - 1; index += 1) {
      const bar = historyBars[index];
      if (!bar || Date.parse(bar.timestamp) >= selectedTime || bar.timestamp === selected.timestamp) {
        continue;
      }

      const stats = buildSelectedCandleStats(historyBars.slice(0, index + 1), bar);
      if (stats.move_percent === null) {
        continue;
      }

      const moveDistance = Math.abs(Math.abs(stats.move_percent) - Math.abs(selectedMove || 0));
      const volumeDistance = selectedVolumeRatio !== null && stats.volume_ratio20 !== null
        ? Math.abs(stats.volume_ratio20 - selectedVolumeRatio)
        : 0.8;
      const directionPenalty = Math.sign(stats.move_percent || 0) === Math.sign(selectedMove || 0) ? 0 : 1.4;
      const shapePenalty = stats.candle_shape === selectedShape ? 0 : 0.5;
      const score = moveDistance + volumeDistance + directionPenalty + shapePenalty;
      const nextBar = historyBars[index + 1] || null;

      candidates.push({
        timestamp: bar.timestamp,
        move_percent: stats.move_percent,
        volume_ratio20: stats.volume_ratio20,
        candle_shape: stats.candle_shape,
        next_bar_change_percent: nextBar && bar.close
          ? roundMarketValue(((nextBar.close - bar.close) / bar.close) * 100)
          : null,
        score: roundMarketValue(score)
      });
    }

    return candidates
      .sort((a, b) => a.score - b.score)
      .slice(0, 3);
  }

  function buildClusterStats(historyBars, clusterBars) {
    const bars = (clusterBars || []).filter(Boolean)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    if (bars.length === 0) {
      return {
        bar_count: 0,
        change_percent: null,
        range_percent: null,
        total_volume: null,
        average_volume: null,
        volume_ratio20: null,
        up_bars: 0,
        down_bars: 0,
        flat_bars: 0,
        cluster_label: "unknown"
      };
    }

    const first = bars[0];
    const last = bars[bars.length - 1];
    const highs = bars.map((bar) => bar.high).filter(isFiniteNumber);
    const lows = bars.map((bar) => bar.low).filter(isFiniteNumber);
    const volumes = bars.map((bar) => bar.volume).filter(isFiniteNumber);
    const clusterStartTime = Date.parse(first.timestamp);
    const priorBars = (historyBars || [])
      .filter((bar) => bar && Date.parse(bar.timestamp) < clusterStartTime);
    const priorVolume20 = averageFinite(priorBars.slice(-20).map((bar) => bar.volume));
    const averageVolume = averageFinite(volumes);
    const totalVolume = volumes.reduce((sum, value) => sum + value, 0);
    const changePercent = first.open ? ((last.close - first.open) / first.open) * 100 : null;
    const highest = highs.length ? Math.max(...highs) : null;
    const lowest = lows.length ? Math.min(...lows) : null;
    const rangePercent = first.open && highest !== null && lowest !== null
      ? ((highest - lowest) / first.open) * 100
      : null;
    const upBars = bars.filter((bar) => bar.close > bar.open).length;
    const downBars = bars.filter((bar) => bar.close < bar.open).length;
    const flatBars = bars.length - upBars - downBars;
    const volumeRatio20 = priorVolume20 && averageVolume ? averageVolume / priorVolume20 : null;

    return {
      bar_count: bars.length,
      from: first.timestamp,
      to: last.timestamp,
      change_percent: roundMarketValue(changePercent),
      range_percent: roundMarketValue(rangePercent),
      highest: roundMarketValue(highest),
      lowest: roundMarketValue(lowest),
      total_volume: roundMarketValue(totalVolume),
      average_volume: roundMarketValue(averageVolume),
      volume_ratio20: roundMarketValue(volumeRatio20),
      up_bars: upBars,
      down_bars: downBars,
      flat_bars: flatBars,
      cluster_label: classifyClusterPattern(changePercent, rangePercent, volumeRatio20, upBars, downBars, bars.length)
    };
  }

  function classifyClusterPattern(changePercent, rangePercent, volumeRatio20, upBars, downBars, count) {
    const change = Number(changePercent || 0);
    const range = Number(rangePercent || 0);
    const volumeRatio = Number(volumeRatio20 || 0);
    if (change <= -2 && downBars >= upBars && volumeRatio >= 1.1) {
      return "de_ban_ro";
    }
    if (change <= -1 && volumeRatio <= 0.8) {
      return "giam_can_cung";
    }
    if (change >= 2 && upBars >= downBars && volumeRatio >= 1.1) {
      return "but_pha_co_tien";
    }
    if (change >= 1 && volumeRatio <= 0.85) {
      return "hoi_yeu";
    }
    if (range <= 2 && count >= 4) {
      return "nen_gom_tich_luy";
    }
    return "giang_co";
  }

  function findSimilarPastClusters(historyBars, clusterBars) {
    const bars = (historyBars || []).filter(Boolean)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    const cluster = (clusterBars || []).filter(Boolean)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    const length = Math.min(12, Math.max(2, cluster.length));
    if (bars.length < length + 25 || cluster.length < 2) {
      return [];
    }

    const targetStats = buildClusterStats(bars, cluster);
    const firstClusterTime = Date.parse(cluster[0].timestamp);
    const candidates = [];
    for (let index = 20; index + length < bars.length; index += 1) {
      const slice = bars.slice(index, index + length);
      if (Date.parse(slice[slice.length - 1].timestamp) >= firstClusterTime) {
        continue;
      }

      const stats = buildClusterStats(bars.slice(0, index + length), slice);
      const changeDistance = Math.abs((stats.change_percent || 0) - (targetStats.change_percent || 0));
      const volumeDistance = Math.abs((stats.volume_ratio20 || 1) - (targetStats.volume_ratio20 || 1)) * 2;
      const directionPenalty = Math.sign(stats.change_percent || 0) === Math.sign(targetStats.change_percent || 0) ? 0 : 2;
      const labelPenalty = stats.cluster_label === targetStats.cluster_label ? 0 : 0.8;
      const score = changeDistance + volumeDistance + directionPenalty + labelPenalty;
      const nextBars = bars.slice(index + length, index + length + 3);
      const nextChange = nextBars.length && slice[slice.length - 1].close
        ? ((nextBars[nextBars.length - 1].close - slice[slice.length - 1].close) / slice[slice.length - 1].close) * 100
        : null;

      candidates.push({
        from: slice[0].timestamp,
        to: slice[slice.length - 1].timestamp,
        bar_count: slice.length,
        cluster_label: stats.cluster_label,
        change_percent: stats.change_percent,
        volume_ratio20: stats.volume_ratio20,
        next_3_bar_change_percent: roundMarketValue(nextChange),
        score: roundMarketValue(score)
      });
    }

    return candidates
      .sort((a, b) => a.score - b.score)
      .slice(0, 3);
  }

  function buildLocalClusterAnswer(result) {
    const stats = buildClusterStats(result.context?.analysisHistory || [], result.clusterBars || []);
    const market = result.context?.marketContext || {};
    const battle = result.battleContext || buildClusterBattleContext(
      result.clusterBars || [],
      result.context?.analysisHistory || [],
      market
    );
    const startText = formatCandleTimestamp(result.start?.timestamp, result.timeframe || DEFAULT_TIMEFRAME);
    const endText = formatCandleTimestamp(result.end?.timestamp, result.timeframe || DEFAULT_TIMEFRAME);
    const direction = (stats.change_percent || 0) >= 0 ? "tăng" : "giảm";
    const labelMap = {
      de_ban_ro: "bên bán đang đè khá rõ",
      giam_can_cung: "giá giảm nhưng lực bán có dấu hiệu cạn",
      but_pha_co_tien: "dòng tiền đang kéo giá lên",
      hoi_yeu: "nhịp hồi còn yếu vì thiếu khối lượng",
      nen_gom_tich_luy: "giá đang gom nền/tích lũy",
      giang_co: "hai bên mua bán đang giằng co"
    };

    return [
      battle?.available
        ? `${battle.label}. ${battle.interpretation}`
        : `Cụm ${stats.bar_count} nến từ ${startText} tới ${endText} nghiêng về: ${labelMap[stats.cluster_label] || "chưa rõ phe thắng"}.`,
      `Quan sát: cả cụm ${direction} ${Math.abs(stats.change_percent || 0).toFixed(2)}%, khối lượng bình quân bằng ${formatIndicator(stats.volume_ratio20)} lần nền 20 nến trước.`,
      battle?.confirmation?.label ? `Xác nhận khi ${battle.confirmation.label.toLowerCase()}.` : null,
      battle?.invalidation?.label ? `Kết luận bị bác bỏ khi ${battle.invalidation.label.toLowerCase()}.` : null,
      "Bạn muốn mình soi kỹ nến nào đã làm lợi thế đổi bên trong cụm này?"
    ].filter(Boolean).join(" ");
  }

  function buildLocalPredictionScenarios(historyBars, recentBars, market) {
    const bars = (historyBars || []).filter(Boolean);
    const recent = (recentBars || []).filter(Boolean);
    const last = recent[recent.length - 1] || bars[bars.length - 1] || null;
    const close = last?.close ?? null;
    const support = firstFinite(market?.nearest_support);
    const resistance = firstFinite(market?.nearest_resistance);
    const ma20 = firstFinite(market?.ma20);
    const ma50 = firstFinite(market?.ma50);
    const rsi = firstFinite(market?.rsi14);
    const stats = buildClusterStats(bars, recent);
    const weakBelowMa20 = close !== null && ma20 !== null && close < ma20;
    const strongAboveMa20 = close !== null && ma20 !== null && close >= ma20;
    const nearSupport = close !== null && support !== null && Math.abs(close - support) / Math.max(0.0001, close) <= 0.025;
    const nearResistance = close !== null && resistance !== null && Math.abs(resistance - close) / Math.max(0.0001, close) <= 0.035;
    const volumeHot = firstFinite(stats.volume_ratio20, 1) >= 1.15;

    const baseLabel = weakBelowMa20 || stats.cluster_label === "hoi_yeu"
      ? "Đi ngang yếu hoặc hồi kỹ thuật ngắn"
      : strongAboveMa20 && stats.change_percent > 0
        ? "Giữ nhịp hồi nếu không mất MA20"
        : "Giằng co chờ xác nhận";
    const baseReason = [
      market?.trend_label ? `xu hướng ${market.trend_label}` : null,
      ma20 !== null ? `giá ${weakBelowMa20 ? "dưới" : "quanh/trên"} MA20` : null,
      rsi !== null ? `RSI ${formatIndicator(rsi)}` : null,
      volumeHot ? "khối lượng đang cao hơn nền" : "khối lượng chưa quá bùng nổ"
    ].filter(Boolean).join(", ");

    return {
      base_case: {
        label: baseLabel,
        probability_hint: "cao nhất theo dữ liệu hiện có",
        reason: baseReason || "dữ liệu chưa đủ mạnh để nghiêng hẳn về một phía",
        watch: support !== null && resistance !== null
          ? `theo dõi biên ${formatPrice(support)} - ${formatPrice(resistance)}`
          : "theo dõi phản ứng giá và khối lượng vài phiên tới"
      },
      bull_case: {
        label: "Kịch bản tốt",
        trigger: resistance !== null
          ? `giá vượt vùng cản ${formatPrice(resistance)} kèm khối lượng cao hơn trung bình`
          : ma20 !== null
            ? `giá lấy lại MA20 ${formatPrice(ma20)} kèm khối lượng tăng`
            : "giá tăng tiếp kèm khối lượng tăng rõ",
        meaning: nearResistance
          ? "nếu vượt được vùng đang bị bán ra, lực mua đáng tin hơn"
          : "cần có tiền mới đẩy giá lên, không chỉ hồi nhẹ"
      },
      bear_case: {
        label: "Kịch bản xấu",
        trigger: support !== null
          ? `giá thủng vùng đỡ ${formatPrice(support)} kèm khối lượng lớn`
          : ma50 !== null
            ? `giá rơi dưới MA50 ${formatPrice(ma50)}`
            : "giá giảm mạnh kèm khối lượng tăng",
        meaning: nearSupport
          ? "nếu vùng đang được đỡ bị phá, bên bán có thể thắng thêm một nhịp"
          : "áp lực bán được xác nhận rõ hơn"
      },
      invalidation: {
        rule: "Nếu giá đi ngược điều kiện xác nhận, bỏ kịch bản đó và đọc lại dữ liệu mới.",
        current_close: close,
        ma20,
        ma50,
        rsi14: rsi,
        support,
        resistance
      }
    };
  }

  function buildLocalPredictionAnswer(result) {
    const market = result.context?.marketContext || {};
    const scenarios = buildLocalPredictionScenarios(
      result.context?.analysisHistory || [],
      result.clusterBars || [],
      market
    );
    const endText = formatCandleTimestamp(result.end?.timestamp, result.timeframe || DEFAULT_TIMEFRAME);
    return [
      `Với ${result.symbol} tại ${endText}, mình không dự đoán kiểu chắc thắng; mình dựng kịch bản điều kiện.`,
      `Cơ sở hiện tại: ${scenarios.base_case.label}. Lý do là ${scenarios.base_case.reason || "dữ liệu còn giằng co"}, nên ${scenarios.base_case.watch}.`,
      `Kịch bản tốt xảy ra khi ${scenarios.bull_case.trigger}. Kịch bản xấu cần cảnh giác nếu ${scenarios.bear_case.trigger}. Bạn muốn mình theo dõi kịch bản nào sát hơn: vượt cản hay thủng hỗ trợ?`
    ].join(" ");
  }

  function classifyCandleShape(bar) {
    if (!bar || !isFiniteNumber(bar.open) || !isFiniteNumber(bar.high) || !isFiniteNumber(bar.low) || !isFiniteNumber(bar.close)) {
      return "unknown";
    }
    const range = Math.max(0.000001, bar.high - bar.low);
    const body = Math.abs(bar.close - bar.open);
    const upperWick = bar.high - Math.max(bar.open, bar.close);
    const lowerWick = Math.min(bar.open, bar.close) - bar.low;
    const bodyRatio = body / range;

    if (bodyRatio <= 0.22) {
      return "doji_luong_lu";
    }
    if (lowerWick / range >= 0.42 && bar.close >= bar.open) {
      return "rut_chan_hoi_phuc";
    }
    if (upperWick / range >= 0.42 && bar.close <= bar.open) {
      return "bi_ban_nguoc";
    }
    if (bar.close > bar.open) {
      return bodyRatio >= 0.58 ? "nen_xanh_manh" : "nen_xanh";
    }
    return bodyRatio >= 0.58 ? "nen_do_manh" : "nen_do";
  }

  function calculatePercentileRank(values, value) {
    const numbers = (values || []).filter(isFiniteNumber).sort((a, b) => a - b);
    if (!numbers.length || !isFiniteNumber(value)) {
      return null;
    }
    const belowOrEqual = numbers.filter((candidate) => candidate <= value).length;
    return roundMarketValue((belowOrEqual / numbers.length) * 100);
  }

  async function askAiForGeneralChat(query, streamHooks = null) {
    const message = {
        type: "FINPILOT_CHAT",
        mode: "general",
        payload: {
          question: query,
          current_symbol: state.activeSymbol,
          current_timeframe: inferCurrentTimeframe(),
          conversation_context: buildConversationContextForAi()
        },
        cacheKey: ["chat-general", query].join("|")
      };
    try {
      let response;
      if (streamHooks) {
        try {
          response = await sendRuntimeStreamMessage(message, streamHooks);
        } catch (streamError) {
          console.warn("[FinPilot] AI general stream failed, retrying without stream", streamError);
          streamHooks.onStatus?.("AI đang kết nối lại...", "Thử lại kết nối");
          response = await sendRuntimeMessage(message);
        }
      } else {
        response = await sendRuntimeMessage(message);
      }
      if (response?.ok && response.result?.answer) {
        return {
          text: response.result.answer,
          meta: `Trợ lý AI ${getExperienceModeCapabilities().label}`
        };
      }
    } catch (error) {
      console.warn("[FinPilot] AI general chat failed", error);
    }
    return null;
  }

  function buildLocalHistoricalAnswer(result) {
    const selected = result.context?.selected;
    const market = result.context?.marketContext || {};
    const analysis = result.analysis;
    if (!selected || !analysis) {
      return "Mình chưa đủ OHLCV để kết luận.";
    }

    const movePercent = selected.open
      ? ((selected.close - selected.open) / selected.open) * 100
      : null;
    const moveText = movePercent !== null
      ? `${movePercent >= 0 ? "tăng" : "giảm"} ${Math.abs(movePercent).toFixed(2)}%`
      : "biến động chưa rõ";

    const battle = analysis.battle_context || result.context?.battleContext || buildCandleBattleContext(result.context);
    return [
      `Phiên ${formatCandleTimestamp(selected.timestamp, selected.timeframe || result.context.timeframe)} của ${result.symbol} ${moveText}.`,
      battle?.observation || null,
      analysis.nguyen_nhan_3_giay,
      battle?.confirmation?.label ? `Xác nhận khi ${battle.confirmation.label.toLowerCase()}.` : null,
      battle?.invalidation?.label ? `Kết luận bị bác bỏ khi ${battle.invalidation.label.toLowerCase()}.` : null
    ].filter(Boolean).join(" ");
  }

  function buildLiveMarketPressureAnswer(contextOverride = null) {
    const host = resolveDockHost();
    const context = contextOverride || collectIboardContext(host) || state.lastIboardContext || {};
    const price = context.priceContext || {};
    const orderBook = context.orderBook || {};
    const tape = context.tape || [];
    const bidVolume = sumOrderVolume(orderBook.bids);
    const askVolume = sumOrderVolume(orderBook.asks);
    const buyTape = sumTapeVolume(tape, "buy");
    const sellTape = sumTapeVolume(tape, "sell");
    const changePercent = firstFinite(price.changePercent, 0);
    const lastPrice = firstFinite(price.lastPrice);

    if (!bidVolume && !askVolume && tape.length === 0) {
      return "Mình chưa đọc được độ sâu thị trường/khớp lệnh trong modal hiện tại. Bạn mở modal mã cổ phiếu rồi hỏi lại để mình so bên mua - bên bán.";
    }

    const askDominant = askVolume > bidVolume * 1.25 || sellTape > buyTape * 1.25;
    const bidDominant = bidVolume > askVolume * 1.25 || buyTape > sellTape * 1.25;
    if (askDominant && changePercent <= 0) {
      return `Nghiêng về ép giá: bên bán đang dày hơn hoặc tape bán chủ động nhiều hơn. Giá ${formatPrice(lastPrice)}, dư mua ${formatCompactNumber(bidVolume)}, dư bán ${formatCompactNumber(askVolume)}.`;
    }
    if (bidDominant && changePercent >= -0.2) {
      return `Nghiêng về đỡ giá: bên mua đang kê tốt hơn hoặc tape mua chủ động nhỉnh hơn. Giá ${formatPrice(lastPrice)}, dư mua ${formatCompactNumber(bidVolume)}, dư bán ${formatCompactNumber(askVolume)}.`;
    }
    return `Đang giằng co: chưa thấy bên mua hoặc bên bán áp đảo rõ. Giá ${formatPrice(lastPrice)}, dư mua ${formatCompactNumber(bidVolume)}, dư bán ${formatCompactNumber(askVolume)}; nên nhìn thêm vài nhịp tape.`;
  }

  function hasLiveMarketDepth(context) {
    const orderBook = context?.orderBook || {};
    const tape = context?.tape || [];
    return Boolean(
      sumOrderVolume(orderBook.bids) ||
      sumOrderVolume(orderBook.asks) ||
      tape.length > 0
    );
  }

  function findWatchlistItemForSymbol(scan, symbol) {
    const normalized = normalizeTicker(symbol);
    if (!normalized) {
      return null;
    }
    return (scan?.items || []).find((item) => normalizeTicker(item.symbol) === normalized) || null;
  }

  function buildWatchlistRowInvestigationAnswer(row) {
    const symbol = normalizeTicker(row?.symbol) || "Mã này";
    const price = formatPrice(row?.matched_price);
    const change = isFiniteNumber(row?.change_percent)
      ? `${row.change_percent > 0 ? "+" : ""}${roundMarketValue(row.change_percent)}%`
      : "chưa rõ %";
    const volume = isFiniteNumber(row?.volume) ? formatCompactNumber(row.volume) : "chưa rõ";
    const bid = isFiniteNumber(row?.bid_volume) ? formatCompactNumber(row.bid_volume) : "--";
    const ask = isFiniteNumber(row?.ask_volume) ? formatCompactNumber(row.ask_volume) : "--";
    const imbalance = isFiniteNumber(row?.imbalance) ? row.imbalance : null;
    const bidDominant = isFiniteNumber(row?.bid_volume) && isFiniteNumber(row?.ask_volume) && row.bid_volume > row.ask_volume * 1.45;
    const askDominant = isFiniteNumber(row?.bid_volume) && isFiniteNumber(row?.ask_volume) && row.ask_volume > row.bid_volume * 1.45;

    if (row?.label === "ep_gia") {
      if (bidDominant) {
        return `${symbol} hôm nay đang đỏ nhưng có cầu kê đỡ. Giá ở ${price}, biến động ${change}, khối lượng ${volume}; dư mua ${bid} lớn hơn dư bán ${ask}. Cách đọc hợp lý là bên bán vẫn đang gây áp lực lên giá, nhưng phía dưới có lực mua hấp thụ. Nên mở chart để xem vùng đỡ này giữ được bao lâu.`;
      }
      return `${symbol} hôm nay nghiêng về bị ép giá. Giá đang ở ${price}, biến động ${change}, khối lượng ${volume}. Dù dư mua ${bid} và dư bán ${ask} chỉ là ảnh chụp nhanh, nhịp giảm hiện tại cho thấy bên bán đang gây áp lực rõ hơn. Nên mở chart để xem vùng hỗ trợ gần nhất còn giữ được không.`;
    }
    if (row?.label === "do_gia") {
      if (askDominant) {
        return `${symbol} hôm nay đang xanh nhưng gặp lực bán treo phía trên. Giá ở ${price}, biến động ${change}, khối lượng ${volume}; dư mua ${bid}, dư bán ${ask}. Đây là trạng thái được kéo lên nhưng chưa thật thoáng, cần mở chart xem giá có vượt được vùng bán ra không.`;
      }
      return `${symbol} hôm nay nghiêng về được đỡ hoặc được kéo. Giá đang ở ${price}, biến động ${change}, khối lượng ${volume}. Dư mua ${bid}, dư bán ${ask}; độ lệch lệnh ${formatIndicator(imbalance)} cho thấy bên mua đang có phần chủ động hơn. Nên mở chart để xem lực đỡ này có đi kèm nến và khối lượng đủ tốt không.`;
    }
    if (row?.label === "giang_co") {
      return `${symbol} hôm nay đang giằng co. Giá ở ${price}, biến động ${change}, khối lượng ${volume}; dư mua ${bid}, dư bán ${ask}. Chưa thấy phe mua hoặc phe bán áp đảo rõ, nên cần xem thêm chart và vài nhịp khớp lệnh mới kết luận được.`;
    }
    return `${symbol} hôm nay chưa có tín hiệu thật rõ trên bảng điện. Giá ở ${price}, biến động ${change}, khối lượng ${volume}; dư mua ${bid}, dư bán ${ask}. Mình xem đây là mã cần theo dõi thêm, chưa nên kết luận chỉ từ một ảnh chụp bảng giá.`;
  }

  async function scanVisibleWatchlistV2() {
    const scanResult = await runWatchlistScannerAdaptersV2();
    const ranked = scanResult.items
      .sort((a, b) => watchlistPriorityV2(a) - watchlistPriorityV2(b))
      .map((item, index) => enrichWatchlistRankItemV2(item, index));

    return {
      captured_at: new Date().toISOString(),
      item_count: ranked.length,
      source: scanResult.source,
      quality: scanResult.quality,
      diagnostics: scanResult.diagnostics,
      items: ranked.slice(0, 40),
      note: "Heuristic local scan from visible SSI board DOM; not licensed market feed."
    };
  }

  function enrichWatchlistRankItemV2(item, index) {
    const changeMagnitude = Math.min(7, Math.abs(Number(item.change_percent) || 0));
    const imbalanceMagnitude = Math.min(1, Math.abs(Number(item.imbalance) || 0));
    const directionalBase = ["ep_gia", "do_gia"].includes(item.label)
      ? 20
      : item.label === "giang_co"
        ? 10
        : 4;
    const rankScore = Math.max(0, Math.min(99, Math.round(
      directionalBase + changeMagnitude * 8 + imbalanceMagnitude * 18
    )));
    const hasPrice = isFiniteNumber(item.matched_price);
    const hasDepth = isFiniteNumber(item.bid_volume) || isFiniteNumber(item.ask_volume);
    const confidence = hasPrice && hasDepth ? "medium" : hasPrice ? "low" : "very_low";
    return {
      ...item,
      rank: index + 1,
      rank_score: rankScore,
      confidence,
      explanation: buildWatchlistExplanationV2(item, confidence)
    };
  }

  function buildWatchlistExplanationV2(item, confidence) {
    const label = item?.label || "theo_doi";
    const confidenceText = confidence === "medium"
      ? "đọc được giá và độ sâu thị trường"
      : confidence === "low"
        ? "mới đọc chắc giá, độ sâu còn thiếu"
        : "dữ liệu đọc được còn mỏng";
    const direction = label === "ep_gia"
      ? "nghiêng về bị ép giá"
      : label === "do_gia"
        ? "nghiêng về được đỡ/kéo"
        : label === "giang_co"
          ? "đang giằng co"
          : "chưa có tín hiệu rõ";
    return `${direction}; ${confidenceText}. ${item?.reason || ""}`.trim();
  }

  async function runWatchlistScannerAdaptersV2() {
    const adapters = [
      {
        name: "ssi_ag_grid_scroll",
        run: scanAgGridWatchlistRowsV2,
        minItems: 18
      },
      {
        name: "ssi_ag_grid_rendered",
        run: () => scanAgGridRenderedRowsOnlyV2(),
        minItems: 10
      },
      {
        name: "generic_text_rows",
        run: () => scanVisibleWatchlist().items || [],
        minItems: 8
      }
    ];
    const diagnostics = [];
    let best = { source: "none", items: [], quality: "empty", score: 0 };

    for (const adapter of adapters) {
      let items = [];
      let error = "";
      const startedAt = performance.now();
      try {
        items = normalizeWatchlistScanItemsV2(await adapter.run());
      } catch (scanError) {
        error = scanError?.message || String(scanError);
      }
      const elapsedMs = Math.round(performance.now() - startedAt);
      const score = scoreWatchlistScanV2(items, adapter.minItems);
      diagnostics.push({
        adapter: adapter.name,
        item_count: items.length,
        elapsed_ms: elapsedMs,
        score,
        error
      });
      if (score > best.score) {
        best = {
          source: adapter.name,
          items,
          quality: classifyWatchlistScanQualityV2(items, adapter.minItems),
          score
        };
      }
      if (items.length >= adapter.minItems && score >= 70) {
        break;
      }
    }

    return {
      source: best.source,
      items: best.items,
      quality: best.quality,
      diagnostics
    };
  }

  function scanAgGridRenderedRowsOnlyV2() {
    const seen = new Set();
    const items = [];
    collectRenderedAgGridRowsV2(seen, items);
    return items;
  }

  function normalizeWatchlistScanItemsV2(items) {
    const seen = new Set();
    return (Array.isArray(items) ? items : [])
      .map((item) => ({
        ...item,
        symbol: normalizeTicker(item?.symbol),
        label: item?.label || "theo_doi"
      }))
      .filter((item) => {
        if (!item.symbol || seen.has(item.symbol) || isIgnoredWatchlistSymbolV2(item.symbol)) {
          return false;
        }
        seen.add(item.symbol);
        return true;
      });
  }

  function scoreWatchlistScanV2(items, minItems) {
    if (!items.length) {
      return 0;
    }
    const countScore = Math.min(45, Math.round((items.length / Math.max(1, minItems)) * 45));
    const priceCount = items.filter((item) => isFiniteNumber(item.matched_price)).length;
    const depthCount = items.filter((item) => isFiniteNumber(item.bid_volume) || isFiniteNumber(item.ask_volume)).length;
    const labelCount = items.filter((item) => item.label && item.label !== "theo_doi").length;
    return Math.min(100, countScore
      + Math.round((priceCount / items.length) * 25)
      + Math.round((depthCount / items.length) * 20)
      + Math.round((labelCount / items.length) * 10));
  }

  function classifyWatchlistScanQualityV2(items, minItems) {
    const score = scoreWatchlistScanV2(items, minItems);
    if (score >= 75) {
      return "good";
    }
    if (score >= 45) {
      return "partial";
    }
    return "low";
  }

  async function scanAgGridWatchlistRowsV2() {
    const seen = new Set();
    const items = [];
    collectRenderedAgGridRowsV2(seen, items);

    const viewport = findMainAgGridViewportV2();
    if (viewport && viewport.scrollHeight > viewport.clientHeight + 8) {
      const originalScrollTop = viewport.scrollTop;
      const maxScrollTop = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      const step = Math.max(220, Math.floor(viewport.clientHeight * 0.78));
      const positions = [0, originalScrollTop, originalScrollTop + step, maxScrollTop]
        .filter((value) => Number.isFinite(value))
        .map((value) => Math.max(0, Math.min(maxScrollTop, Math.round(value))));
      const uniquePositions = Array.from(new Set(positions));

      try {
        for (const position of uniquePositions) {
          if (Math.abs(viewport.scrollTop - position) > 2) {
            viewport.scrollTop = position;
            viewport.dispatchEvent(new Event("scroll", { bubbles: true }));
            await waitFrameV2();
          }
          collectRenderedAgGridRowsV2(seen, items);
        }
      } finally {
        viewport.scrollTop = originalScrollTop;
        viewport.dispatchEvent(new Event("scroll", { bubbles: true }));
        await waitFrameV2();
      }
    }

    return items;
  }

  function collectRenderedAgGridRowsV2(seen, items) {
    const allRows = Array.from(document.querySelectorAll(".ag-row[row-index]"));
    const symbolCells = Array.from(document.querySelectorAll(".ag-cell[col-id='stockSymbol']"));

    for (const symbolCell of symbolCells) {
      const symbolRow = symbolCell.closest(".ag-row[row-index]");
      const rect = symbolRow?.getBoundingClientRect?.();
      if (!rect || rect.height < 8 || rect.width < 40 || rect.bottom < 240) {
        continue;
      }

      const symbol = normalizeText(symbolCell.innerText || symbolCell.textContent || "").match(/\b[A-Z]{3}\b/)?.[0];
      if (!symbol || seen.has(symbol) || isIgnoredWatchlistSymbolV2(symbol)) {
        continue;
      }

      const rowIndex = symbolRow.getAttribute("row-index");
      const peers = allRows.filter((row) => {
        const peerRect = row.getBoundingClientRect?.();
        return row.getAttribute("row-index") === rowIndex && peerRect && Math.abs(peerRect.top - rect.top) <= 3;
      });
      const read = (colId) => readAgCellTextV2(peers, colId);
      const bidVolume = sumFiniteV2([
        parseMarketNumber(read("best1BidVol")),
        parseMarketNumber(read("best2BidVol")),
        parseMarketNumber(read("best3BidVol"))
      ]);
      const askVolume = sumFiniteV2([
        parseMarketNumber(read("best1OfferVol")),
        parseMarketNumber(read("best2OfferVol")),
        parseMarketNumber(read("best3OfferVol"))
      ]);
      const matchedPrice = parseMarketNumber(read("matchedPrice"));
      const change = parseMarketNumber(read("priceChange"));
      const changePercent = parseMarketNumber(read("priceChangePercent"));
      const totalVolume = parseMarketNumber(read("nmTotalTradedQty"));
      const highest = parseMarketNumber(read("highest"));
      const lowest = parseMarketNumber(read("lowest"));
      const market = { bidVolume, askVolume, matchedPrice, change, totalVolume, highest, lowest };
      const label = classifyWatchlistRowV2(changePercent, market);

      seen.add(symbol);
      items.push({
        symbol,
        label,
        change_percent: roundMarketValue(changePercent),
        price_change: roundMarketValue(change),
        matched_price: roundMarketValue(matchedPrice),
        high: roundMarketValue(highest),
        low: roundMarketValue(lowest),
        volume: totalVolume,
        bid_volume: bidVolume,
        ask_volume: askVolume,
        imbalance: calculateOrderImbalanceV2(bidVolume, askVolume),
        reason: buildWatchlistReasonV2(label, changePercent, totalVolume, market)
      });
    }
  }

  function findMainAgGridViewportV2() {
    const viewports = Array.from(document.querySelectorAll(".ag-body-viewport"));
    return viewports
      .map((viewport) => {
        const rect = viewport.getBoundingClientRect?.();
        return { viewport, rect, score: (rect?.height || 0) + Math.max(0, viewport.scrollHeight - viewport.clientHeight) };
      })
      .filter(({ rect }) => rect && rect.bottom > 240 && rect.height > 180)
      .sort((a, b) => b.score - a.score)[0]?.viewport || null;
  }

  function waitFrameV2() {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) {
          return;
        }
        done = true;
        resolve();
      };
      requestAnimationFrame(finish);
      window.setTimeout(finish, 80);
    });
  }

  function readAgCellTextV2(rows, colId) {
    for (const row of rows) {
      const cell = row.querySelector(`.ag-cell[col-id="${colId}"]`);
      const text = normalizeText(cell?.innerText || cell?.textContent || "");
      if (text) {
        return text;
      }
    }
    return "";
  }

  function isIgnoredWatchlistSymbolV2(symbol) {
    return ["HOSE", "HNX", "UPCOM", "ETF", "VNINDEX", "VN30", "HNX30", "VNXALL"].includes(String(symbol || "").toUpperCase());
  }

  function sumFiniteV2(values) {
    const valid = values.filter(isFiniteNumber);
    if (!valid.length) {
      return null;
    }
    return valid.reduce((sum, value) => sum + value, 0);
  }

  function calculateOrderImbalanceV2(bidVolume, askVolume) {
    if (!isFiniteNumber(bidVolume) || !isFiniteNumber(askVolume) || bidVolume + askVolume <= 0) {
      return null;
    }
    return roundMarketValue((bidVolume - askVolume) / (bidVolume + askVolume));
  }

  function classifyWatchlistRowV2(changePercent, market = {}) {
    const bidVolume = market.bidVolume;
    const askVolume = market.askVolume;
    const bidDominant = isFiniteNumber(bidVolume) && isFiniteNumber(askVolume) && bidVolume > askVolume * 1.45;
    const askDominant = isFiniteNumber(bidVolume) && isFiniteNumber(askVolume) && askVolume > bidVolume * 1.45;

    if (isFiniteNumber(changePercent)) {
      if (changePercent <= -1.2 || (askDominant && changePercent <= 0.25)) {
        return "ep_gia";
      }
      if (changePercent >= 1.2 || (bidDominant && changePercent >= -0.25)) {
        return "do_gia";
      }
      if (Math.abs(changePercent) <= 0.25) {
        return "giang_co";
      }
    }
    return "theo_doi";
  }

  function watchlistPriorityV2(item) {
    const order = { ep_gia: 0, do_gia: 1, giang_co: 2, theo_doi: 3 };
    const base = order[item.label] ?? 9;
    const changeScore = Math.abs(Number(item.change_percent) || 0);
    const imbalanceScore = Math.abs(Number(item.imbalance) || 0) * 2;
    return base * 100 - changeScore - imbalanceScore;
  }

  function buildWatchlistReasonV2(label, changePercent, volume, market = {}) {
    const percent = isFiniteNumber(changePercent) ? `${changePercent > 0 ? "+" : ""}${roundMarketValue(changePercent)}%` : "chưa rõ %";
    const priceText = isFiniteNumber(market.matchedPrice) ? `giá ${formatPrice(market.matchedPrice)}` : "giá chưa rõ";
    const volumeText = isFiniteNumber(volume) ? `KL ${formatCompactNumber(volume)}` : "KL chưa rõ";
    const bidText = isFiniteNumber(market.bidVolume) ? `mua ${formatCompactNumber(market.bidVolume)}` : "";
    const askText = isFiniteNumber(market.askVolume) ? `bán ${formatCompactNumber(market.askVolume)}` : "";
    const depthText = [bidText, askText].filter(Boolean).join("/");
    const askDominant = isFiniteNumber(market.bidVolume) && isFiniteNumber(market.askVolume) && market.askVolume > market.bidVolume * 1.45;
    const bidDominant = isFiniteNumber(market.bidVolume) && isFiniteNumber(market.askVolume) && market.bidVolume > market.askVolume * 1.45;
    const labelText = label === "ep_gia"
      ? (bidDominant ? "giá giảm mạnh dù bên mua còn kê đỡ" : "áp lực bán nổi bật")
      : label === "do_gia"
        ? (askDominant ? "giá tăng mạnh nhưng bên bán treo dày" : "lực mua/đỡ giá nổi bật")
        : label === "giang_co"
          ? "hai bên còn giằng co"
          : "đưa vào danh sách theo dõi";
    return `${labelText}, ${priceText}, ${percent}, ${volumeText}${depthText ? `, ${depthText}` : ""}`;
  }

  function buildWatchlistScanAnswerV2(scan) {
    const items = scan.items || [];
    if (!items.length) {
      return "Mình chưa đọc được các dòng mã trên bảng giá. Bạn kéo bảng về vùng có mã cổ phiếu rõ ràng rồi bấm Quét bảng lại nhé.";
    }

    const pressure = items.filter((item) => item.label === "ep_gia").slice(0, 3);
    const support = items.filter((item) => item.label === "do_gia").slice(0, 3);
    const neutral = items.filter((item) => item.label === "giang_co").slice(0, 2);
    const line = (title, group) => group.length
      ? `${title}:\n${group.map((item) => `${item.rank}. ${item.symbol}: ${item.explanation || item.reason}`).join("\n")}`
      : "";
    const qualityText = scan.quality === "good"
      ? "đọc khá ổn"
      : scan.quality === "partial"
        ? "đọc được một phần"
        : "độ tin cậy thấp";

    return [
      `Quét được ${scan.item_count || items.length} mã từ ảnh chụp bảng điện hiện tại (${qualityText}).`,
      line("Nhóm bị ép giá cần soi thêm", pressure),
      line("Nhóm tăng/được kéo cần kiểm tra thêm", support),
      line("Nhóm giằng co", neutral),
      "Đây là ranking nhanh để chọn mã cần mở chart xem sâu hơn, không thay thế dữ liệu OHLCV đầy đủ."
    ].filter(Boolean).join("\n\n");
  }

  function scanVisibleWatchlist() {
    const rows = Array.from(document.querySelectorAll("tr, [role='row'], div[class*='row']"));
    const seen = new Set();
    const items = [];
    for (const row of rows) {
      const rect = row.getBoundingClientRect?.();
      if (!rect || rect.width < 120 || rect.height < 8 || rect.bottom < 0 || rect.top > window.innerHeight) {
        continue;
      }
      const text = normalizeText(row.innerText || row.textContent || "");
      const symbolMatch = text.match(/\b([A-Z]{3})\b/);
      const symbol = symbolMatch?.[1];
      if (!symbol || seen.has(symbol) || ["HOSE", "HNX", "UPCOM", "ETF", "VNINDEX"].includes(symbol)) {
        continue;
      }
      const percentMatch = text.match(/([+-]?\d{1,3}(?:[.,]\d+)?)\s*%/);
      const changePercent = percentMatch ? parseMarketNumber(percentMatch[1]) : null;
      const numbers = extractMarketNumberTokens(text).map((item) => item.value).filter(isFiniteNumber);
      const volume = numbers.length ? numbers[numbers.length - 1] : null;
      const label = classifyWatchlistRow(changePercent, volume, text);
      seen.add(symbol);
      items.push({
        symbol,
        label,
        change_percent: roundMarketValue(changePercent),
        volume,
        reason: buildWatchlistReason(label, changePercent, volume)
      });
      if (items.length >= 20) {
        break;
      }
    }

    const ranked = items.sort((a, b) => watchlistPriority(a) - watchlistPriority(b));
    return {
      captured_at: new Date().toISOString(),
      item_count: ranked.length,
      items: ranked.slice(0, 12),
      note: "Heuristic local scan from visible SSI board DOM; not licensed market feed."
    };
  }

  function classifyWatchlistRow(changePercent, volume, text) {
    const folded = foldText(text);
    if (isFiniteNumber(changePercent)) {
      if (changePercent <= -1.2) {
        return "ep_gia";
      }
      if (changePercent >= 1.2) {
        return "do_gia";
      }
      if (Math.abs(changePercent) <= 0.25) {
        return "giang_co";
      }
    }
    if (folded.includes("san") || folded.includes("giam")) {
      return "ep_gia";
    }
    if (folded.includes("tran") || folded.includes("tang")) {
      return "do_gia";
    }
    return "theo_doi";
  }

  function watchlistPriority(item) {
    const order = { ep_gia: 0, do_gia: 1, giang_co: 2, theo_doi: 3 };
    return order[item.label] ?? 9;
  }

  function buildWatchlistReason(label, changePercent, volume) {
    const percent = isFiniteNumber(changePercent) ? `${changePercent > 0 ? "+" : ""}${roundMarketValue(changePercent)}%` : "chưa rõ %";
    const volumeText = isFiniteNumber(volume) ? `KL ${formatCompactNumber(volume)}` : "KL chưa đọc rõ";
    if (label === "ep_gia") {
      return `giảm ${percent}, cần xem có bị bán đè tiếp không · ${volumeText}`;
    }
    if (label === "do_gia") {
      return `tăng ${percent}, có dấu hiệu được kéo/đỡ · ${volumeText}`;
    }
    if (label === "giang_co") {
      return `biến động hẹp ${percent}, hai bên còn lưỡng lự · ${volumeText}`;
    }
    return `đưa vào danh sách theo dõi · ${volumeText}`;
  }

  function buildWatchlistScanAnswer(scan) {
    const items = scan.items || [];
    if (!items.length) {
      return "Mình chưa đọc được danh sách mã đang hiển thị. Bạn mở bảng giá có các dòng cổ phiếu rõ hơn rồi bấm Quét bảng lại nhé.";
    }
    const pressure = items.filter((item) => item.label === "ep_gia").slice(0, 3);
    const support = items.filter((item) => item.label === "do_gia").slice(0, 3);
    const neutral = items.filter((item) => item.label === "giang_co").slice(0, 3);
    const line = (title, group) => group.length
      ? `${title}: ${group.map((item) => `${item.symbol} (${item.reason})`).join("; ")}.`
      : "";
    return [
      line("Nhóm có dấu hiệu bị ép giá", pressure),
      line("Nhóm có dấu hiệu được đỡ/kéo", support),
      line("Nhóm đang giằng co", neutral),
      "Đây là quét nhanh từ bảng đang hiển thị, dùng để gợi ý mã cần soi sâu bằng chart, không thay cho dữ liệu feed chuẩn."
    ].filter(Boolean).join(" ");
  }

  function buildGlossaryAnswer(query) {
    const folded = foldText(query);
    if (hasStockAnalysisIntentText(query, folded)) {
      return null;
    }
    if (folded.includes("rsi")) {
      return "RSI là thước đo độ nóng/lạnh của giá. Gần 70 thường là hưng phấn, gần 30 thường là bị bán mạnh. Nhưng RSI không phải nút mua bán, phải xem cùng xu hướng và vùng hỗ trợ.";
    }
    const asksMovingAverage = /\bma\s*(?:\d{1,3})?\s*(?:la gi|nghia la gi|la sao|co nghia gi|dung de lam gi)\b/.test(folded)
      || /\b(?:ma20|ma50|ma100|ma200)\b/.test(folded)
      || /\bduong\s+(?:gia\s+)?trung\s+binh\b/.test(folded)
      || /\bmoving average\b/.test(folded);
    if (asksMovingAverage) {
      return "MA là đường giá trung bình. Giá nằm trên MA20/MA50 thường khỏe hơn, nằm dưới thì ngắn hạn yếu hơn. MA giống cái lan can để xem giá đang đi trên hay dưới mặt bằng gần đây.";
    }
    if (includesAny(folded, ["ho tro", "khang cu"])) {
      return "Hỗ trợ là vùng nhiều người sẵn sàng mua đỡ, kháng cự là vùng nhiều người dễ bán ra. Giá chạm các vùng này hay có phản ứng mạnh, nên không nhìn riêng một cây nến.";
    }
    if (includesAny(folded, ["volume", "khoi luong", "kl"])) {
      return "Khối lượng cho biết mức độ thật lòng của dòng tiền. Giá tăng/giảm kèm khối lượng cao thì tín hiệu đáng chú ý hơn; khối lượng thấp thường là thăm dò hoặc cạn cung.";
    }
    if (folded.includes("fomo") || folded.includes("mua duoi")) {
      return "FOMO là trạng thái sợ lỡ cơ hội nên mua đuổi khi giá đã chạy. Với F0, rủi ro là mua đúng lúc người vào sớm bắt đầu chốt lời.";
    }
    if (folded.includes("ep gia") || folded.includes("do gia")) {
      return "Ép giá là bên bán liên tục đè xuống hoặc kê bán dày khiến giá khó lên. Đỡ giá là bên mua kê lệnh/hấp thụ bán để giữ vùng giá. Muốn kết luận phải xem độ sâu thị trường và tape hiện tại.";
    }
    return null;
  }

  function hasStockAnalysisIntentText(query, foldedText = foldText(query)) {
    const hasTicker = Boolean(extractTickerFromQuery(query));
    const asksDefinition = /\b(?:la gi|nghia la gi|la sao|co nghia gi|dung de lam gi)\b/.test(foldedText);
    if (asksDefinition && !hasTicker) {
      return false;
    }
    return hasTicker
      || includesAny(foldedText, [
        "dieu tra",
        "phan tich",
        "hom nay",
        "ngay hom nay",
        "du doan",
        "kich ban",
        "phien",
        "cay nen",
        "nen ngay",
        "trong thang",
        "ep gia",
        "do gia"
      ]);
  }

  function sendRuntimeMessage(message, timeoutMs = 16000) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timeout = window.setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        reject(new Error("Nguồn dữ liệu phản hồi quá lâu."));
      }, timeoutMs);
      chrome.runtime.sendMessage(message, (response) => {
        if (settled) {
          return;
        }
        settled = true;
        window.clearTimeout(timeout);
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(response);
      });
    });
  }

  function sendRuntimeStreamMessage(message, streamHooks = {}) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let streamedText = "";
      const port = chrome.runtime.connect({ name: "finpilot-chat-stream" });
      const timeout = window.setTimeout(() => {
        if (settled) {
          return;
        }
        settled = true;
        try {
          port.disconnect();
        } catch (error) {
          // Ignore a port that is already closed.
        }
        reject(new Error("AI phản hồi quá lâu. Bạn thử lại sau nhé."));
      }, 20000);

      port.onMessage.addListener((event) => {
        if (!event || settled) {
          return;
        }

        if (event.type === "waiting") {
          return;
        }

        if (event.type === "start") {
          streamedText = "";
          if (typeof streamHooks.onStreamStart === "function") {
            streamHooks.onStreamStart();
          }
          return;
        }

        if (event.type === "delta") {
          const delta = String(event.delta || "");
          streamedText += delta;
          if (typeof streamHooks.onDelta === "function") {
            streamHooks.onDelta(delta, streamedText);
          }
          return;
        }

        if (event.type === "done") {
          settled = true;
          window.clearTimeout(timeout);
          resolve({
            ok: true,
            result: {
              answer: event.answer || streamedText,
              cached: Boolean(event.cached)
            }
          });
          try {
            port.disconnect();
          } catch (error) {
            // Ignore a port that is already closed.
          }
          return;
        }

        if (event.type === "error") {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error(event.error || "Không thể kết nối AI."));
          try {
            port.disconnect();
          } catch (error) {
            // Ignore a port that is already closed.
          }
        }
      });

      port.onDisconnect.addListener(() => {
        if (settled) {
          return;
        }
        settled = true;
        window.clearTimeout(timeout);
        reject(new Error(chrome.runtime.lastError?.message || "Kết nối AI đã đóng."));
      });

      port.postMessage({
        ...message,
        type: "FINPILOT_CHAT_STREAM"
      });
    });
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function positionWidget(widget, pointerX, pointerY) {
    if (positionWidgetNearSignalMarker(widget, state.currentWidget?.signalMarkerRect)) {
      return;
    }
    const widgetWidth = widget.offsetWidth || WIDGET_SIZE.width;
    const widgetHeight = widget.offsetHeight || WIDGET_SIZE.height;
    const x = Math.min(
      window.innerWidth - widgetWidth - WIDGET_SIZE.gap,
      Math.max(WIDGET_SIZE.gap, pointerX + WIDGET_SIZE.gap)
    );
    const y = Math.min(
      window.innerHeight - widgetHeight - WIDGET_SIZE.gap,
      Math.max(WIDGET_SIZE.gap, pointerY + WIDGET_SIZE.gap)
    );

    widget.style.left = `${Math.max(WIDGET_SIZE.gap, x)}px`;
    widget.style.top = `${Math.max(WIDGET_SIZE.gap, y)}px`;
  }

  function positionWidgetNearSignalMarker(widget, markerRect) {
    if (!widget || !markerRect) {
      return false;
    }
    const widgetWidth = widget.offsetWidth || WIDGET_SIZE.width;
    const widgetHeight = widget.offsetHeight || WIDGET_SIZE.height;
    const spaceRight = window.innerWidth - Number(markerRect.right || 0);
    const spaceLeft = Number(markerRect.left || 0);
    const openRight = spaceRight >= widgetWidth + WIDGET_SIZE.gap || spaceRight >= spaceLeft;
    const preferredX = openRight
      ? Number(markerRect.right || 0) + WIDGET_SIZE.gap
      : Number(markerRect.left || 0) - widgetWidth - WIDGET_SIZE.gap;
    let preferredY = Number(markerRect.top || 0) - widgetHeight - WIDGET_SIZE.gap;
    if (preferredY < WIDGET_SIZE.gap) {
      preferredY = Number(markerRect.bottom || 0) + WIDGET_SIZE.gap;
    }
    const x = Math.min(
      window.innerWidth - widgetWidth - WIDGET_SIZE.gap,
      Math.max(WIDGET_SIZE.gap, preferredX)
    );
    const y = Math.min(
      window.innerHeight - widgetHeight - WIDGET_SIZE.gap,
      Math.max(WIDGET_SIZE.gap, preferredY)
    );
    widget.style.left = `${x}px`;
    widget.style.top = `${y}px`;
    return true;
  }

  function showRipple(x, y) {
    const ripple = getRoot().querySelector(".fp-ripple");
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    ripple.classList.remove("fp-hidden", "fp-ripple-run");
    void ripple.offsetWidth;
    ripple.classList.add("fp-ripple-run");
    window.setTimeout(() => ripple.classList.add("fp-hidden"), 520);
  }

  function renderHighlightedText(container, text, keywords) {
    const source = String(text || "");
    const normalizedKeywords = keywords
      .map((keyword) => String(keyword || "").trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);

    if (normalizedKeywords.length === 0) {
      appendGlossaryText(container, source);
      return;
    }

    const escaped = normalizedKeywords.map(escapeRegExp).join("|");
    const matcher = new RegExp(`(${escaped})`, "gi");
    let cursor = 0;
    let match;

    while ((match = matcher.exec(source)) !== null) {
      if (match.index > cursor) {
        appendGlossaryText(container, source.slice(cursor, match.index));
      }
      const strong = document.createElement("strong");
      strong.textContent = match[0];
      container.appendChild(strong);
      cursor = match.index + match[0].length;
    }

    if (cursor < source.length) {
      appendGlossaryText(container, source.slice(cursor));
    }
  }

  function getFocusableElements(container) {
    if (!container) {
      return [];
    }
    return Array.from(container.querySelectorAll([
      "button:not([disabled])",
      "a[href]",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "[tabindex]:not([tabindex='-1'])"
    ].join(","))).filter((element) => !element.closest(".fp-hidden"));
  }

  function trapDialogFocus(event, dialog) {
    if (event.key !== "Tab") {
      return false;
    }
    const focusable = getFocusableElements(dialog);
    if (!focusable.length) {
      event.preventDefault();
      dialog.focus();
      return true;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!focusable.includes(document.activeElement)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return true;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
      return true;
    }
    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
      return true;
    }
    return false;
  }

  function handleFinPilotKeyboard(event) {
    const root = getRoot();
    if (!root || !(event.target instanceof Node) || !root.contains(event.target)) {
      return false;
    }
    const onboardingDialog = root.querySelector(".fp-onboarding-dialog");
    if (state.onboarding.open && onboardingDialog) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        void completeF0Onboarding("skipped");
        return true;
      }
      return trapDialogFocus(event, onboardingDialog);
    }

    const menuToggle = event.target.closest?.(".fp-chat-menu-toggle");
    if (menuToggle && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      if (!state.panelMenuOpen) {
        state.panelMenuOpen = true;
        renderChatPanel();
      }
      const items = Array.from(getRoot()?.querySelectorAll(".fp-chat-menu-item") || []);
      (event.key === "ArrowUp" ? items.at(-1) : items[0])?.focus();
      return true;
    }

    if (state.panelMenuOpen) {
      const items = Array.from(root.querySelectorAll(".fp-chat-menu-item"));
      const currentIndex = items.indexOf(document.activeElement);
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) && items.length) {
        event.preventDefault();
        let nextIndex = currentIndex < 0 ? 0 : currentIndex;
        if (event.key === "ArrowDown") nextIndex = (nextIndex + 1) % items.length;
        if (event.key === "ArrowUp") nextIndex = (nextIndex - 1 + items.length) % items.length;
        if (event.key === "Home") nextIndex = 0;
        if (event.key === "End") nextIndex = items.length - 1;
        items[nextIndex]?.focus();
        return true;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        state.panelMenuOpen = false;
        renderChatPanel();
        window.setTimeout(() => getRoot()?.querySelector(".fp-chat-menu-toggle")?.focus(), 0);
        return true;
      }
    }
    return false;
  }

  function wireGlobalDismiss() {
    document.addEventListener("keydown", (event) => {
      if (handleFinPilotKeyboard(event)) {
        return;
      }
      if (event.key !== "Escape") {
        return;
      }
      if (state.panelMenuOpen) {
        state.panelMenuOpen = false;
        renderChatPanel();
        return;
      }
      if (state.chatOpen) {
        closeChatPanel();
        return;
      }
      hideWidget();
    }, true);
  }

  function wireAltCapture() {
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Alt") {
        return;
      }
      startAltCapture();
    }, true);

    document.addEventListener("mousemove", (event) => {
      if (event.altKey) {
        startAltCapture();
      }
    }, true);

    document.addEventListener("keyup", (event) => {
      if (event.key !== "Alt") {
        return;
      }
      stopAltCapture();
    }, true);

    window.addEventListener("blur", stopAltCapture);
  }

  function startAltCapture() {
    if (!state.enabled || state.altCaptureActive) {
      return;
    }
    state.altCaptureActive = true;
    refreshOverlayPosition();
    startOverlayTracking();
    syncToggleState();
  }

  function stopAltCapture() {
    state.altCaptureActive = false;
    stopOverlayTracking();
    hideOverlay();
    syncToggleState();
  }

  function hideWidget() {
    state.activeRequestId = null;
    invalidateWidgetAiRequest();
    const root = getRoot();
    if (root) {
      root.querySelector(".fp-widget").classList.add("fp-hidden");
    }
  }

  function getRoot() {
    return document.getElementById(ROOT_ID);
  }

  function formatDate(timestamp) {
    return new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Ho_Chi_Minh"
    }).format(new Date(timestamp));
  }

  function formatTimeOnly(timestamp) {
    return new Intl.DateTimeFormat("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Ho_Chi_Minh"
    }).format(new Date(timestamp));
  }

  function formatSetupMetricPercent(value) {
    const number = Number(value);
    return Number.isFinite(number) ? `${number.toFixed(2)}%` : "--";
  }

  function formatCandleTimestamp(timestamp, timeframe) {
    const normalizedTimeframe = String(timeframe || DEFAULT_TIMEFRAME).toUpperCase();
    const daily = normalizedTimeframe === "D" || normalizedTimeframe === "1D";
    return new Intl.DateTimeFormat("vi-VN", daily
      ? {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          timeZone: "Asia/Ho_Chi_Minh"
        }
      : {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Asia/Ho_Chi_Minh"
        }).format(new Date(timestamp));
  }

  function formatDisplayTimeframe(timeframe) {
    const raw = String(timeframe || "").trim();
    if (!raw || /^\d+$/.test(raw)) {
      return "đang hiển thị";
    }
    if (/^\d+m$/i.test(raw)) {
      return raw.toLowerCase();
    }
    if (/^D$/i.test(raw)) {
      return "1D";
    }
    return raw.toUpperCase();
  }

  function formatPrice(value) {
    if (!isFiniteNumber(value)) {
      return "--";
    }
    if (value >= 1000) {
      return `${(value / 1000).toFixed(value >= 20000 ? 1 : 2)}k`;
    }
    return String(value);
  }

  function formatCompactNumber(value) {
    if (!isFiniteNumber(value)) {
      return "--";
    }
    if (Math.abs(value) >= 1000000) {
      return `${(value / 1000000).toFixed(2)}M`;
    }
    if (Math.abs(value) >= 1000) {
      return `${(value / 1000).toFixed(1)}K`;
    }
    return String(value);
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
})();
