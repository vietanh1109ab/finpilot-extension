(function (globalScope) {
  "use strict";

  // SignalR terminates each record with ASCII 0x1e (record separator).
  const TRANSPORT_RECORD_SEPARATOR = String.fromCharCode(30);
  const MAX_FRAME_CHARS = 500000;
  const MAX_NESTED_JSON_CHARS = 30000;
  const MAX_SCAN_NODES = 500;
  const MAX_SCAN_DEPTH = 6;
  const MAX_TICKS_PER_FRAME = 300;

  const SYMBOL_FIELDS = ["symbol", "sym", "stocksymbol", "stockcode", "ticker", "ss", "s"];
  const PRICE_FIELDS = [
    "lastprice",
    "matchedprice",
    "matchprice",
    "lastmatchedprice",
    "closeprice",
    "price",
    "last",
    "lp",
    "mp"
  ];
  const CHANGE_PERCENT_FIELDS = ["changepercent", "percentchange", "pctchange", "perchange", "changepc"];
  const VOLUME_FIELDS = [
    "totalvol",
    "totalvolume",
    "totalmatchvol",
    "accumulatedvol",
    "nmtotaltradedqty",
    "matchedvolume",
    "volume",
    "vol"
  ];
  const BID_VOLUME_FIELDS = ["totalbidvol", "totalbuyvol", "bidvol", "buyvol", "totalbidqty"];
  const ASK_VOLUME_FIELDS = ["totalaskvol", "totalsellvol", "askvol", "sellvol", "totalaskqty"];
  const EVENT_TIME_FIELDS = [
    "eventtime",
    "exchangetime",
    "tradetime",
    "updatetime",
    "timestamp",
    "datetime",
    "ts"
  ];
  const SEQUENCE_FIELDS = ["sequence", "sequencenumber", "seq", "messageid", "updateid"];

  function extractJsonCandidates(text) {
    const candidates = [];
    if (typeof text !== "string" || !text || text.length > MAX_FRAME_CHARS) {
      return candidates;
    }
    for (const rawSegment of text.split(TRANSPORT_RECORD_SEPARATOR)) {
      let segment = rawSegment.trim();
      if (!segment) {
        continue;
      }
      if (segment.startsWith("data:")) {
        segment = segment.slice(5).trim();
      }
      // Socket.io style frames prefix JSON with packet digits, e.g. 42["quote",{...}].
      const prefixMatch = segment.match(/^\d{1,4}(?=[\[{])/);
      if (prefixMatch) {
        segment = segment.slice(prefixMatch[0].length);
      }
      if (segment.startsWith("{") || segment.startsWith("[")) {
        candidates.push(segment);
      }
    }
    return candidates;
  }

  function parseFrame(text) {
    const result = { recognized: false, ticks: [] };
    const budget = { nodes: MAX_SCAN_NODES };
    for (const candidate of extractJsonCandidates(text)) {
      let parsed;
      try {
        parsed = JSON.parse(candidate);
      } catch (error) {
        continue;
      }
      result.recognized = true;
      collectTicks(parsed, result.ticks, 0, budget);
      if (result.ticks.length >= MAX_TICKS_PER_FRAME || budget.nodes <= 0) {
        break;
      }
    }
    result.ticks = dedupeTicks(result.ticks).slice(0, MAX_TICKS_PER_FRAME);
    return result;
  }

  // Structured-clone payloads (e.g. SharedWorker MessagePort data) arrive as
  // live objects, so scan them directly without a JSON round-trip.
  function parseValue(value) {
    const result = { recognized: false, ticks: [] };
    if (typeof value === "string") {
      return parseFrame(value);
    }
    if (!value || typeof value !== "object") {
      return result;
    }
    result.recognized = true;
    const budget = { nodes: MAX_SCAN_NODES };
    collectTicks(value, result.ticks, 0, budget);
    result.ticks = dedupeTicks(result.ticks).slice(0, MAX_TICKS_PER_FRAME);
    return result;
  }

  function collectTicks(value, out, depth, budget) {
    if (budget.nodes <= 0 || depth > MAX_SCAN_DEPTH || out.length >= MAX_TICKS_PER_FRAME) {
      return;
    }
    budget.nodes -= 1;

    if (typeof value === "string") {
      // SignalR-style hubs often pass stringified JSON inside argument arrays.
      const trimmed = value.trim();
      if (
        trimmed.length > 1
        && trimmed.length <= MAX_NESTED_JSON_CHARS
        && (trimmed.startsWith("{") || trimmed.startsWith("["))
      ) {
        try {
          collectTicks(JSON.parse(trimmed), out, depth + 1, budget);
        } catch (error) {
          // Not JSON after all; ignore.
        }
      }
      return;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        collectTicks(item, out, depth + 1, budget);
        if (budget.nodes <= 0 || out.length >= MAX_TICKS_PER_FRAME) {
          return;
        }
      }
      return;
    }

    if (!value || typeof value !== "object") {
      return;
    }

    const tick = buildTickFromObject(value);
    if (tick) {
      out.push(tick);
    }

    for (const key of Object.keys(value)) {
      collectTicks(value[key], out, depth + 1, budget);
      if (budget.nodes <= 0 || out.length >= MAX_TICKS_PER_FRAME) {
        return;
      }
    }
  }

  function buildTickFromObject(object) {
    const lowered = lowerKeyMap(object);
    const symbol = normalizeSymbolValue(pickField(lowered, SYMBOL_FIELDS));
    if (!symbol) {
      return null;
    }
    const price = toFiniteNumber(pickField(lowered, PRICE_FIELDS));
    if (price === null || price <= 0) {
      return null;
    }
    return {
      symbol,
      matched_price: price,
      change_percent: toFiniteNumber(pickField(lowered, CHANGE_PERCENT_FIELDS)),
      volume: toFiniteNumber(pickField(lowered, VOLUME_FIELDS)),
      bid_volume: toFiniteNumber(pickField(lowered, BID_VOLUME_FIELDS)),
      ask_volume: toFiniteNumber(pickField(lowered, ASK_VOLUME_FIELDS)),
      event_time: pickField(lowered, EVENT_TIME_FIELDS),
      sequence: toFiniteNumber(pickField(lowered, SEQUENCE_FIELDS)),
      volume_mode: "cumulative"
    };
  }

  function lowerKeyMap(object) {
    const map = Object.create(null);
    for (const key of Object.keys(object)) {
      const lowered = key.toLowerCase();
      if (!(lowered in map)) {
        map[lowered] = object[key];
      }
    }
    return map;
  }

  function pickField(loweredMap, fieldNames) {
    for (const field of fieldNames) {
      if (field in loweredMap && loweredMap[field] !== null && loweredMap[field] !== undefined) {
        return loweredMap[field];
      }
    }
    return null;
  }

  function normalizeSymbolValue(value) {
    if (value === null || value === undefined) {
      return null;
    }
    const symbol = String(value).trim().toUpperCase();
    return /^[A-Z]{3}$/.test(symbol) ? symbol : null;
  }

  function toFiniteNumber(value) {
    if (value === null || value === undefined) {
      return null;
    }
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }
    const cleaned = String(value).replace(/[,\s%]/g, "");
    if (!cleaned || !/^[-+]?\d*(?:\.\d+)?$/.test(cleaned)) {
      return null;
    }
    const number = Number(cleaned);
    return Number.isFinite(number) ? number : null;
  }

  function normalizeTick(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    const symbol = normalizeSymbolValue(raw.symbol);
    const price = toFiniteNumber(raw.matched_price ?? raw.price);
    if (!symbol || price === null || price <= 0) {
      return null;
    }
    return {
      symbol,
      matched_price: price,
      change_percent: toFiniteNumber(raw.change_percent),
      volume: toFiniteNumber(raw.volume),
      bid_volume: toFiniteNumber(raw.bid_volume),
      ask_volume: toFiniteNumber(raw.ask_volume),
      event_time: raw.event_time ?? raw.timestamp ?? null,
      received_time: raw.received_time ?? null,
      sequence: toFiniteNumber(raw.sequence),
      volume_mode: raw.volume_mode === "delta" ? "delta" : "cumulative"
    };
  }

  // Feed payloads can arrive in raw VND while the board renders thousands.
  // Snap the feed price onto the reference's decimal scale when they differ
  // by a clean power of ten; otherwise trust the feed value as-is.
  function reconcilePriceScale(price, referencePrice) {
    const value = toFiniteNumber(price);
    const reference = toFiniteNumber(referencePrice);
    if (value === null || value <= 0) {
      return null;
    }
    if (reference === null || reference <= 0) {
      return value;
    }
    const ratio = value / reference;
    for (const factor of [10, 100, 1000, 10000]) {
      if (ratio > factor * 0.66 && ratio < factor * 1.5) {
        return value / factor;
      }
      if (1 / ratio > factor * 0.66 && 1 / ratio < factor * 1.5) {
        return value * factor;
      }
    }
    return value;
  }

  function dedupeTicks(ticks) {
    const bySymbol = new Map();
    for (const tick of ticks) {
      if (!tick || !tick.symbol) {
        continue;
      }
      const existing = bySymbol.get(tick.symbol);
      if (!existing) {
        bySymbol.set(tick.symbol, tick);
        continue;
      }
      // Later frames within one message carry the newer state; merge so a
      // price-only update does not erase volumes from an earlier record.
      bySymbol.set(tick.symbol, {
        symbol: tick.symbol,
        matched_price: tick.matched_price ?? existing.matched_price,
        change_percent: tick.change_percent ?? existing.change_percent,
        volume: tick.volume ?? existing.volume,
        bid_volume: tick.bid_volume ?? existing.bid_volume,
        ask_volume: tick.ask_volume ?? existing.ask_volume,
        event_time: tick.event_time ?? existing.event_time,
        received_time: tick.received_time ?? existing.received_time,
        sequence: tick.sequence ?? existing.sequence,
        volume_mode: tick.volume_mode ?? existing.volume_mode
      });
    }
    return [...bySymbol.values()];
  }

  const api = {
    MAX_TICKS_PER_FRAME,
    extractJsonCandidates,
    parseFrame,
    parseValue,
    normalizeTick,
    reconcilePriceScale
  };

  globalScope.FinPilotWsFeedEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
