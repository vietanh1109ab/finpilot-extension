(function (globalScope) {
  "use strict";

  const DEFAULT_PERIOD = 20;
  const DEFAULT_NEAR_HIGH_PCT = 3;
  const UNCLASSIFIED_SECTOR = "Chưa phân ngành";
  const MAX_CSV_ROWS = 2000;
  const DEFAULT_TIME_ZONE = "Asia/Ho_Chi_Minh";

  const dateFormatter = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: DEFAULT_TIME_ZONE
  });

  // Vietnamese 3-letter words and unsupported indicator/market acronyms that must never be mistaken for 3-letter stock symbols.
  const NON_SYMBOL_TOKENS = new Set([
    "all", "and", "ang", "anh", "any", "ato", "atc", "atr", "adx",
    "ban", "bao", "bat", "bay", "ben", "bep", "bhs", "bia", "iet", "bin", "boi", "bon", "bot", "bua",
    "cac", "cam", "can", "cao", "cap", "cat", "cau", "cay", "cci", "cha", "che", "chi", "cho", "chu", "coi", "con", "cot", "cpi", "cua", "cuc", "cum", "cung", "cuu",
    "dan", "dao", "dat", "dau", "day", "dinh", "점", "diu", "doa", "doc", "doi", "don", "dot", "dua", "duc", "dui", "ire", "dum", "dun", "duo", "duoi", "duoc",
    "ema", "eps", "etf",
    "fed", "fom", "for",
    "gan", "gap", "gdp", "ghe", "ghi", "gia", "giam", "gin", "gio", "giu", "goa", "goc", "goi", "gom", "gon", "gop", "got", "gua", "gui", "guu",
    "hai", "ham", "han", "hao", "hat", "hay", "hem", "hen", "heo", "hep", "het", "hia", "him", "hin", "hip", "hit", "hoa", "hoc", "hoi", "hom", "hon", "hop", "hot", "hox", "hnx", "hsx", "hua", "hui", "hum", "hun", "hup", "hut", "huu", "huy",
    "ich", "ipo",
    "kem", "ken", "keo", "kep", "ket", "kha", "khe", "khi", "kho", "khu", "kia", "kim", "kin", "kip", "kit", "kua", "kui", "kum", "kun", "kup", "kut", "kuu", "khu",
    "lai", "lam", "lan", "lao", "lap", "lat", "lau", "lay", "lem", "len", "leo", "lep", "let", "lia", "lim", "lin", "lip", "lit", "loa", "loc", "loi", "lom", "lon", "lop", "lot", "lua", "luc", "lui", "lum", "lun", "lup", "lut", "luu", "luy",
    "mac", "mai", "man", "mao", "map", "mat", "mau", "max", "may", "mem", "men", "meo", "mep", "met", "mfi", "mia", "min", "mip", "mit", "moa", "moc", "moi", "mom", "mon", "mop", "mot", "mua", "muc", "mui", "mum", "mun", "mup", "mut", "muu", "mak", "mok", "mtl",
    "nam", "nan", "nao", "nap", "nat", "nau", "nav", "nay", "nem", "nen", "neo", "nep", "net", "neu", "nga", "ngay", "nghe", "nghi", "ngo", "ngu", "nha", "nhe", "nhi", "nho", "nhu", "nim", "nin", "nip", "nit", "niu", "noa", "noc", "noi", "nom", "non", "nop", "not", "nua", "nuc", "nui", "num", "nun", "nup", "nut", "nuu",
    "oai", "oan", "oat", "obv", "oay", "oem", "oen", "oeo", "oep", "oet", "oia", "oim", "oin", "oip", "oit", "omo", "ong", "opm", "otc",
    "peg", "pha", "phe", "phi", "pho", "phu", "plo", "qua", "que", "qui", "quy",
    "rac", "rai", "ram", "ran", "rao", "rap", "rat", "rau", "ray", "rem", "ren", "reo", "rep", "ret", "reu", "ria", "rim", "rin", "rip", "rit", "riu", "roa", "roc", "roe", "roi", "rom", "ron", "rop", "rot", "rsi", "rua", "ruc", "rui", "rum", "run", "rup", "rut", "ruu",
    "sac", "sai", "sam", "san", "sao", "sap", "sar", "sat", "sau", "say", "sem", "sen", "seo", "sep", "set", "sia", "sim", "sin", "sip", "sit", "siu", "sma", "soa", "soc", "soi", "som", "son", "sop", "sot", "sua", "suc", "sui", "sum", "sun", "sup", "sut", "suu", "suy",
    "tac", "tai", "tam", "tan", "tao", "tap", "tat", "tau", "tay", "tem", "ten", "teo", "tep", "tet", "tha", "the", "thi", "tho", "thu", "tia", "tim", "tin", "tip", "tit", "tiu", "toa", "toc", "toi", "tom", "ton", "top", "tot", "tra", "tre", "tri", "tro", "tru", "tua", "tuc", "tui", "tum", "tun", "tup", "tut", "tuu", "tuy",
    "uac", "uai", "uam", "uan", "uao", "uap", "uat", "uau", "uay", "uem", "uen", "ueo", "uep", "uet", "uia", "uim", "uin", "uip", "uit", "uiu", "ung", "uoc", "uoi", "uom", "uon", "uop", "uot", "usd", "uuu", "uuy",
    "vac", "vai", "vam", "van", "vao", "vap", "vat", "vau", "vay", "vem", "ven", "veo", "vep", "vet", "via", "vim", "vin", "vip", "vit", "viu", "voa", "voc", "voi", "vom", "von", "vop", "vot", "vua", "vuc", "vui", "vum", "vun", "vup", "vut", "vuu",
    "wma",
    "xac", "xai", "xam", "xan", "xao", "xap", "xat", "xau", "xay", "xem", "xen", "xeo", "xep", "xet", "xia", "xim", "xin", "xip", "xit", "xiu", "xoa", "xoc", "xoi", "xom", "xon", "xop", "xot", "xua", "xuc", "xui", "xum", "xun", "xup", "xut", "xuu", "xuy",
    "yem", "yen", "yeo", "yep", "yet", "yeu"
  ]);

  const CSV_SYMBOL_HEADERS = new Set([
    "symbol", "ma", "mack", "ma ck", "ma co phieu", "macophieu", "ticker", "code", "stock", "stock_code", "stockcode", "stocksymbol"
  ]);

  const CSV_SECTOR_HEADERS = new Set([
    "sector", "nganh", "nhom nganh", "nhomnganh", "industry", "group", "nhom", "phan nganh", "phannganh", "linh vuc", "linhvuc"
  ]);

  function foldVi(input) {
    const nfc = String(input ?? "").normalize("NFC");
    return nfc
      .replace(/[đĐ]/g, (ch) => (ch === "đ" ? "d" : "D"))
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  function parseDecimal(text) {
    if (text === null || text === undefined) {
      return null;
    }
    const normalized = String(text).trim().replace(",", ".");
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(normalized)) {
      return null;
    }
    const value = Number(normalized);
    return Number.isFinite(value) ? value : null;
  }

  function round2(value) {
    if (value === null || value === undefined || !Number.isFinite(value)) {
      return null;
    }
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  function markConsumed(consumed, start, end) {
    for (let i = start; i < end; i += 1) {
      consumed[i] = true;
    }
  }

  function isRangeFree(consumed, start, end) {
    for (let i = start; i < end; i += 1) {
      if (consumed[i]) {
        return false;
      }
    }
    return true;
  }

  function formatFilterSummary(filter) {
    if (filter.type === "relative_strength") {
      if (filter.operator === "gte") {
        return filter.value > 0
          ? `Mạnh hơn VNINDEX >= ${filter.value}% (${filter.period} phiên)`
          : `Mạnh hơn VNINDEX (${filter.period} phiên)`;
      }
      return filter.value < 0
        ? `Yếu hơn VNINDEX <= ${filter.value}% (${filter.period} phiên)`
        : `Yếu hơn VNINDEX (${filter.period} phiên)`;
    }
    if (filter.type === "near_high") {
      return `Gần đỉnh ${filter.period} phiên (<= ${filter.value}%)`;
    }
    if (filter.type === "volume_ratio") {
      const opLabel = filter.operator === "lte" ? "<=" : ">=";
      return `Khối lượng ${opLabel} ${filter.value}x bình quân ${filter.period} phiên`;
    }
    if (filter.type === "change_pct") {
      if (filter.operator === "lte" && filter.value <= 0) {
        return `Giảm >= ${Math.abs(filter.value)}%`;
      }
      const opLabel = filter.operator === "lte" ? "<=" : ">=";
      return `Tăng ${opLabel} ${filter.value}%`;
    }
    return "";
  }

  function buildUnsupportedMessage(rawSpan) {
    const clean = String(rawSpan || "").trim().replace(/\s+/g, " ");
    return `Chưa hỗ trợ điều kiện '${clean}'. Chỉ hỗ trợ: mạnh/yếu hơn VNINDEX, gần đỉnh N phiên, khối lượng tăng hoặc gấp X lần bình quân, tăng/giảm >= X% và mã cổ phiếu 3 ký tự (ví dụ: FPT ACB).`;
  }

  function parseQuery(text) {
    if (text === null || text === undefined) {
      return {
        filters: [],
        symbols: [],
        unsupported: [],
        summary: "Toàn bộ mã trong danh mục"
      };
    }
    if (typeof text !== "string") {
      return {
        filters: [],
        symbols: [],
        unsupported: ["Truy vấn không hợp lệ. Vui lòng nhập chuỗi điều kiện lọc bằng tiếng Việt."],
        summary: "Truy vấn không hợp lệ"
      };
    }

    const raw = text.normalize("NFC").trim();
    if (!raw) {
      return {
        filters: [],
        symbols: [],
        unsupported: [],
        summary: "Toàn bộ mã trong danh mục"
      };
    }

    const folded = foldVi(raw);
    if (/^(?:toan\s+bo|tat\s+ca|all)(?:\s+(?:ma|co\s+phieu|cp|danh\s+muc|thi\s+truong))?$/.test(folded)) {
      return {
        filters: [],
        symbols: [],
        unsupported: [],
        summary: "Toàn bộ mã trong danh mục"
      };
    }

    const consumed = new Array(folded.length).fill(false);
    const matches = [];
    const unsupported = [];

    // 1. Relative strength vs VNINDEX (or detect unsupported benchmark targets)
    const rsRegex = /(?:suc\s+manh\s+gia\s+|rs\s+)?(manh\s+hon|khoe\s+hon|tot\s+hon|vuot\s+troi(?:\s+hon)?|outperform|yeu\s+hon|kem\s+hon|thua\s+kem|underperform)\s+(?:chi\s+so\s+)?(vn-?index|thi\s+truong(?:\s+chung)?|[a-z0-9_-]+)(?:\s*(>=|<=|>|<|tu|it\s+nhat|tren|duoi)?\s*([+-]?\d+(?:[.,]\d+)?)\s*%?)?(?:\s*(?:trong|qua)?\s*(-?\d+)\s*phien)?/g;
    let match;
    while ((match = rsRegex.exec(folded)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (!isRangeFree(consumed, start, end)) {
        continue;
      }
      markConsumed(consumed, start, end);

      const dirText = match[1];
      const benchText = match[2];
      const valueText = match[4];
      const periodText = match[5];
      const isValidBenchmark = benchText === "vnindex" || benchText === "vn-index" || benchText.startsWith("thi");
      if (!isValidBenchmark) {
        unsupported.push(
          `Chưa hỗ trợ so sánh sức mạnh tương đối với '${raw.slice(start, end).trim()}'. Chỉ hỗ trợ chuẩn VNINDEX (ví dụ: 'mạnh hơn VNINDEX' hoặc 'yếu hơn VNINDEX').`
        );
        continue;
      }

      const isStronger = /^(?:manh|khoe|tot|vuot|outperform)/.test(dirText);
      if ((isStronger && /^(?:<|<=|duoi)$/.test(match[3] || "")) || (!isStronger && /^(?:>|>=|tren)$/.test(match[3] || ""))) {
        unsupported.push(buildUnsupportedMessage(raw.slice(start, end)));
        continue;
      }
      const operator = isStronger ? "gte" : "lte";
      let value = 0;
      if (valueText !== undefined) {
        const parsedVal = parseDecimal(valueText);
        if (parsedVal === null) {
          unsupported.push(buildUnsupportedMessage(raw.slice(start, end)));
          continue;
        }
        value = isStronger ? parsedVal : (parsedVal > 0 ? -parsedVal : parsedVal);
      }

      let period = DEFAULT_PERIOD;
      if (periodText !== undefined) {
        const parsedPeriod = Number(periodText);
        if (!Number.isInteger(parsedPeriod) || parsedPeriod < 2) {
          unsupported.push(
            `Chu kỳ so sánh VNINDEX không hợp lệ trong '${raw.slice(start, end).trim()}'. Vui lòng dùng số phiên >= 2 (mặc định 20 phiên).`
          );
          continue;
        }
        period = parsedPeriod;
      }

      matches.push({
        index: start,
        filter: {
          type: "relative_strength",
          operator,
          value,
          period
        }
      });
    }

    // 2. Near N-session high ("gần đỉnh N phiên")
    const nearHighRegex = /(?:(?:o\s+)?vung\s+|gan\s+|sat\s+|tiem\s+can\s+|quanh\s+|cach\s+)dinh(?:\s+(-?\d+)\s*phien)?(?:\s*\(?\s*(?:trong\s+vong|trong|duoi|<=|<|toi\s+da|khoang)?\s*([+-]?\d+(?:[.,]\d+)?)\s*%\s*\)?)?/g;
    while ((match = nearHighRegex.exec(folded)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (!isRangeFree(consumed, start, end)) {
        continue;
      }
      markConsumed(consumed, start, end);

      const periodText = match[1];
      const pctText = match[2];
      let period = DEFAULT_PERIOD;
      if (periodText !== undefined) {
        const parsedPeriod = Number(periodText);
        if (!Number.isInteger(parsedPeriod) || parsedPeriod < 2) {
          unsupported.push(
            `Số phiên đỉnh không hợp lệ trong '${raw.slice(start, end).trim()}'. Vui lòng nhập số phiên >= 2 (ví dụ: 'gần đỉnh 20 phiên').`
          );
          continue;
        }
        period = parsedPeriod;
      }

      let value = DEFAULT_NEAR_HIGH_PCT;
      if (pctText !== undefined) {
        const parsedPct = parseDecimal(pctText);
        if (parsedPct === null || parsedPct <= 0 || parsedPct >= 100) {
          unsupported.push(
            `Biên độ gần đỉnh không hợp lệ trong '${raw.slice(start, end).trim()}'. Vui lòng dùng phần trăm dương hợp lệ (mặc định 3%).`
          );
          continue;
        }
        value = parsedPct;
      }

      matches.push({
        index: start,
        filter: {
          type: "near_high",
          operator: "lte",
          value,
          period
        }
      });
    }

    // 3a. Volume ratio with explicit multiplier ("khối lượng gấp X / >= X lần bình quân")
    const volExplicitRegex = /(?:khoi\s+luong|kl|thanh\s+khoan|volume)(?:\s+giao\s+dich)?(?:\s+(dot\s+bien|tang|giam|cao|thap))?\s*(?:(gap)\s*(>=|<=|>|<|tu|tren|duoi)?|(>=|<=|>|<|tu|tren|duoi)(?:\s*gap)?)\s*([+-]?\d+(?:[.,]\d+)?)\s*(?:lan|x)?(?:\s*(?:so\s+voi\s+)?(?:binh\s+quan|trung\s+binh|tb|bq|ma)(?:\s+(-?\d+)(?:\s*phien)?)?)?(?:\s+tro\s+len)?/g;
    while ((match = volExplicitRegex.exec(folded)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (!isRangeFree(consumed, start, end)) {
        continue;
      }
      markConsumed(consumed, start, end);

      const modifier = match[1] || "";
      const opToken = match[3] || match[4] || "";
      const valueText = match[5];
      const periodText = match[6];

      const parsedVal = parseDecimal(valueText);
      if (parsedVal === null || parsedVal <= 0) {
        unsupported.push(
          `Hệ số khối lượng không hợp lệ trong '${raw.slice(start, end).trim()}'. Vui lòng nhập số dương (ví dụ: 'khối lượng gấp 1,5 lần bình quân').`
        );
        continue;
      }

      let period = DEFAULT_PERIOD;
      if (periodText !== undefined) {
        const parsedPeriod = Number(periodText);
        if (!Number.isInteger(parsedPeriod) || parsedPeriod < 2) {
          unsupported.push(
            `Chu kỳ bình quân khối lượng không hợp lệ trong '${raw.slice(start, end).trim()}'. Vui lòng nhập số phiên >= 2.`
          );
          continue;
        }
        period = parsedPeriod;
      }

      const isLte = opToken === "<=" || opToken === "<" || opToken === "duoi" || modifier === "giam" || modifier === "thap";
      matches.push({
        index: start,
        filter: {
          type: "volume_ratio",
          operator: isLte ? "lte" : "gte",
          value: parsedVal,
          period
        }
      });
    }

    // 3b. Volume increase without explicit multiplier ("khối lượng tăng", "khối lượng vượt bình quân")
    const volIncreaseRegex = /(?:khoi\s+luong|kl|thanh\s+khoan|volume)(?:\s+giao\s+dich)?\s+(?:tang|vuot\s+(?:binh\s+quan|trung\s+binh)|tren\s+(?:binh\s+quan|trung\s+binh))(?:\s*(?:so\s+voi\s+)?(?:binh\s+quan|trung\s+binh|tb|bq|ma)(?:\s+(-?\d+)\s*phien)?)?/g;
    while ((match = volIncreaseRegex.exec(folded)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (!isRangeFree(consumed, start, end)) {
        continue;
      }
      // Do not consume if immediately followed by a numeric comparison/multiplier that failed 3a
      const afterSlice = folded.slice(end).trimStart();
      if (/^(?:gap|>=|<=|>|<|[+-]?\d)/.test(afterSlice)) {
        continue;
      }
      markConsumed(consumed, start, end);

      let period = DEFAULT_PERIOD;
      if (match[1] !== undefined) {
        const parsedPeriod = Number(match[1]);
        if (!Number.isInteger(parsedPeriod) || parsedPeriod < 2) {
          unsupported.push(
            `Chu kỳ bình quân khối lượng không hợp lệ trong '${raw.slice(start, end).trim()}'. Vui lòng nhập số phiên >= 2.`
          );
          continue;
        }
        period = parsedPeriod;
      }

      matches.push({
        index: start,
        filter: {
          type: "volume_ratio",
          operator: "gte",
          value: 1,
          period
        }
      });
    }

    // 4. Price change percentage ("tăng/giảm >= X %")
    const changePctRegex = /(?:gia\s+|muc\s+|bien\s+dong\s+)?(tang|giam)(?:\s+(?:gia|manh|sau))?\s*(>=|<=|>|<|tu|tren|duoi|it\s+nhat)?\s*([+-]?\d+(?:[.,]\d+)?)\s*%(?:\s*(?:trong|qua)?\s*(-?\d+)\s*phien)?(?:\s+tro\s+len)?/g;
    while ((match = changePctRegex.exec(folded)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (!isRangeFree(consumed, start, end)) {
        continue;
      }
      markConsumed(consumed, start, end);

      const dir = match[1];
      const op = match[2] || "";
      const valText = match[3];
      const periodText = match[4];

      const parsedVal = parseDecimal(valText);
      if (parsedVal === null) {
        unsupported.push(buildUnsupportedMessage(raw.slice(start, end)));
        continue;
      }

      if (periodText !== undefined) {
        const parsedPeriod = Number(periodText);
        if (parsedPeriod !== 1) {
          unsupported.push(
            `Điều kiện '${raw.slice(start, end).trim()}' dùng chu kỳ ${periodText} phiên chưa được hỗ trợ cho % thay đổi giá. Hiện hỗ trợ biến động 1 phiên (tăng/giảm >= X%).`
          );
          continue;
        }
      }

      if (dir === "tang") {
        if (parsedVal < 0 || op === "<=" || op === "<" || op === "duoi") {
          unsupported.push(
            `Điều kiện '${raw.slice(start, end).trim()}' không hợp lệ. Để lọc cổ phiếu tăng giá, dùng 'tăng >= X%'; để lọc giảm giá, dùng 'giảm >= X%'.`
          );
          continue;
        }
        matches.push({
          index: start,
          filter: {
            type: "change_pct",
            operator: "gte",
            value: parsedVal,
            period: 1
          }
        });
      } else {
        // dir === "giam"
        if (parsedVal === 0 && (op === ">=" || op === "")) {
          matches.push({
            index: start,
            filter: {
              type: "change_pct",
              operator: "lte",
              value: 0,
              period: 1
            }
          });
          continue;
        }
        if ((parsedVal < 0 && (op === ">=" || op === ">" || op === "tren" || op === "tu")) || op === "<" || op === "duoi") {
          unsupported.push(
            `Điều kiện '${raw.slice(start, end).trim()}' không hợp lệ. Vui lòng viết 'giảm >= X%' (ví dụ: 'giảm >= 2%').`
          );
          continue;
        }
        matches.push({
          index: start,
          filter: {
            type: "change_pct",
            operator: "lte",
            value: -Math.abs(parsedVal),
            period: 1
          }
        });
      }
    }

    // 5. Inspect unconsumed regions for explicit symbols and unsupported spans
    const symbols = [];
    const seenSymbols = new Set();
    const unconsumedRegions = [];
    let regionStart = null;
    for (let i = 0; i <= folded.length; i += 1) {
      if (i < folded.length && !consumed[i]) {
        if (regionStart === null) {
          regionStart = i;
        }
      } else if (regionStart !== null) {
        unconsumedRegions.push({
          raw: raw.slice(regionStart, i),
          folded: folded.slice(regionStart, i)
        });
        regionStart = null;
      }
    }

    for (const region of unconsumedRegions) {
      // Split region by commas/semicolons/conjunctions using folded ASCII indices
      const subClauses = [];
      const delimiterRegex = /(?:[,;:&+]+|\s+-\s+|\b(?:va|dong\s+thoi|kem\s+theo|kem|voi|nhung)\b)/g;
      let lastIdx = 0;
      let delimMatch;
      while ((delimMatch = delimiterRegex.exec(region.folded)) !== null) {
        const partRaw = region.raw.slice(lastIdx, delimMatch.index).trim();
        if (partRaw) {
          subClauses.push(partRaw);
        }
        lastIdx = delimMatch.index + delimMatch[0].length;
      }
      const tailRaw = region.raw.slice(lastIdx).trim();
      if (tailRaw) {
        subClauses.push(tailRaw);
      }

      for (const clauseRaw of subClauses) {
        const clauseFolded = foldVi(clauseRaw).trim();
        if (!clauseFolded) {
          continue;
        }

        // Reject explicit disjunctions ("hoặc" / "or")
        if (/\b(?:hoac|or)\b/.test(clauseFolded)) {
          unsupported.push(
            `Chưa hỗ trợ toán tử lựa chọn 'hoặc' trong '${clauseRaw}'. Bộ lọc hiện chỉ kết hợp các điều kiện đồng thời (VÀ).`
          );
          continue;
        }

        // Strip harmless leading/trailing filler words using folded lengths
        const leadMatch = clauseFolded.match(
          /^(?:(?:toan\s+bo|tat\s+ca|loc|tim\s+kiem|tim|xem|danh\s+sach|danh\s+muc|nhung|cac|co\s+phieu|ma\s+co\s+phieu|ma|cp|co|dang|trong\s+phien|phien\s+hom\s+nay|hom\s+nay)(?:\s+|$))+/
        );
        const leadLen = leadMatch ? leadMatch[0].length : 0;
        let coreRaw = clauseRaw.slice(leadLen);
        let coreFolded = clauseFolded.slice(leadLen);

        const tailMatch = coreFolded.match(
          /(?:(?:\s+|^)(?:trong\s+phien|phien\s+hom\s+nay|hom\s+nay|dang|co))+$/
        );
        if (tailMatch) {
          coreRaw = coreRaw.slice(0, coreRaw.length - tailMatch[0].length);
          coreFolded = coreFolded.slice(0, coreFolded.length - tailMatch[0].length);
        }

        coreRaw = coreRaw.trim();
        coreFolded = coreFolded.trim();

        if (!coreFolded) {
          // Only filler words in this clause; valid only if there are actual filters/symbols elsewhere in the query
          continue;
        }

        // If the remaining clause has comparison operators, percentages, or standalone numbers, it's an unsupported predicate
        if (/[><=%]|\b\d+(?:[.,]\d+)?\b/.test(coreFolded)) {
          unsupported.push(buildUnsupportedMessage(clauseRaw));
          continue;
        }

        const rawTokens = coreRaw.split(/\s+/).filter(Boolean);
        const clauseSymbols = [];
        let allTokensAreValidSymbols = rawTokens.length > 0;

        for (const rawToken of rawTokens) {
          const cleanToken = rawToken.replace(/^(?:HOSE|HNX|UPCOM|HSX):/i, "");
          const foldedToken = foldVi(cleanToken);
          const hasDiacritics = cleanToken.toLowerCase() !== foldedToken;
          const isThreeCharTicker = /^[A-Za-z][A-Za-z0-9]{2}$/.test(cleanToken);

          if (
            hasDiacritics
            || !isThreeCharTicker
            || (NON_SYMBOL_TOKENS.has(foldedToken) && cleanToken !== cleanToken.toUpperCase())
            || /^(?:RSI|ATR|ADX|EMA|SMA|CCI|OBV|EPS|ETF|GDP|CPI)$/i.test(cleanToken)
          ) {
            allTokensAreValidSymbols = false;
            break;
          }
          clauseSymbols.push(cleanToken.toUpperCase());
        }

        if (allTokensAreValidSymbols) {
          for (const sym of clauseSymbols) {
            if (!seenSymbols.has(sym)) {
              seenSymbols.add(sym);
              symbols.push(sym);
            }
          }
        } else {
          unsupported.push(buildUnsupportedMessage(clauseRaw));
        }
      }
    }

    matches.sort((a, b) => a.index - b.index);
    const filters = matches.map((entry) => entry.filter);

    // If the user wrote only filler words (e.g. "cổ phiếu hôm nay") with no filters and no symbols, reject as unsupported
    if (filters.length === 0 && symbols.length === 0 && unsupported.length === 0) {
      unsupported.push(buildUnsupportedMessage(raw));
    }

    let summary;
    if (unsupported.length > 0) {
      summary = `Truy vấn có ${unsupported.length} điều kiện chưa hỗ trợ: ${unsupported[0]}`;
    } else {
      const parts = [];
      if (symbols.length > 0) {
        parts.push(`Mã: ${symbols.join(", ")}`);
      }
      for (const filter of filters) {
        parts.push(formatFilterSummary(filter));
      }
      summary = parts.length > 0 ? parts.join(" • ") : "Toàn bộ mã trong danh mục";
    }

    return {
      filters,
      symbols,
      unsupported,
      summary
    };
  }

  function parseTimestampMs(value) {
    if (value instanceof Date) {
      const ms = value.getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value) || value <= 0) {
        return null;
      }
      return value < 100000000000 ? value * 1000 : value;
    }
    if (typeof value !== "string") {
      return null;
    }
    const text = value.trim();
    if (!text) {
      return null;
    }
    if (/^\d+(?:\.\d+)?$/.test(text)) {
      return parseTimestampMs(Number(text));
    }
    const ms = Date.parse(text);
    return Number.isFinite(ms) ? ms : null;
  }

  function toVietnamDateKey(timestampInput, timestampMs) {
    if (typeof timestampInput === "string") {
      const directMatch = timestampInput.trim().match(/^(\d{4}-\d{2}-\d{2})$/);
      if (directMatch) {
        return directMatch[1];
      }
    }
    const date = new Date(timestampMs);
    if (Number.isNaN(date.getTime())) {
      return null;
    }
    const parts = dateFormatter.formatToParts(date);
    const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    if (!lookup.year || !lookup.month || !lookup.day) {
      return null;
    }
    return `${lookup.year}-${lookup.month}-${lookup.day}`;
  }

  function toFiniteNumber(value) {
    if (value === null || value === undefined || value === "") {
      return null;
    }
    const number = typeof value === "number" ? value : Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function normalizeBar(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    const rawTs = raw.timestamp ?? raw.start_time ?? raw.startTime ?? raw.time ?? raw.date ?? raw.t;
    const timestampMs = parseTimestampMs(rawTs);
    if (timestampMs === null) {
      return null;
    }
    const dateKey = toVietnamDateKey(rawTs, timestampMs);
    if (!dateKey) {
      return null;
    }

    const open = toFiniteNumber(raw.open ?? raw.o);
    const high = toFiniteNumber(raw.high ?? raw.h);
    const low = toFiniteNumber(raw.low ?? raw.l);
    const close = toFiniteNumber(raw.close ?? raw.c);
    if (open === null || high === null || low === null || close === null) {
      return null;
    }
    if (open <= 0 || high <= 0 || low <= 0 || close <= 0) {
      return null;
    }
    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
      return null;
    }

    const rawVol = raw.volume ?? raw.v;
    let volume = null;
    if (rawVol !== undefined && rawVol !== null && rawVol !== "") {
      const parsedVol = toFiniteNumber(rawVol);
      if (parsedVol === null || parsedVol < 0) {
        return null;
      }
      volume = parsedVol;
    }

    return {
      timestamp: typeof rawTs === "string" ? rawTs.trim() : new Date(timestampMs).toISOString(),
      timestampMs,
      dateKey,
      open,
      high,
      low,
      close,
      volume
    };
  }

  function normalizeBars(rawBars) {
    if (!Array.isArray(rawBars)) {
      return [];
    }
    const valid = [];
    for (let i = 0; i < rawBars.length; i += 1) {
      const bar = normalizeBar(rawBars[i]);
      if (bar) {
        valid.push({ bar, index: i });
      }
    }
    valid.sort((a, b) => a.bar.timestampMs - b.bar.timestampMs || a.index - b.index);

    const byDateKey = new Map();
    for (const entry of valid) {
      if (!byDateKey.has(entry.bar.dateKey)) {
        byDateKey.set(entry.bar.dateKey, entry.bar);
      }
    }
    return Array.from(byDateKey.values());
  }

  function computeNearHighPctForPeriod(bars, period) {
    if (!Array.isArray(bars) || !Number.isInteger(period) || period < 1 || bars.length < period) {
      return null;
    }
    const windowBars = bars.slice(-period);
    const latest = windowBars[windowBars.length - 1];
    let highestHigh = -Infinity;
    for (const bar of windowBars) {
      if (bar.high > highestHigh) {
        highestHigh = bar.high;
      }
    }
    if (!Number.isFinite(highestHigh) || highestHigh <= 0) {
      return null;
    }
    return round2(((highestHigh - latest.close) / highestHigh) * 100);
  }

  function computeVolumeRatioForPeriod(bars, period) {
    if (!Array.isArray(bars) || !Number.isInteger(period) || period < 1 || bars.length < period + 1) {
      return null;
    }
    const latest = bars[bars.length - 1];
    if (latest.volume === null || !Number.isFinite(latest.volume) || latest.volume <= 0) {
      return null;
    }
    const priorBars = bars.slice(-(period + 1), -1);
    let sumVolume = 0;
    for (const bar of priorBars) {
      if (bar.volume === null || !Number.isFinite(bar.volume) || bar.volume <= 0) {
        return null;
      }
      sumVolume += bar.volume;
    }
    const avgPriorVolume = sumVolume / period;
    if (!Number.isFinite(avgPriorVolume) || avgPriorVolume <= 0) {
      return null;
    }
    return round2(latest.volume / avgPriorVolume);
  }

  function computeRelativeStrengthForPeriod(bars, benchBars, period) {
    if (
      !Array.isArray(bars)
      || !Array.isArray(benchBars)
      || !Number.isInteger(period)
      || period < 2
      || bars.length < period
      || benchBars.length < period
    ) {
      return null;
    }
    const latestStock = bars[bars.length - 1];
    const benchByDate = new Map();
    for (const b of benchBars) {
      benchByDate.set(b.dateKey, b);
    }

    // Latest stock date must exist in benchmark and align with benchmark's current date
    const latestBench = benchBars[benchBars.length - 1];
    if (!benchByDate.has(latestStock.dateKey) || latestStock.dateKey !== latestBench.dateKey) {
      return null;
    }

    const commonPairs = [];
    for (const stockBar of bars) {
      const benchBar = benchByDate.get(stockBar.dateKey);
      if (benchBar) {
        commonPairs.push({
          dateKey: stockBar.dateKey,
          stock: stockBar,
          benchmark: benchBar
        });
      }
    }

    if (commonPairs.length < period) {
      return null;
    }

    const windowPairs = commonPairs.slice(-period);
    const firstPair = windowPairs[0];
    const lastPair = windowPairs[windowPairs.length - 1];
    if (
      lastPair.dateKey !== latestStock.dateKey
      || firstPair.stock.close <= 0
      || firstPair.benchmark.close <= 0
    ) {
      return null;
    }

    const stockReturn = ((lastPair.stock.close - firstPair.stock.close) / firstPair.stock.close) * 100;
    const benchReturn = ((lastPair.benchmark.close - firstPair.benchmark.close) / firstPair.benchmark.close) * 100;
    return round2(stockReturn - benchReturn);
  }

  function computeMetrics(rawBars, benchmarkBars = [], options = {}) {
    const bars = normalizeBars(rawBars);
    const benchBars = normalizeBars(benchmarkBars);
    const barCount = bars.length;

    if (barCount === 0) {
      return {
        changePct: null,
        returnPct: null,
        relativeStrengthPct: null,
        volumeRatio: null,
        nearHighPct: null,
        asOf: null,
        barCount: 0
      };
    }

    const latest = bars[barCount - 1];
    const asOf = latest.dateKey;

    let changePct = null;
    if (barCount >= 2) {
      const prev = bars[barCount - 2];
      if (prev.close > 0) {
        changePct = round2(((latest.close - prev.close) / prev.close) * 100);
      }
    }

    const returnPeriod = Number.isInteger(options?.returnPeriod) && options.returnPeriod >= 2
      ? options.returnPeriod
      : DEFAULT_PERIOD;
    let returnPct = null;
    if (barCount >= returnPeriod) {
      const startBar = bars[barCount - returnPeriod];
      if (startBar.close > 0) {
        returnPct = round2(((latest.close - startBar.close) / startBar.close) * 100);
      }
    }

    const rsPeriod = Number.isInteger(options?.rsPeriod) && options.rsPeriod >= 2
      ? options.rsPeriod
      : DEFAULT_PERIOD;
    const relativeStrengthPct = computeRelativeStrengthForPeriod(bars, benchBars, rsPeriod);

    const volumePeriod = Number.isInteger(options?.volumePeriod) && options.volumePeriod >= 1
      ? options.volumePeriod
      : DEFAULT_PERIOD;
    const volumeRatio = computeVolumeRatioForPeriod(bars, volumePeriod);

    const nearHighPeriod = Number.isInteger(options?.nearHighPeriod) && options.nearHighPeriod >= 1
      ? options.nearHighPeriod
      : DEFAULT_PERIOD;
    const nearHighPct = computeNearHighPctForPeriod(bars, nearHighPeriod);

    return {
      changePct,
      returnPct,
      relativeStrengthPct,
      volumeRatio,
      nearHighPct,
      asOf,
      barCount
    };
  }

  function normalizeSymbol(value) {
    if (value === null || value === undefined) {
      return null;
    }
    const clean = String(value).trim().replace(/^(?:HOSE|HNX|UPCOM|HSX):/i, "").toUpperCase();
    return /^[A-Z][A-Z0-9]{2}$/.test(clean) ? clean : null;
  }

  function normalizeSector(value) {
    if (value === null || value === undefined) {
      return UNCLASSIFIED_SECTOR;
    }
    const trimmed = String(value).trim();
    if (!trimmed) {
      return UNCLASSIFIED_SECTOR;
    }
    const folded = foldVi(trimmed);
    if (folded === "chua phan nganh" || folded === "unclassified" || folded === "unknown" || folded === "n/a") {
      return UNCLASSIFIED_SECTOR;
    }
    return trimmed;
  }

  function evaluateFilterOnSymbol(filter, bars, benchBars, baseMetrics) {
    const period = Number.isInteger(filter.period) && filter.period >= 1 ? filter.period : DEFAULT_PERIOD;

    if (filter.type === "relative_strength") {
      const metricValue = period === DEFAULT_PERIOD
        ? baseMetrics.relativeStrengthPct
        : computeRelativeStrengthForPeriod(bars, benchBars, period);
      if (metricValue === null) {
        return {
          missingReason: `Thiếu dữ liệu chuẩn VNINDEX hoặc chưa đủ ${period} phiên giao dịch trùng ngày để tính sức mạnh tương đối (RS).`,
          passed: false,
          explanation: null
        };
      }
      const passed = filter.operator === "gte" ? metricValue >= filter.value : metricValue <= filter.value;
      const sign = metricValue > 0 ? `+${metricValue}%` : `${metricValue}%`;
      const explanation = passed
        ? `RS ${period} phiên đạt ${sign} (${filter.operator === "gte" ? "mạnh hơn" : "yếu hơn"} VNINDEX)`
        : null;
      return { missingReason: null, passed, explanation, metricValue };
    }

    if (filter.type === "near_high") {
      const metricValue = computeNearHighPctForPeriod(bars, period);
      if (metricValue === null) {
        return {
          missingReason: `Chưa đủ ${period} phiên hợp lệ để tính khoảng cách tới đỉnh ${period} phiên (hiện có ${bars.length} phiên).`,
          passed: false,
          explanation: null
        };
      }
      const passed = filter.operator === "lte" ? metricValue <= filter.value : metricValue >= filter.value;
      const explanation = passed
        ? `Cách đỉnh ${period} phiên ${metricValue}% (<= ${filter.value}%)`
        : null;
      return { missingReason: null, passed, explanation, metricValue };
    }

    if (filter.type === "volume_ratio") {
      const metricValue = period === DEFAULT_PERIOD
        ? baseMetrics.volumeRatio
        : computeVolumeRatioForPeriod(bars, period);
      if (metricValue === null) {
        return {
          missingReason: `Chưa đủ ${period + 1} phiên có khối lượng hợp lệ để tính tỷ lệ khối lượng so với bình quân ${period} phiên (hiện có ${bars.length} phiên).`,
          passed: false,
          explanation: null
        };
      }
      const passed = filter.operator === "gte" ? metricValue >= filter.value : metricValue <= filter.value;
      const opText = filter.operator === "gte" ? ">=" : "<=";
      const explanation = passed
        ? `Khối lượng gấp ${metricValue} lần bình quân ${period} phiên (${opText} ${filter.value}x)`
        : null;
      return { missingReason: null, passed, explanation, metricValue };
    }

    if (filter.type === "change_pct") {
      const metricValue = baseMetrics.changePct;
      if (metricValue === null) {
        return {
          missingReason: `Cần ít nhất 2 phiên hợp lệ để tính phần trăm thay đổi giá (hiện có ${bars.length} phiên).`,
          passed: false,
          explanation: null
        };
      }
      const passed = filter.operator === "gte" ? metricValue >= filter.value : metricValue <= filter.value;
      const sign = metricValue > 0 ? `+${metricValue}%` : `${metricValue}%`;
      const opText = filter.operator === "gte" ? `>= +${filter.value}%` : `<= ${filter.value}%`;
      const explanation = passed
        ? `Biến động giá 1 phiên đạt ${sign} (${opText})`
        : null;
      return { missingReason: null, passed, explanation, metricValue };
    }

    return {
      missingReason: `Loại bộ lọc '${filter.type}' không được hỗ trợ.`,
      passed: false,
      explanation: null
    };
  }

  function screenUniverse(histories, benchmarkBars, query) {
    const parsedQuery = typeof query === "string" || query === null || query === undefined
      ? parseQuery(query ?? "")
      : {
          filters: Array.isArray(query?.filters) ? query.filters : [],
          symbols: Array.isArray(query?.symbols) ? query.symbols : [],
          unsupported: Array.isArray(query?.unsupported) ? query.unsupported : [],
          summary: typeof query?.summary === "string" ? query.summary : ""
        };

    if (parsedQuery.unsupported.length > 0) {
      return {
        rows: [],
        missing: [],
        unsupported: [...parsedQuery.unsupported]
      };
    }

    const inputHistories = Array.isArray(histories) ? histories : [];
    const benchBars = normalizeBars(benchmarkBars);
    const requestedSymbols = new Set(
      parsedQuery.symbols.map((sym) => normalizeSymbol(sym)).filter(Boolean)
    );
    const hasSymbolFilter = requestedSymbols.size > 0;
    const seenRequestedSymbols = new Set();

    const rows = [];
    const missing = [];

    for (const item of inputHistories) {
      const symbol = normalizeSymbol(item?.symbol);
      if (!symbol) {
        missing.push({
          symbol: String(item?.symbol || "UNKNOWN").trim() || "UNKNOWN",
          reason: "Mã cổ phiếu không hợp lệ (cần mã 3 ký tự hợp lệ)."
        });
        continue;
      }

      if (hasSymbolFilter) {
        if (!requestedSymbols.has(symbol)) {
          continue;
        }
        seenRequestedSymbols.add(symbol);
      }

      const sector = normalizeSector(item?.sector);
      const bars = normalizeBars(item?.bars);
      if (bars.length === 0) {
        missing.push({
          symbol,
          reason: "Không có dữ liệu nến OHLCV hợp lệ."
        });
        continue;
      }

      const nearHighFilters = parsedQuery.filters.filter((f) => f.type === "near_high");
      const nearHighPeriodOption = nearHighFilters.length > 0
        ? nearHighFilters[nearHighFilters.length - 1].period
        : DEFAULT_PERIOD;
      const metrics = computeMetrics(bars, benchBars, { nearHighPeriod: nearHighPeriodOption });

      if (parsedQuery.filters.length === 0) {
        const explanations = [`Khớp truy vấn (${metrics.barCount} phiên hợp lệ, tính đến ${metrics.asOf})`];
        rows.push({
          symbol,
          sector,
          metrics,
          matched: true,
          explanations
        });
        continue;
      }

      const missingReasons = [];
      const explanations = [];
      let allPassed = true;

      for (const filter of parsedQuery.filters) {
        const evaluation = evaluateFilterOnSymbol(filter, bars, benchBars, metrics);
        if (evaluation.missingReason) {
          missingReasons.push(evaluation.missingReason);
          allPassed = false;
        } else if (!evaluation.passed) {
          allPassed = false;
        } else if (evaluation.explanation) {
          explanations.push(evaluation.explanation);
        }
      }

      if (missingReasons.length > 0) {
        missing.push({
          symbol,
          reason: missingReasons.join(" ")
        });
        continue;
      }

      if (allPassed) {
        rows.push({
          symbol,
          sector,
          metrics,
          matched: true,
          explanations
        });
      }
    }

    if (hasSymbolFilter) {
      for (const reqSym of requestedSymbols) {
        if (!seenRequestedSymbols.has(reqSym)) {
          missing.push({
            symbol: reqSym,
            reason: `Không tìm thấy lịch sử dữ liệu của mã ${reqSym} trong danh mục.`
          });
        }
      }
    }

    return {
      rows,
      missing,
      unsupported: []
    };
  }

  function averageNonNull(values) {
    const valid = values.filter((v) => v !== null && v !== undefined && Number.isFinite(v));
    if (valid.length === 0) {
      return null;
    }
    const total = valid.reduce((acc, val) => acc + val, 0);
    return round2(total / valid.length);
  }

  function buildMarketMap(histories, benchmarkBars = []) {
    const inputHistories = Array.isArray(histories) ? histories : [];
    const benchBars = normalizeBars(benchmarkBars);
    const requested = inputHistories.length;

    const prepared = [];
    for (const item of inputHistories) {
      const symbol = normalizeSymbol(item?.symbol);
      if (!symbol) {
        continue;
      }
      const bars = normalizeBars(item?.bars);
      if (bars.length === 0) {
        continue;
      }
      const sector = normalizeSector(item?.sector);
      const metrics = computeMetrics(bars, benchBars);
      prepared.push({
        symbol,
        sector,
        metrics
      });
    }

    let asOf = null;
    if (benchBars.length > 0) {
      asOf = benchBars[benchBars.length - 1].dateKey;
    } else if (prepared.length > 0) {
      asOf = prepared
        .map((entry) => entry.metrics.asOf)
        .filter(Boolean)
        .sort()
        .pop() || null;
    }

    const availableEntries = asOf
      ? prepared.filter((entry) => entry.metrics.asOf === asOf)
      : [];

    const available = availableEntries.length;
    const classified = availableEntries.filter((entry) => entry.sector !== UNCLASSIFIED_SECTOR).length;

    const groupMap = new Map();
    for (const entry of availableEntries) {
      if (!groupMap.has(entry.sector)) {
        groupMap.set(entry.sector, []);
      }
      groupMap.get(entry.sector).push({
        symbol: entry.symbol,
        metrics: entry.metrics
      });
    }

    const groups = [];
    for (const [sector, symbols] of groupMap.entries()) {
      symbols.sort((a, b) => a.symbol.localeCompare(b.symbol));
      const changePct = averageNonNull(symbols.map((s) => s.metrics.changePct));
      const relativeStrengthPct = averageNonNull(symbols.map((s) => s.metrics.relativeStrengthPct));
      groups.push({
        sector,
        changePct,
        relativeStrengthPct,
        symbolCount: symbols.length,
        symbols
      });
    }

    groups.sort((a, b) => {
      if (a.sector === UNCLASSIFIED_SECTOR && b.sector !== UNCLASSIFIED_SECTOR) {
        return 1;
      }
      if (b.sector === UNCLASSIFIED_SECTOR && a.sector !== UNCLASSIFIED_SECTOR) {
        return -1;
      }
      const aChange = a.changePct ?? -Infinity;
      const bChange = b.changePct ?? -Infinity;
      if (bChange !== aChange) {
        return bChange - aChange;
      }
      return a.sector.localeCompare(b.sector, "vi");
    });

    return {
      groups,
      coverage: {
        requested,
        available,
        classified
      },
      asOf
    };
  }

  function parseCsvLine(line, lineNumber) {
    const fields = [];
    let current = "";
    let inQuotes = false;
    let quoteClosed = false;

    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < line.length && line[i + 1] === '"') {
            current += '"';
            i += 1;
          } else {
            inQuotes = false;
            quoteClosed = true;
          }
        } else {
          current += ch;
        }
      } else if (ch === '"') {
        if (current.trim() !== "") {
          throw new Error(`Dòng ${lineNumber}: Trường CSV có dấu ngoặc kép không hợp lệ.`);
        }
        inQuotes = true;
        quoteClosed = false;
      } else if (ch === ",") {
        fields.push(current.trim());
        current = "";
        quoteClosed = false;
      } else {
        if (quoteClosed && !/\s/.test(ch)) {
          throw new Error(`Dòng ${lineNumber}: Ký tự không hợp lệ sau dấu đóng ngoặc kép.`);
        }
        current += ch;
      }
    }

    if (inQuotes) {
      throw new Error(`Dòng ${lineNumber}: Thiếu dấu đóng ngoặc kép trong CSV.`);
    }

    fields.push(current.trim());
    return fields;
  }

  function isValidSectorGroupName(sector) {
    if (typeof sector !== "string") {
      return false;
    }
    const trimmed = sector.trim();
    if (trimmed.length < 2 || trimmed.length > 120) {
      return false;
    }
    // Reject HTML/script injection, control characters, or strings without any letters
    if (/[<>[\]{}\x00-\x1F\x7F]/.test(trimmed)) {
      return false;
    }
    if (!/\p{L}/u.test(trimmed)) {
      return false;
    }
    return true;
  }

  function parseSectorCsv(text) {
    if (typeof text !== "string" || !text.trim()) {
      throw new Error("Dữ liệu CSV phân ngành trống hoặc không hợp lệ (missing header).");
    }

    const cleanText = text.replace(/^\uFEFF/, "");
    const rawLines = cleanText.split(/\r?\n/);
    const nonEmptyLines = [];
    for (let i = 0; i < rawLines.length; i += 1) {
      if (rawLines[i].trim() !== "") {
        nonEmptyLines.push({ line: rawLines[i], lineNumber: i + 1 });
      }
    }

    if (nonEmptyLines.length === 0) {
      throw new Error("Dữ liệu CSV trống, thiếu dòng tiêu đề (missing header).");
    }

    const headerEntry = nonEmptyLines[0];
    const headerFields = parseCsvLine(headerEntry.line, headerEntry.lineNumber);
    if (headerFields.length !== 2) {
      throw new Error("Dòng tiêu đề CSV (header) phải gồm đúng 2 cột: symbol,sector (hoặc mã,ngành).");
    }

    const col0 = foldVi(headerFields[0]).replace(/\s+/g, " ").trim();
    const col1 = foldVi(headerFields[1]).replace(/\s+/g, " ").trim();

    let symbolIdx = -1;
    let sectorIdx = -1;
    if (CSV_SYMBOL_HEADERS.has(col0) && CSV_SECTOR_HEADERS.has(col1)) {
      symbolIdx = 0;
      sectorIdx = 1;
    } else if (CSV_SECTOR_HEADERS.has(col0) && CSV_SYMBOL_HEADERS.has(col1)) {
      symbolIdx = 1;
      sectorIdx = 0;
    } else {
      throw new Error(
        "Thiếu dòng tiêu đề CSV hợp lệ (missing header). Cần tiêu đề 'symbol,sector' hoặc 'mã,ngành'."
      );
    }

    const dataLines = nonEmptyLines.slice(1);
    if (dataLines.length === 0) {
      throw new Error("CSV không có dữ liệu mã cổ phiếu nào sau dòng tiêu đề.");
    }
    if (dataLines.length > MAX_CSV_ROWS) {
      throw new Error(`Số dòng CSV (${dataLines.length}) vượt quá giới hạn tối đa ${MAX_CSV_ROWS} dòng.`);
    }

    const result = [];
    const indexBySymbol = new Map();

    for (const entry of dataLines) {
      const fields = parseCsvLine(entry.line, entry.lineNumber);
      if (fields.length !== 2) {
        throw new Error(`Dòng ${entry.lineNumber}: Phải có đúng 2 cột (symbol,sector).`);
      }

      const rawSymbol = fields[symbolIdx];
      const rawSector = fields[sectorIdx];
      const symbol = normalizeSymbol(rawSymbol);
      if (!symbol) {
        throw new Error(`Dòng ${entry.lineNumber}: Mã cổ phiếu (symbol) '${rawSymbol}' không hợp lệ.`);
      }

      if (!isValidSectorGroupName(rawSector)) {
        throw new Error(`Dòng ${entry.lineNumber}: Nhóm ngành (sector) '${rawSector}' không hợp lệ.`);
      }

      const sector = rawSector.trim();
      if (indexBySymbol.has(symbol)) {
        result[indexBySymbol.get(symbol)] = { symbol, sector };
      } else {
        indexBySymbol.set(symbol, result.length);
        result.push({ symbol, sector });
      }
    }

    return result;
  }

  const api = {
    parseQuery,
    computeMetrics,
    screenUniverse,
    buildMarketMap,
    parseSectorCsv
  };

  globalScope.FinPilotMarketWorkbench = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
