"use strict";

const assert = require("assert");
const vm = require("vm");
const fs = require("fs");
const path = require("path");

const workbench = require("../market-workbench-engine.js");
assert.deepStrictEqual(workbench.parseQuery("VIP SAM PAN HAI").symbols, ["VIP", "SAM", "PAN", "HAI"], "uppercase tickers must not be mistaken for Vietnamese filler words");
assert(workbench.parseQuery("mạnh hơn VNINDEX <= 5%").unsupported.length > 0, "contradictory comparisons must not silently reverse the query");

function buildDailyBars(count, options = {}) {
  const startMs = Date.parse(options.startDate || "2026-01-01T00:00:00.000Z");
  const startPrice = options.startPrice ?? 100;
  const priceStep = options.priceStep ?? 0.5;
  const baseVolume = options.baseVolume ?? 100000;
  const timeSuffix = options.timeSuffix ?? "T00:00:00.000Z";

  return Array.from({ length: count }, (_, index) => {
    const dayDate = new Date(startMs + index * 86400000).toISOString().slice(0, 10);
    const close = Number((startPrice + index * priceStep).toFixed(4));
    const open = Number((close - 0.3).toFixed(4));
    const high = Number((close + 0.5).toFixed(4));
    const low = Number((open - 0.4).toFixed(4));
    return {
      timestamp: `${dayDate}${timeSuffix}`,
      open,
      high,
      low,
      close,
      volume: baseVolume
    };
  });
}

// 1. UMD export verification (Node module.exports + browser globalThis.FinPilotMarketWorkbench)
(function testUmdExports() {
  assert.strictEqual(typeof workbench.parseQuery, "function");
  assert.strictEqual(typeof workbench.computeMetrics, "function");
  assert.strictEqual(typeof workbench.screenUniverse, "function");
  assert.strictEqual(typeof workbench.buildMarketMap, "function");
  assert.strictEqual(typeof workbench.parseSectorCsv, "function");
  assert.strictEqual(globalThis.FinPilotMarketWorkbench, workbench);

  const source = fs.readFileSync(path.resolve(__dirname, "..", "market-workbench-engine.js"), "utf8");
  assert.ok(!/\beval\s*\(/.test(source), "engine must not use eval");
  assert.ok(!/\bnew\s+Function\b/.test(source), "engine must not use Function constructor");

  const browserGlobal = {};
  browserGlobal.globalThis = browserGlobal;
  vm.createContext(browserGlobal);
  vm.runInContext(source, browserGlobal, { filename: "market-workbench-engine.js" });
  assert.ok(browserGlobal.FinPilotMarketWorkbench, "UMD must attach FinPilotMarketWorkbench to globalThis");
  assert.strictEqual(typeof browserGlobal.FinPilotMarketWorkbench.parseQuery, "function");
})();

// 2. parseQuery: empty query and 'toàn bộ'
(function testParseQueryEmptyAndAll() {
  const empty = workbench.parseQuery("");
  assert.deepStrictEqual(empty.filters, []);
  assert.deepStrictEqual(empty.symbols, []);
  assert.deepStrictEqual(empty.unsupported, []);
  assert.ok(typeof empty.summary === "string" && empty.summary.length > 0);

  const allAccented = workbench.parseQuery("toàn bộ");
  assert.deepStrictEqual(allAccented.filters, []);
  assert.deepStrictEqual(allAccented.symbols, []);
  assert.deepStrictEqual(allAccented.unsupported, []);

  const allUnaccented = workbench.parseQuery("  toan bo  ");
  assert.deepStrictEqual(allUnaccented.filters, []);
  assert.deepStrictEqual(allUnaccented.symbols, []);
  assert.deepStrictEqual(allUnaccented.unsupported, []);
})();

// 3. parseQuery: conjunctions, accented/unaccented, decimal comma, explicit symbols
(function testParseQuerySupportedConjunctions() {
  const parsed = workbench.parseQuery(
    "FPT ACB mạnh hơn VNINDEX và gần đỉnh 20 phiên, khối lượng gấp 1,5 lần bình quân và tăng >= 2,5%"
  );
  assert.deepStrictEqual(parsed.unsupported, []);
  assert.deepStrictEqual(parsed.symbols, ["FPT", "ACB"]);
  assert.strictEqual(parsed.filters.length, 4);

  const byType = Object.fromEntries(parsed.filters.map((f) => [f.type, f]));
  assert.deepStrictEqual(byType.relative_strength, {
    type: "relative_strength",
    operator: "gte",
    value: 0,
    period: 20
  });
  assert.deepStrictEqual(byType.near_high, {
    type: "near_high",
    operator: "lte",
    value: 3,
    period: 20
  });
  assert.deepStrictEqual(byType.volume_ratio, {
    type: "volume_ratio",
    operator: "gte",
    value: 1.5,
    period: 20
  });
  assert.deepStrictEqual(byType.change_pct, {
    type: "change_pct",
    operator: "gte",
    value: 2.5,
    period: 1
  });

  // Unaccented with weaker VNINDEX, custom near-high period, volume >= X, price drop
  const unaccented = workbench.parseQuery(
    "yeu hon vnindex, gan dinh 50 phien, khoi luong >= 2 lan binh quan, giam >= 1,8%"
  );
  assert.deepStrictEqual(unaccented.unsupported, []);
  assert.strictEqual(unaccented.filters.length, 4);
  const unaccentedByType = Object.fromEntries(unaccented.filters.map((f) => [f.type, f]));
  assert.deepStrictEqual(unaccentedByType.relative_strength, {
    type: "relative_strength",
    operator: "lte",
    value: 0,
    period: 20
  });
  assert.deepStrictEqual(unaccentedByType.near_high, {
    type: "near_high",
    operator: "lte",
    value: 3,
    period: 50
  });
  assert.deepStrictEqual(unaccentedByType.volume_ratio, {
    type: "volume_ratio",
    operator: "gte",
    value: 2,
    period: 20
  });
  assert.deepStrictEqual(unaccentedByType.change_pct, {
    type: "change_pct",
    operator: "lte",
    value: -1.8,
    period: 1
  });

  // "khối lượng tăng" without explicit multiplier defaults to >= 1x over 20 sessions
  const volIncrease = workbench.parseQuery("khối lượng tăng và mạnh hơn VNINDEX");
  assert.deepStrictEqual(volIncrease.unsupported, []);
  const volFilter = volIncrease.filters.find((f) => f.type === "volume_ratio");
  assert.deepStrictEqual(volFilter, {
    type: "volume_ratio",
    operator: "gte",
    value: 1,
    period: 20
  });

  // Adjacent spans without explicit commas/conjunctions
  const adjacent = workbench.parseQuery(
    "FPT manh hon vnindex gan dinh 15 phien khoi luong gap 1,2 lan binh quan tang >= 3%"
  );
  assert.deepStrictEqual(adjacent.unsupported, []);
  assert.deepStrictEqual(adjacent.symbols, ["FPT"]);
  assert.strictEqual(adjacent.filters.length, 4);
})();

// 4. parseQuery: reject unknown/unsupported requests safely with actionable Vietnamese messages
(function testParseQueryUnsupportedRejection() {
  const unknownIndicator = workbench.parseQuery("RSI > 70 và MACD cắt lên");
  assert.ok(unknownIndicator.unsupported.length > 0, "must reject unknown indicators");
  assert.ok(
    unknownIndicator.unsupported.every((msg) => typeof msg === "string" && msg.length > 10),
    "unsupported messages must be actionable Vietnamese strings"
  );

  // Mixed supported + unsupported must still populate unsupported[] rather than silently ignoring
  const mixed = workbench.parseQuery("mạnh hơn VNINDEX và P/E < 12");
  assert.strictEqual(mixed.filters.length, 1);
  assert.strictEqual(mixed.filters[0].type, "relative_strength");
  assert.ok(mixed.unsupported.length > 0, "must not silently ignore P/E < 12");

  // Broad arbitrary text must be rejected
  const arbitrary = workbench.parseQuery("cổ phiếu tốt đáng mua nhất hôm nay");
  assert.ok(arbitrary.unsupported.length > 0, "broad arbitrary text must be unsupported");
  assert.deepStrictEqual(arbitrary.symbols, [], "Vietnamese words must not be mistaken for symbols");

  // Numeric predicate on unsupported metric must not be silently ignored
  const numericPredicate = workbench.parseQuery("mạnh hơn VNINDEX giá > 50000");
  assert.ok(numericPredicate.unsupported.length > 0, "numeric predicate on price level must be rejected");
})();

// 5. computeMetrics: positive OHLC validation, date alignment for RS, volume latest vs prior20, high last20
(function testComputeMetrics() {
  // 21 bars so latest vs prior 20 volume and last 20 dates are both complete
  const stockBars = buildDailyBars(21, {
    startDate: "2026-02-01T00:00:00.000Z",
    startPrice: 100,
    priceStep: 0,
    baseVolume: 1000,
    timeSuffix: "T02:00:00.000Z" // 09:00 ICT
  });
  // Latest bar at index 20: set index 1 close = 100, index 19 close = 100 (with high = 108), index 20 close = 105
  stockBars[1] = { ...stockBars[1], open: 100, high: 101, low: 99, close: 100 };
  stockBars[19] = { ...stockBars[19], open: 100, high: 108, low: 99, close: 100 }; // 20-bar highest high is 108
  stockBars[20] = { ...stockBars[20], open: 101, high: 106, low: 100, close: 105, volume: 2500 }; // 2.5x prior 20 average of 1000

  // Benchmark bars have different intraday timing (+07:00) on the exact same calendar dates
  const benchmarkBars = buildDailyBars(21, {
    startDate: "2026-02-01T00:00:00.000Z",
    startPrice: 1000,
    priceStep: 0,
    baseVolume: 500000,
    timeSuffix: "T08:00:00.000Z" // 15:00 ICT on same dates
  });
  // Benchmark over last 20 common dates (index 1 to index 20): 1000 -> 1020 (+2%)
  benchmarkBars[1] = { ...benchmarkBars[1], open: 1000, high: 1005, low: 995, close: 1000 };
  benchmarkBars[20] = { ...benchmarkBars[20], open: 1010, high: 1025, low: 1005, close: 1020 };

  const metrics = workbench.computeMetrics(stockBars, benchmarkBars);
  assert.strictEqual(metrics.barCount, 21);
  assert.strictEqual(metrics.asOf, "2026-02-21");
  assert.strictEqual(metrics.changePct, 5); // (105 - 100) / 100 * 100
  assert.strictEqual(metrics.returnPct, 5); // (105 - 100) / 100 * 100 over last 20 bars
  assert.strictEqual(metrics.relativeStrengthPct, 3); // 5% - 2% = +3%
  assert.strictEqual(metrics.volumeRatio, 2.5); // 2500 / 1000
  // Highest high in last 20 bars is 108, latest close is 105 -> (108 - 105) / 108 * 100 = 2.78%
  assert.strictEqual(metrics.nearHighPct, 2.78);
})();

// 6. computeMetrics: incomplete samples return null (never substitute 0) & reject invalid OHLC
(function testComputeMetricsIncompleteAndInvalid() {
  const shortBars = [
    { timestamp: "2026-02-01T00:00:00.000Z", open: 10, high: 11, low: 9, close: 10, volume: 100 },
    { timestamp: "2026-02-02T00:00:00.000Z", open: 10, high: 11, low: 9, close: 10, volume: 100 },
    // Invalid bars that must be filtered out:
    { timestamp: "2026-02-03T00:00:00.000Z", open: -5, high: 11, low: 9, close: 10, volume: 100 },
    { timestamp: "2026-02-04T00:00:00.000Z", open: 10, high: 8, low: 9, close: 10, volume: 100 },
    { timestamp: "invalid-date", open: 10, high: 11, low: 9, close: 10, volume: 100 }
  ];
  const m = workbench.computeMetrics(shortBars, []);
  assert.strictEqual(m.barCount, 2);
  assert.strictEqual(m.changePct, 0); // actual 0% change between two valid bars of close 10 -> 10
  assert.strictEqual(m.returnPct, null, "incomplete 20-bar sample must be null, not 0");
  assert.strictEqual(m.relativeStrengthPct, null, "missing benchmark must be null, not 0");
  assert.strictEqual(m.volumeRatio, null, "incomplete 21-bar volume sample must be null, not 0");
  assert.strictEqual(m.nearHighPct, null, "incomplete 20-bar high sample must be null, not 0");

  // Single bar cannot compute changePct
  const oneBar = workbench.computeMetrics([shortBars[0]], []);
  assert.strictEqual(oneBar.barCount, 1);
  assert.strictEqual(oneBar.changePct, null);

  // Unequal/mismatched dates between stock and benchmark must not compute bogus RS
  const stock20 = buildDailyBars(20, { startDate: "2026-01-01T00:00:00.000Z" });
  const benchMismatched = buildDailyBars(20, { startDate: "2026-01-05T00:00:00.000Z" }); // only 16 common dates
  const rsMismatch = workbench.computeMetrics(stock20, benchMismatched);
  assert.strictEqual(rsMismatch.relativeStrengthPct, null, "fewer than 20 common dates must yield null RS");

  // Common-date alignment test: stock has 21 dates (D0..D20), benchmark is missing D5 (20 dates: D0..D4, D6..D20).
  // The 20 common dates start at D0 (not D1), so RS must compare D0->D20 for both series, not D1->D20 vs D0->D20.
  const stockGapTest = buildDailyBars(21, {
    startDate: "2026-04-01T00:00:00.000Z",
    startPrice: 100,
    priceStep: 0
  });
  stockGapTest[0] = { ...stockGapTest[0], open: 100, high: 101, low: 99, close: 100 };
  stockGapTest[1] = { ...stockGapTest[1], open: 110, high: 111, low: 109, close: 110 };
  stockGapTest[20] = { ...stockGapTest[20], open: 119, high: 121, low: 118, close: 120 };

  const benchGapTest = buildDailyBars(21, {
    startDate: "2026-04-01T00:00:00.000Z",
    startPrice: 1000,
    priceStep: 0
  });
  benchGapTest[0] = { ...benchGapTest[0], open: 1000, high: 1005, low: 995, close: 1000 };
  benchGapTest[20] = { ...benchGapTest[20], open: 1045, high: 1055, low: 1040, close: 1050 };
  // Remove D5 from benchmark so benchmark has 20 bars (D0..D4, D6..D20)
  benchGapTest.splice(5, 1);

  const alignedMetrics = workbench.computeMetrics(stockGapTest, benchGapTest);
  // Over last 20 common dates (D0 -> D20): stock +20% (100->120), benchmark +5% (1000->1050) => RS = +15%
  assert.strictEqual(alignedMetrics.relativeStrengthPct, 15);
})();

// 7. screenUniverse: matches, dynamic nearHigh period checks, missing explanations, unsupported -> empty rows
(function testScreenUniverse() {
  const benchmarkBars = buildDailyBars(35, {
    startDate: "2026-01-01T00:00:00.000Z",
    startPrice: 1000,
    priceStep: 1
  });

  // FPT: strong, near 30-day high, high volume, +3% change
  const fptBars = buildDailyBars(35, {
    startDate: "2026-01-01T00:00:00.000Z",
    startPrice: 100,
    priceStep: 1,
    baseVolume: 1000
  });
  fptBars[33].close = 130;
  fptBars[33].high = 134;
  fptBars[34].open = 131;
  fptBars[34].close = 133.9; // +3% vs 130, and within 3% of 135 high
  fptBars[34].high = 135;
  fptBars[34].low = 130.5;
  fptBars[34].volume = 2000; // 2x prior 20 average

  // ACB: has 25 bars (enough for 20-session near_high, but NOT enough for 30-session near_high!)
  const acbBars = buildDailyBars(25, {
    startDate: "2026-01-11T00:00:00.000Z",
    startPrice: 50,
    priceStep: 0.5,
    baseVolume: 1000
  });
  acbBars[24].volume = 2000;

  // HPG: has 35 bars, but 30-session high was way higher at bar index 6 (29 bars ago, outside 20-bar window!)
  const hpgBars = buildDailyBars(35, {
    startDate: "2026-01-01T00:00:00.000Z",
    startPrice: 100,
    priceStep: 0.5,
    baseVolume: 1000
  });
  hpgBars[6].high = 160; // 30-bar high is 160, while 20-bar high is ~117.5!

  const histories = [
    { symbol: "FPT", sector: "Công nghệ", bars: fptBars },
    { symbol: "ACB", sector: "Ngân hàng", bars: acbBars },
    { symbol: "HPG", sector: "Thép", bars: hpgBars }
  ];

  // Screen with 30-session near_high:
  // - FPT matches
  // - ACB is excluded to missing[] because it only has 25 bars (< 30 required)
  // - HPG has 35 bars, satisfies 20-bar near_high, but FAILS 30-bar near_high because of hpgBars[6].high = 160!
  const result30 = workbench.screenUniverse(
    histories,
    benchmarkBars,
    "mạnh hơn VNINDEX và gần đỉnh 30 phiên, khối lượng >= 1,5 lần bình quân"
  );
  assert.deepStrictEqual(result30.unsupported, []);
  assert.strictEqual(result30.rows.length, 1);
  assert.strictEqual(result30.rows[0].symbol, "FPT");
  assert.strictEqual(result30.rows[0].matched, true);
  assert.ok(result30.rows[0].explanations.length >= 3);
  assert.ok(
    result30.missing.some((m) => m.symbol === "ACB" && /30/.test(m.reason)),
    "ACB must be reported in missing with reason mentioning 30-session requirement"
  );

  // If query is unsupported, rows must be empty
  const unsupportedScreen = workbench.screenUniverse(histories, benchmarkBars, "RSI < 30");
  assert.deepStrictEqual(unsupportedScreen.rows, []);
  assert.ok(unsupportedScreen.unsupported.length > 0);
})();

// 8. buildMarketMap: equal-weighted arithmetic, 'Chưa phân ngành', current day availability alignment
(function testBuildMarketMap() {
  const benchmarkBars = buildDailyBars(22, {
    startDate: "2026-03-01T00:00:00.000Z",
    startPrice: 1200,
    priceStep: 0,
    timeSuffix: "T08:00:00.000Z"
  });
  // Benchmark 20-day return = 0%

  const fptBars = buildDailyBars(22, {
    startDate: "2026-03-01T00:00:00.000Z",
    startPrice: 100,
    priceStep: 0,
    timeSuffix: "T02:15:00.000Z" // Different intraday time on same date 2026-03-22
  });
  fptBars[20].close = 100;
  fptBars[21].close = 104; // +4% change, +4% 20d return -> +4% RS
  fptBars[21].high = 105;

  const cmgBars = buildDailyBars(22, {
    startDate: "2026-03-01T00:00:00.000Z",
    startPrice: 100,
    priceStep: 0,
    timeSuffix: "T07:00:00.000Z"
  });
  cmgBars[20].close = 100;
  cmgBars[21].close = 102; // +2% change, +2% 20d return -> +2% RS
  cmgBars[21].high = 103;

  // Mystery symbol without sector (must become 'Chưa phân ngành', not invented)
  const acbBars = buildDailyBars(22, {
    startDate: "2026-03-01T00:00:00.000Z",
    startPrice: 50,
    priceStep: 0
  });
  acbBars[20].close = 50;
  acbBars[21].close = 50.5; // +1% change

  // Stale symbol ending yesterday (2026-03-21 instead of 2026-03-22)
  const staleBars = buildDailyBars(21, {
    startDate: "2026-03-01T00:00:00.000Z",
    startPrice: 80,
    priceStep: 0
  });

  const map = workbench.buildMarketMap(
    [
      { symbol: "FPT", sector: "Công nghệ", bars: fptBars },
      { symbol: "CMG", sector: "Công nghệ", bars: cmgBars },
      { symbol: "ACB", bars: acbBars },
      { symbol: "HPG", sector: "Thép", bars: staleBars }
    ],
    benchmarkBars
  );

  assert.strictEqual(map.asOf, "2026-03-22");
  assert.deepStrictEqual(map.coverage, {
    requested: 4,
    available: 3,
    classified: 2
  });

  const techGroup = map.groups.find((g) => g.sector === "Công nghệ");
  assert.ok(techGroup, "Công nghệ group must exist");
  assert.strictEqual(techGroup.symbolCount, 2);
  assert.strictEqual(techGroup.changePct, 3); // equal-weighted (4 + 2) / 2
  assert.strictEqual(techGroup.relativeStrengthPct, 3); // equal-weighted (4 + 2) / 2

  const unclassifiedGroup = map.groups.find((g) => g.sector === "Chưa phân ngành");
  assert.ok(unclassifiedGroup, "Unclassified symbols must be grouped under 'Chưa phân ngành'");
  assert.strictEqual(unclassifiedGroup.symbolCount, 1);
  assert.strictEqual(unclassifiedGroup.symbols[0].symbol, "ACB");
})();

// 9. parseSectorCsv: Vietnamese headers, quoted fields, max 2000 rows, reject malformed
(function testParseSectorCsv() {
  const validCsv = [
    "Mã cổ phiếu,Nhóm ngành",
    'fpt,"Công nghệ, Viễn thông"',
    'ACB,"Ngân hàng ""TMCP"""'
  ].join("\r\n");

  const parsed = workbench.parseSectorCsv(validCsv);
  assert.deepStrictEqual(parsed, [
    { symbol: "FPT", sector: "Công nghệ, Viễn thông" },
    { symbol: "ACB", sector: 'Ngân hàng "TMCP"' }
  ]);

  // Missing headers
  assert.throws(
    () => workbench.parseSectorCsv("FPT,Công nghệ\nACB,Ngân hàng"),
    /tiêu đề|header/i
  );

  // Malformed symbol
  assert.throws(
    () => workbench.parseSectorCsv("symbol,sector\nBAD_SYMBOL!,Công nghệ"),
    /mã|symbol/i
  );

  // Malformed / empty sector
  assert.throws(
    () => workbench.parseSectorCsv("symbol,sector\nFPT,   "),
    /ngành|sector/i
  );

  // Max 2000 rows limit
  const overLimitRows = ["symbol,sector"];
  for (let i = 0; i < 2001; i += 1) {
    const c1 = String.fromCharCode(65 + Math.floor(i / 676) % 26);
    const c2 = String.fromCharCode(65 + Math.floor(i / 26) % 26);
    const c3 = String.fromCharCode(65 + (i % 26));
    overLimitRows.push(`${c1}${c2}${c3},Ngành ${i}`);
  }
  assert.throws(
    () => workbench.parseSectorCsv(overLimitRows.join("\n")),
    /2000/
  );
})();

console.log("market-workbench-regression: all tests passed");
