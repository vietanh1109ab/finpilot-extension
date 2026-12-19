const fs = require("fs");
const path = require("path");
const vm = require("vm");
const privacyEngine = require("../privacy-engine.js");

const source = fs.readFileSync(path.resolve(__dirname, "..", "background.js"), "utf8");
const noopListener = { addListener() {} };
const sandbox = {
  console,
  fetch,
  AbortController,
  setTimeout,
  clearTimeout,
  URL,
  TextDecoder,
  FinPilotPrivacyEngine: privacyEngine,
  chrome: {
    runtime: { onMessage: noopListener, onConnect: noopListener },
    permissions: { contains: async () => true },
    storage: {
      local: {
        get: async () => ({ finpilotPrivacyConsentV1: privacyEngine.createConsent({ news: true }, 1000) }),
        set: async () => {}
      }
    }
  }
};

vm.createContext(sandbox);
vm.runInContext(source, sandbox);

const cases = [
  {
    symbol: "FPT",
    text: "FPT truong lien cap 8472m2 106 phong hoc FPT Schools DNA cong nghe",
    category: "corporate_pr",
    relevance: "noise"
  },
  {
    symbol: "ACB",
    text: "ACB du lich he mo the tin dung nhan voucher uu dai Traveloka Agoda",
    category: "promotion",
    relevance: "noise"
  },
  {
    symbol: "LPB",
    text: "LPB giao dich thoa thuan dot bien hon 7500 ty dong sang tay",
    category: "block_deal",
    relevance: "direct"
  },
  {
    symbol: "BSR",
    text: "BSR chot ngay chi hon 1500 ty dong tra co tuc",
    category: "capital_action",
    relevance: "direct"
  }
];

async function main() {
  const failures = [];
  for (const item of cases) {
    const category = sandbox.classifyCafeFCategory(item.text);
    const relevance = sandbox.classifyCafeFRelevance(item.symbol, item.text, category);
    const impactScore = sandbox.calculateCafeFImpactScore(category, relevance);
    if (category !== item.category || relevance !== item.relevance) {
      failures.push(`${item.symbol}: expected ${item.category}/${item.relevance}, got ${category}/${relevance}`);
    }
    if (relevance === "noise" && impactScore !== 0) {
      failures.push(`${item.symbol}: noise must have impact score 0`);
    }
    if (relevance === "direct" && impactScore < 55) {
      failures.push(`${item.symbol}: direct news must clear materiality threshold`);
    }
  }

  const articles = {
    "fpt-future-20260720120000.chn": "2026-07-22T09:00:00+07:00",
    "fpt-too-old-20260719120000.chn": "2026-06-01T09:00:00+07:00",
    "fpt-eligible-20260718120000.chn": "2026-07-18T09:00:00+07:00"
  };
  const searchHtml = Object.keys(articles)
    .map((slug) => `<a href="https://cafef.vn/${slug}">FPT</a>`)
    .join("\n");
  sandbox.fetch = async (url) => {
    const href = String(url);
    if (href.includes("tim-kiem")) {
      return { ok: true, status: 200, text: async () => searchHtml };
    }
    const slug = Object.keys(articles).find((item) => href.includes(item));
    const publishedAt = articles[slug];
    return {
      ok: true,
      status: 200,
      text: async () => [
        '<meta property="og:title" content="FPT loi nhuan tang">',
        '<meta property="og:description" content="FPT bao loi nhuan tang">',
        `<meta property="article:published_time" content="${publishedAt}">`
      ].join("")
    };
  };

  const pipelineResult = await sandbox.fetchCafeFNews({
    symbol: "FPT",
    timestamp: "2026-07-21T14:00:00+07:00",
    lookbackDays: 30
  });
  const publishedTimes = pipelineResult.items.map((item) => item.published_at);
  if (publishedTimes.length !== 1 || publishedTimes[0] !== articles["fpt-eligible-20260718120000.chn"]) {
    failures.push(`CafeF detail re-filter failed: ${JSON.stringify(publishedTimes)}`);
  }

  if (failures.length) {
    console.error("News classifier regression failed:");
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }

  console.log(`News classifier regression passed: ${cases.length}/${cases.length} classifiers + pipeline bounds`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
