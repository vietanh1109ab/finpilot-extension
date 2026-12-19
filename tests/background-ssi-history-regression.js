const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const candleDataEngine = require("../candle-data-engine.js");
const source = fs.readFileSync(path.resolve(__dirname, "..", "background.js"), "utf8");
const store = {};
const noopListener = { addListener() {} };
let fetchCount = 0;
let responsePayload = null;
let lastFetchUrl = "";
const clone = (value) => value === undefined ? undefined : structuredClone(value);

const sandbox = {
  console,
  AbortController,
  URL,
  TextDecoder,
  Intl,
  FinPilotCandleDataEngine: candleDataEngine,
  setTimeout,
  clearTimeout,
  fetch: async (url) => {
    fetchCount += 1;
    lastFetchUrl = String(url);
    return {
      ok: true,
      status: 200,
      json: async () => clone(responsePayload)
    };
  },
  chrome: {
    runtime: {
      onMessage: noopListener,
      onConnect: noopListener,
      onStartup: noopListener,
      onInstalled: noopListener
    },
    alarms: { onAlarm: noopListener, create() {} },
    storage: {
      onChanged: noopListener,
      local: {
        get: async (keys) => {
          const names = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(names.map((key) => [key, clone(store[key])]));
        },
        set: async (values) => Object.assign(store, clone(values))
      }
    }
  }
};

vm.createContext(sandbox);
vm.runInContext(source, sandbox, { filename: "background.js" });

async function main() {
  responsePayload = {
    data: {
      t: [1785204000, 1785290400],
      o: [100, 101],
      h: [102, 103],
      l: [99, 100],
      c: [101, 102],
      v: [1000, 1200]
    }
  };

  const first = await sandbox.fetchSsiHistory({
    symbol: "FPT",
    timeframe: "1D",
    dateKey: "2026-07-29"
  });
  assert.strictEqual(first.cached, false);
  assert.strictEqual(first.clicked_candle.schema_version, candleDataEngine.CANDLE_SCHEMA_VERSION);
  assert.strictEqual(first.diagnostics.normalization.array_length_mismatch, false);
  assert.strictEqual(fetchCount, 1);

  const second = await sandbox.fetchSsiHistory({
    symbol: "FPT",
    timeframe: "1D",
    dateKey: "2026-07-29"
  });
  assert.strictEqual(second.cached, true, "the normalized response should be reused from versioned cache");
  assert.strictEqual(fetchCount, 1, "cache hit must not call SSI again");

  responsePayload = {
    data: {
      t: [
        Date.parse("2026-07-29T08:55:00+07:00") / 1000,
        Date.parse("2026-07-29T09:00:00+07:00") / 1000,
        Date.parse("2026-07-29T09:05:00+07:00") / 1000
      ],
      o: [100, 101, 102],
      h: [102, 103, 104],
      l: [99, 100, 101],
      c: [101, 102, 103],
      v: [1000, 1200, 1400]
    }
  };
  const intradayFirst = await sandbox.fetchSsiHistory({
    symbol: "ACB",
    timeframe: "5m",
    targetTimestamp: "2026-07-29T09:01:00+07:00"
  });
  const intradaySameBar = await sandbox.fetchSsiHistory({
    symbol: "ACB",
    timeframe: "5m",
    targetTimestamp: "2026-07-29T09:04:00+07:00"
  });
  assert.strictEqual(intradayFirst.cached, false);
  assert.strictEqual(intradaySameBar.cached, true, "same intraday bar should reuse the bounded SSI response");
  assert.strictEqual(fetchCount, 2, "same intraday bucket created a duplicate SSI call");
  const intradayNextBar = await sandbox.fetchSsiHistory({
    symbol: "ACB",
    timeframe: "5m",
    targetTimestamp: "2026-07-29T09:05:00+07:00"
  });
  assert.strictEqual(intradayNextBar.cached, false, "next intraday bar reused a response cut at an older target");
  assert.strictEqual(fetchCount, 3, "next intraday bucket did not refresh SSI history");

  assert.strictEqual(sandbox.normalizeSsiHistoryResolution("1m"), "1");
  assert.strictEqual(sandbox.normalizeSsiHistoryResolution("1M"), "M", "monthly timeframe must use SSI calendar-month resolution");
  responsePayload = {
    data: {
      t: ["2026-05-01", "2026-06-01", "2026-07-01"].map((date) => Date.parse(`${date}T09:00:00+07:00`) / 1000),
      o: [100, 102, 104],
      h: [105, 107, 109],
      l: [98, 100, 102],
      c: [102, 104, 108],
      v: [100000, 120000, 140000]
    }
  };
  const fetchesBeforeMonthly = fetchCount;
  const monthly = await sandbox.fetchSsiHistory({
    symbol: "FPT",
    timeframe: "1M",
    targetTimestamp: "2026-07-29T09:00:00+07:00"
  });
  assert.strictEqual(monthly.timeframe, "1M");
  assert.strictEqual(fetchCount, fetchesBeforeMonthly + 1);
  assert.match(lastFetchUrl, /resolution=M(?:&|$)/, "monthly request did not use SSI resolution M");

  const historyStart = Date.parse("2026-07-29T02:00:00.000Z");
  const longHistory = Array.from({ length: 260 }, (_, index) => ({
    timestamp: historyStart + index * 60 * 1000,
    open: 100 + index / 100,
    high: 101 + index / 100,
    low: 99 + index / 100,
    close: 100.5 + index / 100,
    volume: 1000 + index
  }));
  responsePayload = {
    data: {
      t: longHistory.map((bar) => bar.timestamp / 1000),
      o: longHistory.map((bar) => bar.open),
      h: longHistory.map((bar) => bar.high),
      l: longHistory.map((bar) => bar.low),
      c: longHistory.map((bar) => bar.close),
      v: longHistory.map((bar) => bar.volume)
    }
  };
  const historyRequest = {
    symbol: "VCB",
    timeframe: "1m",
    targetTimestamp: "2026-07-29T06:30:00.000Z"
  };
  const uiHistory = await sandbox.fetchSsiHistory(historyRequest);
  assert.strictEqual(uiHistory.analysis_history.length, 220, "UI analysis history must remain bounded");
  assert.strictEqual(Object.hasOwn(uiHistory, "lifecycle_history"), false);
  assert.match(lastFetchUrl, /resolution=1(?:&|$)/, "one-minute request used the wrong SSI resolution");

  const lifecycleHistory = await sandbox.fetchSsiHistory(historyRequest, {
    includeLifecycleHistory: true,
    historyStartTimestamp: "2026-07-29T02:00:00.000Z"
  });
  assert.strictEqual(lifecycleHistory.analysis_history.length, 220);
  assert.strictEqual(lifecycleHistory.lifecycle_history.length, 260, "lifecycle history was truncated to the UI limit");
  const fetchesAfterLifecycle = fetchCount;
  const uiHistoryAgain = await sandbox.fetchSsiHistory(historyRequest);
  assert.strictEqual(uiHistoryAgain.cached, true);
  assert.strictEqual(Object.hasOwn(uiHistoryAgain, "lifecycle_history"), false, "internal lifecycle history leaked into the UI response");
  assert.strictEqual(fetchCount, fetchesAfterLifecycle);

  responsePayload = {
    data: {
      t: [1785204000, 1785290400],
      o: [100],
      h: [102, 103],
      l: [99, 100],
      c: [101, 102],
      v: [1000, 1200]
    }
  };
  await assert.rejects(
    () => sandbox.fetchSsiHistory({ symbol: "HPG", timeframe: "1D", dateKey: "2026-07-29" }),
    /array_length_mismatch/,
    "parallel OHLCV arrays must fail closed instead of returning partial candles"
  );

  responsePayload = { data: { t: [1785204000, 1785290400], o: [100, 101], h: [102, 103], l: [99, 100], c: [101, 102], v: [1000, 1200] } };
  const benchmark = await sandbox.fetchSsiHistory({ symbol: "VNINDEX", timeframe: "1D", dateKey: "2026-07-29" });
  assert.strictEqual(benchmark.symbol, "VNINDEX", "benchmark symbol was truncated by the news ticker normalizer");
  assert.strictEqual(new URL(lastFetchUrl).searchParams.get("symbol"), "VNINDEX");
  await assert.rejects(() => sandbox.fetchSsiHistory({ symbol: "FPT&symbol=HPG", timeframe: "1D", dateKey: "2026-07-29" }), /Thiếu mã/, "history symbols must be validated as a whole");
  console.log("Background SSI history regression passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
