"use strict";

(() => {
  const $ = (id) => document.getElementById(id);
  const R = globalThis.FinPilotResearchEngine;
  const M = globalThis.FinPilotMarketWorkbench;
  const A = globalThis.FinPilotReplayArenaEngine;
  const KEY = "finpilotWorkbenchV1";
  const state = { symbol: "FPT", timeframe: "1D", bars: [], range: [0, 0], snapshots: [], sectors: [], histories: [], benchmark: [], plans: [], reviews: [], practiceRecords: [], selecting: false, firstSelection: null, replay: null, replayTitle: "", lastPractice: null, loadSeq: 0, aiSeq: 0 };
  let chart, candles, markers, replayChart, replayCandles;
  // Provider label reflects the source that actually answered (SSI by default, DNSE when opted in).
  let providerLabel = "SSI";
  let fallbackNote = "";
  const priceLines = new Map();
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const number = (value, digits = 2) => value !== null && value !== undefined && Number.isFinite(Number(value)) ? Number(value).toLocaleString("vi-VN", { maximumFractionDigits: digits }) : "—";
  const pct = (value) => value === null || value === undefined ? "—" : `${number(value)}%`;
  const dateKey = (value = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
  const chartBars = (bars) => bars.map((bar) => ({ time: Math.floor(Date.parse(bar.timestamp) / 1000), open: bar.open, high: bar.high, low: bar.low, close: bar.close }));
  const status = (text, error = false) => { $("status").textContent = text; $("status").dataset.error = String(error); };
  async function message(type, payload, extra = {}) {
    const result = await chrome.runtime.sendMessage({ type, payload, ...extra });
    if (!result?.ok) throw new Error(result?.error || "Không nhận được phản hồi. Hãy tải lại extension.");
    return result.result;
  }
  async function action(button, task) {
    button.disabled = true;
    try { await task(); } catch (error) { status(error.message || "Thao tác chưa hoàn tất.", true); }
    finally { button.disabled = false; }
  }
  function bind(id, task) { $(id).addEventListener("click", (event) => { if (event.isTrusted) void action($(id), task); }); }
  function setTab(name) {
    for (const panel of document.querySelectorAll(".tab-panel")) panel.hidden = panel.id !== `${name}-panel`;
    for (const button of document.querySelectorAll("nav button")) {
      if (button.dataset.tab === name) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
    }
    if (name === "coach") void refreshCoach().catch((error) => status(error.message, true));
  }
  function createChart(container) {
    const instance = LightweightCharts.createChart(container, { autoSize: true, layout: { background: { type: "solid", color: "#121b25" }, textColor: "#a7b5c5", fontFamily: "Segoe UI, sans-serif", attributionLogo: true }, grid: { vertLines: { color: "#1f2b38" }, horzLines: { color: "#1f2b38" } }, rightPriceScale: { borderColor: "#283340" }, timeScale: { borderColor: "#283340", timeVisible: true }, crosshair: { mode: LightweightCharts.CrosshairMode.Normal } });
    const series = instance.addSeries(LightweightCharts.CandlestickSeries, { upColor: "#7dd3b0", downColor: "#ee9399", borderVisible: false, wickUpColor: "#7dd3b0", wickDownColor: "#ee9399", priceFormat: { type: "price", precision: 2, minMove: 0.01 } });
    return { instance, series };
  }
  async function history(symbol, timeframe = "1D", targetDate = dateKey()) {
    const result = await message("FINPILOT_SSI_HISTORY", { symbol, timeframe, dateKey: targetDate });
    providerLabel = result?.provider === "dnse" ? "DNSE" : "SSI";
    fallbackNote = result?.fallback_from === "dnse" ? " (DNSE lỗi, đã dự phòng SSI)" : "";
    const bars = R.normalizeBars(result.analysis_history || []);
    if (!bars.length) throw new Error(`${symbol}: nguồn ${providerLabel} chưa trả nến hợp lệ.`);
    return bars;
  }
  function validSymbol(value) {
    const symbol = String(value).trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]{2,11}$/.test(symbol)) throw new Error("Mã cần gồm 3–12 chữ/số, ví dụ FPT hoặc VNINDEX.");
    return symbol;
  }
  async function loadChart(symbol = $("symbol").value, timeframe = $("timeframe").value) {
    symbol = validSymbol(symbol);
    const seq = ++state.loadSeq;
    ++state.aiSeq;
    status(`Đang đọc lịch sử ${symbol}…`);
    const targetDate = $("history-date").value || dateKey();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate) || targetDate > dateKey()) throw new Error("Chọn ngày lịch sử hợp lệ, không nằm trong tương lai.");
    const bars = await history(symbol, timeframe, targetDate);
    if (seq !== state.loadSeq) return;
    state.symbol = symbol; state.timeframe = timeframe; state.bars = bars;
    state.range = [Math.max(0, bars.length - 20), bars.length - 1];
    $("symbol").value = symbol; $("timeframe").value = timeframe;
    $("ai-answer").textContent = "AI chỉ được gọi khi bạn bấm nút này.";
    state.selecting = false; state.firstSelection = null;
    renderChart(); analyze();
    status(`Đã tải ${bars.length} nến ${symbol} từ ${providerLabel}${fallbackNote}. Dữ liệu cuối: ${dateKey(bars.at(-1).timestamp)}.`);
  }
  function renderChart() {
    candles.setData(chartBars(state.bars));
    chart.timeScale().fitContent();
    $("chart-title").textContent = `${state.symbol} · ${state.timeframe} · ${state.bars.length} nến`;
    $("source-status").textContent = `${providerLabel} · ${state.bars.length ? dateKey(state.bars.at(-1).timestamp) : "chưa có giá"}`;
    $("range-start").max = $("range-end").max = state.bars.length;
    $("range-start").value = state.range[0] + 1; $("range-end").value = state.range[1] + 1;
  }
  function readRange() {
    if (state.bars.length < 3) throw new Error("Hãy mở một mã có ít nhất 3 nến hợp lệ.");
    const start = Number($("range-start").value) - 1, end = Number($("range-end").value) - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end >= state.bars.length || end - start < 2) throw new Error("Chọn vùng từ 3 nến trở lên và nằm trong lịch sử đã tải.");
    state.range = [start, end];
    return R.analyzeWindow(state.bars, start, end);
  }
  function analyze() {
    const analysis = readRange();
    ++state.aiSeq;
    state.analogs = [];
    $("analog-results").textContent = "Vùng phân tích đã thay đổi. Bấm Tìm mẫu để đối chiếu vùng mới.";
    $("replay-card").hidden = true;
    state.replay = null;
    $("ai-answer").textContent = "AI chỉ được gọi khi bạn bấm nút này.";
    $("observation").textContent = `${analysis.bars.length} nến trong vùng: biên thấp ${number(analysis.support)}, biên cao ${number(analysis.resistance)}. Các dấu trên chart chỉ về nến làm bằng chứng. Đây là quan sát lịch sử, không phải dự báo.`;
    $("observation-detail").textContent = `${analysis.observation} ${analysis.invalidation}`;
    $("evidence").innerHTML = (analysis.evidence || []).map((item, index) => `<li><button data-evidence="${index}">${escape(item.label)} · ${number(item.price)}</button></li>`).join("");
    const last = state.bars[state.range[1]];
    $("confirmation").value = numberRaw(analysis.resistance);
    $("invalidation").value = numberRaw(analysis.support);
    $("target").value = numberRaw(analysis.resistance + Math.max(analysis.resistance - analysis.support, last.close * 0.01) * 2);
    setMarkers(analysis);
    drawLevels();
    const begin = dateKey(state.bars[state.range[0]].timestamp), end = dateKey(last.timestamp);
    $("chart-caption").textContent = `${providerLabel} · vùng ${begin} → ${end}. Hỗ trợ/kháng cự là biên thấp/cao quan sát trong vùng, không phải mức giá được dự đoán. Nến cuối có thể đang hình thành.`;
    return analysis;
  }
  function numberRaw(value) { return Number.isFinite(Number(value)) ? String(Math.round(Number(value) * 10000) / 10000) : ""; }
  function setMarkers(analysis) {
    const labels = { meaningful_candle: "Nến nổi bật", window_support: "Biên dưới", window_resistance: "Biên trên" };
    const values = (analysis.evidence || []).map((item) => ({ time: Math.floor(Date.parse(item.timestamp) / 1000), position: item.kind === "window_support" ? "belowBar" : "aboveBar", color: "#a1c6ff", shape: "circle", text: labels[item.kind] || "Bằng chứng" }));
    if (!markers) markers = LightweightCharts.createSeriesMarkers(candles, []);
    markers.setMarkers(values.sort((a, b) => a.time - b.time));
  }
  function levels() {
    const result = {};
    for (const id of ["confirmation", "invalidation", "target"]) {
      result[id] = Number($(id).value);
      if (!Number.isFinite(result[id]) || result[id] <= 0) throw new Error("Các mức giá cần là số dương.");
    }
    if (!(result.invalidation < result.confirmation && result.confirmation < result.target)) throw new Error("Kế hoạch mua giả định cần: bác bỏ < xác nhận < mục tiêu.");
    return result;
  }
  function drawLevels() {
    ++state.aiSeq;
    $("ai-answer").textContent = "Các mức giá đã được cập nhật. Bấm AI giải thích để đọc nhận xét cho phương án hiện tại.";
    const definitions = [["confirmation", "Xác nhận", "#a1c6ff"], ["invalidation", "Bác bỏ", "#ee9399"], ["target", "Mục tiêu", "#7dd3b0"]];
    for (const [id, title, color] of definitions) {
      const price = Number($(id).value);
      if (!Number.isFinite(price) || price <= 0) continue;
      if (!priceLines.has(id)) priceLines.set(id, candles.createPriceLine({ price, title, color, lineWidth: 2, axisLabelVisible: true }));
      else priceLines.get(id).applyOptions({ price, title, color });
    }
    try {
      const l = levels();
      $("risk-summary").textContent = `Từ mức xác nhận: khoảng rủi ro ${number(l.confirmation - l.invalidation)}, tiềm năng ${number(l.target - l.confirmation)} · tỷ lệ ${number((l.target - l.confirmation) / (l.confirmation - l.invalidation))}R. Đây là khoảng giá, chưa tính phí hay khớp lệnh.`;
    } catch (error) { $("risk-summary").textContent = error.message; }
  }
  function wireChart() {
    chart.subscribeClick((param) => {
      if (!state.selecting || !param.time) return;
      const time = typeof param.time === "number" ? param.time : Date.parse(`${param.time.year}-${String(param.time.month).padStart(2, "0")}-${String(param.time.day).padStart(2, "0")}`) / 1000;
      const index = state.bars.findIndex((bar) => Math.floor(Date.parse(bar.timestamp) / 1000) === time);
      if (index < 0) return;
      if (state.firstSelection === null) { state.firstSelection = index; status("Đã chọn đầu vùng. Bấm nến cuối vùng."); return; }
      const start = Math.min(index, state.firstSelection), end = Math.max(index, state.firstSelection);
      state.selecting = false; state.firstSelection = null;
      $("range-start").value = start + 1; $("range-end").value = end + 1;
      try { analyze(); status("Đã đánh dấu vùng. Có thể sửa các mức giá bên cạnh."); } catch (error) { status(error.message, true); }
    });
    let dragging = null;
    $("chart").addEventListener("pointerdown", (event) => {
      if (state.selecting) return;
      const y = event.clientY - $("chart").getBoundingClientRect().top;
      dragging = [...priceLines.keys()].find((id) => Math.abs((candles.priceToCoordinate(Number($(id).value)) ?? -1000) - y) < 8) || null;
      if (dragging) { $("chart").setPointerCapture(event.pointerId); chart.applyOptions({ handleScroll: false, handleScale: false }); }
    }, true);
    $("chart").addEventListener("pointermove", (event) => {
      if (!dragging) return;
      const price = candles.coordinateToPrice(event.clientY - $("chart").getBoundingClientRect().top);
      if (price > 0) { $(dragging).value = numberRaw(price); drawLevels(); }
    });
    const release = () => { dragging = null; chart.applyOptions({ handleScroll: true, handleScale: true }); };
    $("chart").addEventListener("pointerup", release); $("chart").addEventListener("pointercancel", release);
    for (const id of ["confirmation", "invalidation", "target"]) $(id).addEventListener("input", drawLevels);
  }
  async function saveState() {
    await chrome.storage.local.set({ [KEY]: { version: 1, snapshots: state.snapshots.slice(0, 20), sectors: state.sectors, universe: $("universe").value.slice(0, 2000), practiceRecords: state.practiceRecords.slice(0, 40) } });
  }
  function renderSnapshots() {
    $("snapshots").innerHTML = state.snapshots.length ? state.snapshots.map((item, index) => `<article class="result-card"><strong>${escape(item.symbol)} · ${escape(item.timeframe)}</strong><p>${escape(new Date(item.savedAt).toLocaleString("vi-VN"))} · ${item.bars.length} nến</p><button data-snapshot="${index}">Mở lại</button><button data-delete-snapshot="${index}">Xóa phiên</button></article>`).join("") : '<p class="empty">Chưa lưu phiên phân tích. Dữ liệu và các mức giá sẽ được giữ cùng nhau khi lưu.</p>';
  }
  async function saveSnapshot() {
    readRange(); const l = levels();
    const item = { symbol: state.symbol, timeframe: state.timeframe, bars: state.bars, range: state.range, levels: l, answer: $("ai-answer").textContent.slice(0, 6000), savedAt: new Date().toISOString() };
    const previous = state.snapshots;
    state.snapshots = [item, ...previous].slice(0, 20);
    try { await saveState(); } catch (error) { state.snapshots = previous; throw error; }
    renderSnapshots(); status("Đã lưu phiên phân tích trong trình duyệt này.");
  }
  async function savePlan() {
    const analysis = readRange(), l = levels(), selected = state.bars[state.range[1]];
    if (!/^[A-Z]{3}$/.test(state.symbol)) throw new Error("Theo dõi kế hoạch hiện hỗ trợ mã cổ phiếu ba chữ cái.");
    const battle = FinPilotCandleBattleEngine.analyzeCandle(selected, state.bars.slice(0, state.range[1]));
    if (!battle?.available) throw new Error("Chưa có đủ dữ liệu để tạo kế hoạch theo dõi.");
    const plan = FinPilotSetupPlanEngine.createSetupPlan({ symbol: state.symbol, timeframe: state.timeframe === "60" ? "60m" : state.timeframe, selected, source: "widget", evaluationMode: "bar_close", battle: { ...battle, state: "user_defined_range", label: "Kế hoạch điều kiện từ vùng đã chọn", confidence: "low", observation: analysis.observation, interpretation: "Các mức giá do người dùng lựa chọn; không phải tín hiệu mua tự động.", side: "buyers", confirmation: { type: "price_above", price: l.confirmation, label: `Giá đóng trên ${number(l.confirmation)}` }, invalidation: { type: "price_below", price: l.invalidation, label: `Giá đóng dưới ${number(l.invalidation)}` } }, journal: { intended_action: "long", entry_zone: { lower: l.confirmation, upper: l.confirmation }, stop_price: l.invalidation, target_price: l.target, tags: ["ban-phan-tich"], note: analysis.observation } }, Date.now());
    if (!plan) throw new Error("Các mức giá hoặc dữ liệu kế hoạch chưa hợp lệ.");
    const result = await message("FINPILOT_SETUP_MUTATE", { plan }, { action: "create_plan" });
    if (result.quotaBlocked) throw new Error("Danh sách kế hoạch đã đầy. Hãy lưu trữ kế hoạch cũ trước.");
    status(result.created ? "Đã thêm kế hoạch; theo dõi từ hiện tại, không coi đây là giao dịch đã khớp." : "Đã có kế hoạch theo dõi cùng mã và nến. Kế hoạch cũ được giữ nguyên.");
  }
  async function askAi() {
    const analysis = readRange(), l = levels();
    const sequence = ++state.aiSeq;
    const question = $("question").value.trim() || "Giải thích các bằng chứng và điều kiện bác bỏ trong vùng được chọn; không tự đặt thêm mức giá.";
    if (question.length > 2000) throw new Error("Câu hỏi tối đa 2.000 ký tự.");
    $("ai-answer").textContent = "Đang giải thích vùng đã chọn…";
    const selected = state.bars[state.range[1]];
    const stored = await chrome.storage.local.get(["finpilotExperienceMode"]);
    const mode = stored.finpilotExperienceMode === "advanced" ? "cluster" : "candle";
    try {
      const result = await message("FINPILOT_CHAT", { question, symbol: state.symbol, timeframe: state.timeframe, selected_candle: selected, local_window: analysis.bars, history_context: { bars: state.bars.slice(0, state.range[1] + 1) }, observed_levels: l, evidence: analysis.evidence }, { mode, requestId: `workspace-${crypto.randomUUID()}` });
      if (sequence === state.aiSeq) $("ai-answer").textContent = result.answer || "AI chưa trả nội dung.";
    } catch (error) {
      if (sequence === state.aiSeq) $("ai-answer").textContent = error.message;
      throw error;
    }
  }
  function findAnalogs() {
    readRange();
    const [startIndex, endIndex] = state.range;
    const results = R.findAnalogs(state.bars, { startIndex, endIndex, horizon: 5, limit: 5 });
    state.analogs = results;
    $("analog-results").innerHTML = results.length ? results.map((item, index) => `<article class="result-card"><strong>Ca ${index + 1} · ${escape(dateKey(state.bars[item.endIndex].timestamp))}</strong><p>${escape(dateKey(state.bars[item.startIndex].timestamp))} → ${escape(dateKey(state.bars[item.endIndex].timestamp))}<br>Khoảng cách hình dạng: ${number(item.distance, 4)} (nhỏ hơn là giống hơn).</p><button data-practice="${index}">Luyện ca này, giấu tương lai</button><details><summary>Xem diễn biến sau 5 nến</summary><p>${pct(item.futureReturnPct)} · chỉ mô tả lịch sử, không phải xác suất thắng.</p></details></article>`).join("") : '<p class="empty">Chưa tìm được ca hợp lệ. Cần vùng ít nhất 8 nến và đủ lịch sử đứng trước vùng chọn. Thử tải mốc cũ hơn hoặc chọn vùng ngắn hơn.</p>';
    status(`Tìm thấy ${results.length} ca không chồng lấp trong ${state.bars.length} nến đã tải. Không đại diện toàn bộ thị trường.`);
  }
  function startReplay(bars, visibleCount, title) {
    if (!/^[A-Z]{3}$/.test(state.symbol)) throw new Error("Bài luyện hiện hỗ trợ mã cổ phiếu ba chữ cái.");
    const costs = readCosts();
    state.replay = A.createReplaySession({ symbol: state.symbol, timeframe: state.timeframe, bars, visibleCount, maxHoldBars: 5, entryMode: "next_open", bothHitPolicy: "conservative", source: "ssi_history", provenance: { source: "SSI chart history API", historical: true }, transactionCosts: { feeBpsPerSide: costs.feeBps, slippageBpsPerSide: costs.slippageBps } });
    state.replayTitle = title;
    setTab("analogs"); $("replay-card").hidden = false;
    if (!replayChart) { const pair = createChart($("replay-chart")); replayChart = pair.instance; replayCandles = pair.series; }
    $("replay-title").textContent = title;
    const decision = A.getDecisionBar(state.replay);
    $("replay-stop").value = numberRaw(decision.close * .97); $("replay-target").value = numberRaw(decision.close * 1.06);
    renderReplay(); $("replay-card").scrollIntoView({ block: "nearest" });
  }
  function renderReplay() {
    const session = state.replay;
    replayCandles.setData(chartBars(A.getVisibleBars(session))); replayChart.timeScale().fitContent();
    const awaiting = session.status === A.STATUS.AWAITING_DECISION;
    $("replay-commit").disabled = $("replay-skip").disabled = !awaiting;
    $("replay-stop").disabled = $("replay-target").disabled = !awaiting;
    $("replay-next").disabled = session.status !== A.STATUS.IN_TRADE;
    const outcome = { target_hit: "chạm mục tiêu", stop_hit: "chạm mức bác bỏ", timed_out: "hết khoảng theo dõi", skipped: "đứng ngoài", manual_exit: "chủ động kết thúc" };
    $("replay-status").textContent = awaiting ? "Tương lai đang được giấu. Chốt phương án hoặc chọn đứng ngoài trước khi xem nến tiếp theo." : session.status === A.STATUS.RESOLVED ? `Đã kết thúc: ${outcome[session.score?.outcome] || "hoàn tất"}. Điểm kỷ luật ${session.score?.total ?? "—"}/100 · kết quả sau chi phí ${pct(session.score?.result_return_pct)}. Kết quả giả định, không có lệnh thật.` : "Phương án đã khóa. Bấm xem nến tiếp theo để đối chiếu.";
  }
  async function refreshCoach() {
    const stored = await chrome.storage.local.get(["finpilotSetupPlans", "finpilotSetupReviews"]);
    state.plans = FinPilotSetupPlanEngine.normalizeSetupPlans(stored.finpilotSetupPlans || []); state.reviews = stored.finpilotSetupReviews || [];
    const report = R.buildCoachReport(state.plans, state.reviews);
    $("coach-results").innerHTML = `<article class="result-card"><strong>${report.planCount} kế hoạch · ${report.reviewCount} hậu kiểm</strong><p>${state.practiceRecords.length} bài luyện đã hoàn thành trong Bàn phân tích.</p><p>Chỉ phân tích những gì được ghi. Chưa có nhật ký khớp lệnh hay lịch sử sửa mức giá thì không kết luận hành vi vào lệnh/đổi kế hoạch.</p></article>` + report.findings.map((finding) => `<article class="result-card"><h2>${escape(finding.title)}</h2><p>${escape(finding.detail)}</p><small>${escape((finding.planIds || []).join(", "))}</small></article>`).join("");
    const current = $("coach-plan").value;
    $("coach-plan").innerHTML = '<option value="">Chọn kế hoạch đã ghi</option>' + state.plans.map((plan) => `<option value="${escape(plan.id)}">${escape(plan.symbol)} · ${escape(dateKey(plan.anchor.timestamp))} · ${escape(plan.status)}</option>`).join("");
    if (state.plans.some((plan) => plan.id === current)) $("coach-plan").value = current;
  }
  async function compareExits() {
    const plan = state.plans.find((entry) => entry.id === $("coach-plan").value);
    if (!plan) throw new Error("Chọn một kế hoạch đã lưu trước.");
    if (plan.journal?.intended_action !== "long") throw new Error("So sánh thoát hiện dành cho kế hoạch mua giả định có mức bác bỏ và mục tiêu.");
    const bars = await history(plan.symbol, plan.timeframe, dateKey(plan.anchor.timestamp));
    // A second request after the decision supplies only actual later market bars, never synthetic candles.
    const laterDate = new Date(Math.min(Date.now(), Date.parse(plan.anchor.timestamp) + 50 * 86400000));
    const later = await history(plan.symbol, plan.timeframe, dateKey(laterDate));
    const combined = R.normalizeBars([...bars, ...later]);
    const entryIndex = combined.findIndex((bar) => Date.parse(bar.timestamp) === Date.parse(plan.anchor.timestamp));
    if (entryIndex < 0 || combined.length - entryIndex - 1 < 5) throw new Error("Chưa đủ nến sau mốc kế hoạch để luyện và đối chiếu. Không tự điền nến còn thiếu.");
    const result = R.compareExits(combined, { entryIndex, stop: plan.journal.stop_price, target: plan.journal.target_price, ...readCosts(), horizon: 20 });
    if (result.error || !result.rows?.length) throw new Error(result.error || "Chưa tính được các phương án thoát.");
    const names = { original_target: "Mục tiêu đã ghi", hold_horizon: "Giữ đến cuối khoảng" };
    const reasons = { stop_gap: "Mở cửa dưới mức bác bỏ", stop: "Chạm bác bỏ", stop_ambiguous_same_bar: "Cùng nến chạm cả hai mức", target_gap: "Mở cửa qua mục tiêu", target: "Chạm mục tiêu", horizon: "Hết khoảng theo dõi", end_of_data: "Hết dữ liệu" };
    $("exit-results").innerHTML = `<p>Giá vào giả định ở mở cửa nến tiếp theo: ${number(result.entry.price)}. Chạm cả bác bỏ và mục tiêu trong một nến: tính bác bỏ trước. Không mô phỏng quy định thanh toán hay khả năng bán thực tế của từng thị trường.</p><div class="table-scroll"><table><thead><tr><th>Cách thoát</th><th>Giá thoát</th><th>Sau chi phí</th><th>R</th><th>Kết thúc</th></tr></thead><tbody>${result.rows.map((row) => `<tr><td>${escape(names[row.name] || row.name)}</td><td>${number(row.exitPrice)}</td><td>${pct(row.returnPct)}</td><td>${number(row.rMultiple)}</td><td>${escape(reasons[row.reason] || row.reason)}</td></tr>`).join("")}</tbody></table></div><button id="practice-plan">Luyện lại ca này, giấu tương lai</button>`;
    $("practice-plan").addEventListener("click", () => {
      state.symbol = plan.symbol; state.timeframe = plan.timeframe;
      const start = Math.max(0, entryIndex - 29);
      try { startReplay(combined.slice(start), entryIndex - start + 1, `Luyện kế hoạch ${plan.symbol} · ${dateKey(plan.anchor.timestamp)}`); } catch (error) { status(error.message, true); }
    });
  }
  function readCosts() {
    const feeBps = Number($("fees").value), slippageBps = Number($("slippage").value);
    if (![feeBps, slippageBps].every((value) => Number.isFinite(value) && value >= 0 && value <= 500)) throw new Error("Phí và trượt giá cần nằm trong 0–500 bps mỗi chiều (100 bps = 1%).");
    return { feeBps, slippageBps };
  }
  function outcomeLabel(outcome) {
    return { target_hit: "chạm mục tiêu", stop_hit: "chạm mức bác bỏ", timed_out: "hết khoảng theo dõi", skipped: "đứng ngoài", manual_exit: "chủ động kết thúc" }[outcome] || outcome || "chưa rõ";
  }
  function trimPracticeBars(bars) {
    return (Array.isArray(bars) ? bars : []).slice(0, 120).map((bar) => ({
      timestamp: bar.timestamp, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume
    }));
  }
  function buildPracticeRecord(session, title) {
    return {
      schema_version: 2,
      id: `practice-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      kind: /kế hoạch/i.test(title) ? "plan_practice" : "analog_practice",
      title: String(title || `${session.symbol} · ${session.timeframe}`).slice(0, 160),
      symbol: session.symbol,
      timeframe: session.timeframe,
      completedAt: new Date().toISOString(),
      bars: trimPracticeBars(session.bars),
      visible_count: session.visible_count,
      hidden_after_index: session.visible_count,
      max_hold_bars: session.max_hold_bars,
      entry_mode: session.entry_mode,
      both_hit_policy: session.both_hit_policy,
      transaction_costs: session.transaction_costs,
      decision: session.decision,
      score: session.score,
      provenance: session.provenance || null,
      source: session.source || null
    };
  }
  async function saveReplayResult() {
    if (state.replay?.status !== A.STATUS.RESOLVED || state.replay.saved) return;
    const record = buildPracticeRecord(state.replay, state.replayTitle);
    const previous = state.practiceRecords;
    state.practiceRecords = [record, ...previous].slice(0, 40);
    try {
      await saveState();
      state.replay.saved = true;
      state.lastPractice = record;
      renderPracticeLog();
    } catch (error) {
      state.practiceRecords = previous;
      throw error;
    }
  }
  function renderPracticeLog() {
    const host = $("practice-log");
    if (!host) return;
    if (!state.practiceRecords.length) {
      host.innerHTML = '<p class="empty">Chưa có bài luyện nào được ghi. Chọn vùng ở Biểu đồ → Mẫu tương tự → Luyện ca này, rồi chốt phương án hoặc đứng ngoài.</p>';
      return;
    }
    host.innerHTML = state.practiceRecords.map((record, index) => {
      const score = record.score || {};
      const hasBars = Array.isArray(record.bars) && record.bars.length > (Number(record.visible_count) || 0);
      return `<article class="result-card practice-record">
        <strong>${escape(record.symbol || "?")} · ${escape(record.timeframe || "?")} <span class="practice-badge">Mô phỏng</span></strong>
        <p>${escape(new Date(record.completedAt).toLocaleString("vi-VN"))} · ${escape(outcomeLabel(score.outcome))} · điểm ${score.total ?? "—"}/100 · sau chi phí ${pct(score.result_return_pct)}</p>
        <p class="muted">${escape(record.title || "")}${hasBars ? ` · ${record.visible_count}/${record.bars.length} nến hiển thị khi quyết định` : " · không lưu bối cảnh nến"}</p>
        <div class="practice-actions">
          <button data-practice-open="${index}"${hasBars ? "" : " disabled"}>Xem lại kết quả</button>
          <button data-practice-repeat="${index}"${hasBars ? "" : " disabled"}>Luyện lại</button>
          <button data-practice-delete="${index}" class="danger">Xóa</button>
        </div>
      </article>`;
    }).join("");
  }
  function openPracticeRecord(index) {
    const record = state.practiceRecords[index];
    if (!record) throw new Error("Không tìm thấy bài luyện trong nhật ký.");
    const detail = $("practice-detail");
    state.lastPractice = record;
    if (!detail) return;
    if (!Array.isArray(record.bars) || !record.bars.length) {
      detail.textContent = "Bài luyện này được ghi trước khi có nhật ký bối cảnh; chỉ còn điểm và phương án.";
      return;
    }
    const visibleCount = Number(record.visible_count) || 0;
    const decision = record.decision || {};
    const score = record.score || {};
    const direction = decision.direction === "skip" ? "đứng ngoài" : "mua giả định";
    detail.innerHTML = `<article class="result-card">
      <strong>${escape(record.symbol)} · ${escape(record.title || "")} <span class="practice-badge">Mô phỏng</span></strong>
      <p>Quyết định: ${escape(direction)}${decision.invalidation_price ? ` · bác bỏ ${number(decision.invalidation_price)}` : ""}${decision.target_price ? ` · mục tiêu ${number(decision.target_price)}` : ""}</p>
      <p>Kết quả mô phỏng: ${escape(outcomeLabel(score.outcome))} · điểm ${score.total ?? "—"}/100 · sau chi phí ${pct(score.result_return_pct)} · MFE ${pct(score.mfe_pct)} · MAE ${pct(score.mae_pct)}</p>
      <p class="muted">Bối cảnh lúc quyết định: ${visibleCount} nến hiển thị, ${Math.max(0, record.bars.length - visibleCount)} nến tương lai bị giấu. Nguồn: ${escape(record.provenance?.source || record.source || "SSI")} · ${escape(new Date(record.completedAt).toLocaleString("vi-VN"))}.</p>
      <button data-practice-repeat="${index}">Luyện lại ca này</button>
    </article>`;
  }
  async function deletePracticeRecord(index) {
    const previous = state.practiceRecords;
    state.practiceRecords = previous.filter((_, position) => position !== Number(index));
    try { await saveState(); } catch (error) { state.practiceRecords = previous; throw error; }
    if (state.lastPractice && state.lastPractice === previous[Number(index)]) {
      state.lastPractice = null;
      const detail = $("practice-detail");
      if (detail) detail.textContent = "";
    }
    renderPracticeLog();
    status("Đã xóa một bài luyện khỏi nhật ký.");
  }
  function repeatPractice(index) {
    const record = state.practiceRecords[index];
    if (!record || !Array.isArray(record.bars) || !record.bars.length) throw new Error("Bài luyện này không còn bối cảnh nến để luyện lại.");
    state.symbol = validSymbol(record.symbol);
    state.timeframe = record.timeframe || state.timeframe;
    startReplay(record.bars, Number(record.visible_count) || record.bars.length - 5, `Luyện lại · ${record.title || record.symbol}`);
  }
  function exportPracticeLog() {
    const payload = { exported_at: new Date().toISOString(), note: "Mô phỏng, không phải giao dịch thật.", records: state.practiceRecords };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = `finpilot-practice-log-${dateKey()}.json`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
    status(`Đã xuất ${state.practiceRecords.length} bài luyện.`);
  }
  async function loadUniverse() {
    const symbols = [...new Set($("universe").value.split(/[,;\s]+/).filter(Boolean).map(validSymbol))];
    if (!symbols.length || symbols.length > 60) throw new Error("Nhập từ 1 đến 60 mã. Danh sách nhỏ giúp tải ổn định hơn.");
    state.histories = []; state.benchmark = [];
    const failures = [];
    for (let index = 0; index < symbols.length; index += 3) {
      await Promise.all(symbols.slice(index, index + 3).map(async (symbol) => {
        try { state.histories.push({ symbol, bars: await history(symbol), sector: state.sectors.find((entry) => entry.symbol === symbol)?.sector }); }
        catch (error) { failures.push(`${symbol}: ${error.message}`); }
      }));
      $("universe-progress").textContent = `Đã đọc ${Math.min(index + 3, symbols.length)}/${symbols.length} mã…`;
    }
    try { state.benchmark = await history("VNINDEX"); } catch { failures.push("VNINDEX: thiếu dữ liệu đối chiếu, sức mạnh tương đối chưa tính được."); }
    $("universe-progress").textContent = `SSI · tải được ${state.histories.length}/${symbols.length} mã · ${new Date().toLocaleString("vi-VN")}. ${failures.join("; ")}`;
    await saveState(); renderMarket(); status(`Đã tải ${state.histories.length}/${symbols.length} mã. Các phép lọc dùng giá ngày, không dùng khung đang mở ở Biểu đồ.`);
  }
  function renderMarket() {
    const report = M.buildMarketMap(state.histories, state.benchmark);
    $("market-coverage").textContent = `Có dữ liệu ${report.coverage.available}/${$("universe").value.split(/[,;\s]+/).filter(Boolean).length} mã yêu cầu; đã phân ngành ${report.coverage.classified}. Mức ngành là trung bình đều của các mã trong danh sách này. Dữ liệu có thể khác ngày; xem ngày của từng mã.`;
    $("market-results").innerHTML = report.groups.length ? report.groups.map((group) => `<article class="result-card"><h2>${escape(group.sector)}</h2><p>${group.symbolCount} mã · thay đổi ${pct(group.changePct)} · mạnh hơn chỉ số ${group.relativeStrengthPct === null ? "—" : `${number(group.relativeStrengthPct)} điểm %`}</p><div class="sector-symbols">${group.symbols.map((item) => `<button data-open-symbol="${escape(item.symbol)}" class="${item.metrics.changePct < 0 ? "negative" : "positive"}"><strong>${escape(item.symbol)}</strong><span>${pct(item.metrics.changePct)}</span><small>${escape(item.metrics.asOf ? dateKey(item.metrics.asOf) : "Thiếu giá")}</small></button>`).join("")}</div></article>`).join("") : '<p class="empty">Chưa có dữ liệu. Tải danh sách ở phần dưới trước.</p>';
  }
  function screen() {
    if (!state.histories.length) throw new Error("Hãy tải danh sách giá ngày ở phần dưới trước.");
    const query = M.parseQuery($("screen-query").value);
    $("screen-rules").textContent = query.summary || JSON.stringify(query.filters);
    const result = M.screenUniverse(state.histories, state.benchmark, query);
    if (result.unsupported?.length || query.unsupported?.length) throw new Error(`Chưa hiểu đầy đủ: ${(result.unsupported?.length ? result.unsupported : query.unsupported).join("; ")}. Hãy dùng điều kiện như “mạnh hơn VNINDEX, gần đỉnh 20 phiên, khối lượng tăng”.`);
    $("screen-results").innerHTML = `<p>${result.rows.length} mã phù hợp / ${state.histories.length} mã có dữ liệu. ${result.missing.map((entry) => `${escape(entry.symbol)}: ${escape(entry.reason)}`).join("; ")}</p><div class="table-scroll"><table><thead><tr><th>Mã</th><th>Thay đổi</th><th>Mạnh hơn chỉ số</th><th>KL/bình quân</th><th>Lý do</th></tr></thead><tbody>${result.rows.map((row) => `<tr><td><button data-open-symbol="${escape(row.symbol)}">${escape(row.symbol)}</button></td><td>${pct(row.metrics.changePct)}</td><td>${number(row.metrics.relativeStrengthPct)} điểm %</td><td>${number(row.metrics.volumeRatio)}×</td><td>${escape(row.explanations.join(" · "))}</td></tr>`).join("")}</tbody></table></div>`;
    status(`Bộ lọc chạy bằng điều kiện đã hiển thị trên ${state.histories.length} mã, không gửi câu hỏi tới AI.`);
  }
  async function boot() {
    if (!R || !M || !globalThis.LightweightCharts) throw new Error("Thiếu thành phần Bàn phân tích. Hãy tải lại extension.");
    const pair = createChart($("chart")); chart = pair.instance; candles = pair.series; wireChart();
    $("history-date").value = $("history-date").max = dateKey();
    for (const button of document.querySelectorAll("nav button")) button.addEventListener("click", () => setTab(button.dataset.tab));
    $("load-form").addEventListener("submit", (event) => { event.preventDefault(); if (event.isTrusted) void action($("load-button"), () => loadChart()); });
    $("universe-form").addEventListener("submit", (event) => { event.preventDefault(); if (event.isTrusted) void action($("load-universe"), loadUniverse); });
    $("screen-form").addEventListener("submit", (event) => { event.preventDefault(); try { screen(); } catch (error) { $("screen-results").textContent = "Không chạy bộ lọc khi chưa hiểu đầy đủ điều kiện."; status(error.message, true); } });
    bind("open-settings", () => chrome.runtime.openOptionsPage()); bind("analyze", analyze); bind("fit-chart", () => chart.timeScale().fitContent());
    bind("select-range", () => { state.selecting = true; state.firstSelection = null; status("Bấm nến đầu và nến cuối vùng; hoặc nhập số nến bên cạnh."); });
    bind("save-snapshot", saveSnapshot); bind("save-plan", savePlan); bind("ask-ai", askAi); bind("find-analogs", findAnalogs); bind("refresh-coach", refreshCoach); bind("compare-exits", compareExits);
    bind("replay-close", () => { $("replay-card").hidden = true; state.replay = null; });
    bind("replay-commit", () => { A.submitDecision(state.replay, { direction: "long", invalidationPrice: Number($("replay-stop").value), targetPrice: Number($("replay-target").value), entryMode: "next_open" }); renderReplay(); });
    bind("replay-skip", async () => { A.submitDecision(state.replay, { direction: "skip" }); renderReplay(); await saveReplayResult(); });
    bind("replay-next", async () => { A.advanceReplay(state.replay); renderReplay(); await saveReplayResult(); });
    bind("export-practice-log", exportPracticeLog);
    $("sector-file").addEventListener("change", async () => {
      const file = $("sector-file").files[0]; if (!file) return;
      try {
        if (file.size > 200000) throw new Error("CSV phân ngành tối đa 200 KB.");
        const sectors = M.parseSectorCsv(await file.text());
        const previous = state.sectors; state.sectors = sectors;
        try { await saveState(); } catch (error) { state.sectors = previous; throw error; }
        for (const row of state.histories) row.sector = sectors.find((entry) => entry.symbol === row.symbol)?.sector;
        $("sector-status").textContent = `Đã đọc ${sectors.length} mã phân ngành từ ${file.name}. Đây là metadata bạn cung cấp.`;
        renderMarket();
      } catch (error) { status(error.message, true); }
      finally { $("sector-file").value = ""; }
    });
    document.addEventListener("click", (event) => {
      const target = event.target.closest("button"); if (!target) return;
      if (!["snapshot", "deleteSnapshot", "practice", "openSymbol", "evidence", "practiceOpen", "practiceRepeat", "practiceDelete"].some((key) => target.dataset[key] !== undefined)) return;
      void action(target, async () => {
        if (target.dataset.snapshot !== undefined) {
          const item = state.snapshots[Number(target.dataset.snapshot)]; ++state.loadSeq; ++state.aiSeq;
          state.symbol = validSymbol(item.symbol); state.timeframe = item.timeframe; state.bars = R.normalizeBars(item.bars); state.range = item.range;
          if (!state.bars.length || state.range[1] >= state.bars.length) throw new Error("Phiên lưu không có dữ liệu hợp lệ.");
          $("symbol").value = state.symbol; $("timeframe").value = state.timeframe; renderChart(); analyze();
          for (const id of ["confirmation", "invalidation", "target"]) $(id).value = numberRaw(item.levels[id]);
          drawLevels(); $("ai-answer").textContent = item.answer || ""; setTab("chart"); status("Đang xem phiên đã lưu, không phải giá mới tải.");
        } else if (target.dataset.deleteSnapshot !== undefined) {
          const previous = state.snapshots; state.snapshots = previous.filter((_, index) => index !== Number(target.dataset.deleteSnapshot));
          try { await saveState(); } catch (error) { state.snapshots = previous; throw error; }
          renderSnapshots();
        } else if (target.dataset.practice !== undefined) {
          const match = state.analogs[Number(target.dataset.practice)];
          startReplay(state.bars.slice(match.startIndex, match.endIndex + 6), match.endIndex - match.startIndex + 1, `Luyện mẫu ${state.symbol} · ${dateKey(state.bars[match.endIndex].timestamp)}`);
        } else if (target.dataset.openSymbol) { setTab("chart"); await loadChart(target.dataset.openSymbol, "1D"); }
        else if (target.dataset.practiceOpen !== undefined) { openPracticeRecord(Number(target.dataset.practiceOpen)); }
        else if (target.dataset.practiceRepeat !== undefined) { repeatPractice(Number(target.dataset.practiceRepeat)); }
        else if (target.dataset.practiceDelete !== undefined) { await deletePracticeRecord(Number(target.dataset.practiceDelete)); }
        else if (target.dataset.evidence !== undefined) {
          const item = readRange().evidence[Number(target.dataset.evidence)];
          chart.timeScale().setVisibleRange({ from: Math.floor(Date.parse(item.timestamp) / 1000) - 10 * 86400, to: Math.floor(Date.parse(item.timestamp) / 1000) + 10 * 86400 });
          status(item.label);
        }
      });
    });
    const stored = await chrome.storage.local.get([KEY, "finpilotSetupPlans"]);
    const saved = stored[KEY];
    if (saved?.version === 1) {
      state.snapshots = (Array.isArray(saved.snapshots) ? saved.snapshots : []).slice(0, 20).filter((entry) => Array.isArray(entry.bars) && Array.isArray(entry.range) && entry.levels);
      state.sectors = Array.isArray(saved.sectors) ? saved.sectors.slice(0, 2000) : [];
      const rawPracticeRecords = Array.isArray(saved.practiceRecords) ? saved.practiceRecords : [];
      state.practiceRecords = rawPracticeRecords
        .filter((entry) => entry && typeof entry === "object")
        .slice(0, 40)
        .map((entry) => (Array.isArray(entry.bars) ? { ...entry, bars: trimPracticeBars(entry.bars) } : { ...entry }));
      $("universe").value = typeof saved.universe === "string" ? saved.universe.slice(0, 2000) : "";
    }
    if (!$("universe").value) $("universe").value = [...new Set((stored.finpilotSetupPlans || []).map((plan) => plan.symbol).filter(Boolean))].slice(0, 60).join(", ");
    renderSnapshots();
    renderPracticeLog();
    const params = new URLSearchParams(location.search);
    if (params.get("symbols")) $("universe").value = params.get("symbols").slice(0, 2000);
    const symbol = params.get("symbol");
    if (symbol) await loadChart(symbol);
  }
  void boot().catch((error) => status(error.message, true));
})();
