const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const alertPolicy = require("../alert-policy.js");
const privacyEngine = require("../privacy-engine.js");
const source = fs.readFileSync(path.resolve(__dirname, "..", "background.js"), "utf8");
const store = {
  finpilotPrivacyConsentV1: privacyEngine.createConsent({ email: true }, 1000),
  finpilotAlertSettings: {
    emailEnabled: true,
    webhookUrl: "https://script.google.com/macros/s/demo/exec",
    email: "demo@example.com",
    sharedSecret: "12345678"
  }
};
let responseFactory = (request) => ({
  ok: true,
  event_id: request.event.event_id,
  grouped_event_ids: request.event.grouped_event_ids
});
let fetchCount = 0;
const noopListener = { addListener() {} };
const clone = (value) => value === undefined ? undefined : structuredClone(value);
const sandbox = {
  console,
  AbortController,
  URL,
  TextDecoder,
  FinPilotAlertPolicy: alertPolicy,
  FinPilotPrivacyEngine: privacyEngine,
  setTimeout: (callback, delay) => {
    if (delay === 8000 || delay === 15000 || delay === 30000) {
      return 0;
    }
    return setTimeout(callback, 0);
  },
  clearTimeout: (timeout) => clearTimeout(timeout),
  fetch: async (_url, options) => {
    fetchCount += 1;
    const request = JSON.parse(options.body);
    const response = responseFactory(request);
    return {
      ok: true,
      status: 200,
      text: async () => typeof response === "string" ? response : JSON.stringify(response)
    };
  },
  chrome: {
    runtime: {
      onMessage: noopListener,
      onConnect: noopListener,
      onStartup: noopListener,
      onInstalled: noopListener
    },
    permissions: { contains: async () => true },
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
vm.runInContext(source, sandbox);

function createEvent() {
  return {
    event_id: "FPT-webhook-1",
    symbol: "FPT",
    severity: "strong",
    triggered_rules: [{ type: "volume_spike", label: "Volume", value: 4 }],
    market_snapshot: { price: 100 }
  };
}

async function expectFailure(pattern) {
  const event = createEvent();
  await assert.rejects(() => sandbox.sendAlertWebhook(event, false), pattern);
}

async function main() {
  const success = await sandbox.sendAlertWebhook(createEvent(), false);
  assert.strictEqual(success.sent, true, "valid JSON acknowledgement should be accepted");

  responseFactory = () => "<html>logged in</html>";
  await expectFailure(/JSON/i);

  responseFactory = () => ({ ok: true, event_id: "wrong-event" });
  await expectFailure(/event_id/i);

  const grouped = {
    ...createEvent(),
    event_id: "FPT-grouped-1",
    grouped_count: 2,
    grouped_event_ids: ["FPT-a", "FPT-b"]
  };
  responseFactory = (request) => ({
    ok: true,
    event_id: request.event.event_id,
    grouped_event_ids: ["FPT-b", "FPT-a"]
  });
  await assert.rejects(() => sandbox.sendAlertWebhook(grouped, false), /grouped_event_ids/i);

  responseFactory = (request) => ({ ok: false, event_id: request.event.event_id, error: "rejected" });
  await expectFailure(/rejected/i);

  store.finpilotAlertSettings.webhookUrl = "https://script.google.com/macros/s/demo/dev";
  const fetchBeforeDev = fetchCount;
  await expectFailure(/Webhook Google Apps Script/i);
  assert.strictEqual(fetchCount, fetchBeforeDev, "production /dev webhook must fail before network access");

  await assert.rejects(() => sandbox.sendAlertWebhook({}, true), /Webhook Google Apps Script/i);
  assert.strictEqual(fetchCount, fetchBeforeDev, "test /dev webhook must fail before network access");

  store.finpilotAlertSettings.webhookUrl = "https://script.google.com/macros/s/demo/exec";
  responseFactory = (request) => ({ ok: true, event_id: request.event.event_id });
  const testResult = await sandbox.sendAlertWebhook({}, true);
  assert.strictEqual(testResult.sent, true, "test mode must use an /exec deployment");

  console.log("Background webhook regression passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
