const fs = require("fs");

const CDP_URL = process.env.FINPILOT_CDP_URL || "http://127.0.0.1:9223";
const SCREENSHOT_PATH = process.env.FINPILOT_UI_SCREENSHOT || "C:\\Temp\\finpilot-ui-0.13.2.png";
const ROOT_SELECTOR = '#finpilot-extension-root[data-build-version="0.13.2"]';

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message || "CDP command failed"));
      else resolve(message);
    }
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  return {
    send(method, params = {}) {
      const callId = ++id;
      ws.send(JSON.stringify({ id: callId, method, params }));
      return new Promise((resolve, reject) => pending.set(callId, { resolve, reject }));
    },
    close() {
      ws.close();
    }
  };
}

async function evaluate(client, expression) {
  const response = await client.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (response.result?.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.text || "Runtime.evaluate failed");
  }
  return response.result?.result?.value;
}

async function dispatchTrustedClick(client, point) {
  await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
  await client.send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 });
  await client.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1 });
}

async function main() {
  const targets = await (await fetch(`${CDP_URL}/json`)).json();
  const page = targets.find((target) => target.type === "page" && target.url.includes("iboard.ssi.com.vn"));
  if (!page) throw new Error("Không tìm thấy tab iBoard trên CDP 9223");

  const client = await connect(page.webSocketDebuggerUrl);
  try {
    await client.send("Runtime.enable");
    await client.send("Page.enable");
    await client.send("Page.bringToFront");
    await client.send("Page.reload", { ignoreCache: true });
    await new Promise((resolve) => setTimeout(resolve, 1200));

    async function clickControl(selector) {
      const point = await evaluate(client, `(() => {
        const button = document.querySelector(${JSON.stringify(ROOT_SELECTOR)})?.querySelector(${JSON.stringify(selector)});
        if (!button) throw new Error('Missing control: ' + ${JSON.stringify(selector)});
        const rect = button.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        if (!button.contains(document.elementFromPoint(x, y))) throw new Error('Control does not receive pointer input: ' + ${JSON.stringify(selector)});
        return { x, y };
      })()`);
      await dispatchTrustedClick(client, point);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    async function assertOnboardingStep(step) {
      const actual = await evaluate(client, `(() => {
        const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
        return root?.querySelector('.fp-onboarding-dialog')
          ? root.querySelectorAll('.fp-onboarding-progress .fp-active').length : 0;
      })()`);
      if (actual !== step) throw new Error(`Expected onboarding step ${step}, got ${actual}`);
    }
    await evaluate(client, `(async () => {
      for (let index = 0; index < 75; index += 1) {
        if (document.querySelector(${JSON.stringify(ROOT_SELECTOR)})?.querySelector('.fp-onboarding-dialog')) return;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      throw new Error('Onboarding did not open');
    })()`);
    await clickControl('.fp-onboarding-next');
    await assertOnboardingStep(2);
    await clickControl('.fp-onboarding-back');
    await assertOnboardingStep(1);
    await clickControl('.fp-onboarding-next');
    await clickControl('.fp-onboarding-next');
    await assertOnboardingStep(3);
    await clickControl('.fp-onboarding-next');
    await assertOnboardingStep(0);
    await clickControl('.fp-launcher');
    await clickControl('.fp-chat-menu-toggle');
    await clickControl('.fp-chat-menu-item[data-view="settings"]');
    for (const action of ['.fp-onboarding-close', 'Escape', '.fp-onboarding-skip']) {
      await clickControl('.fp-onboarding-restart');
      await assertOnboardingStep(1);
      if (action === 'Escape') {
        await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      } else {
        await clickControl(action);
      }
      await assertOnboardingStep(0);
    }
    await clickControl('.fp-onboarding-restart');
    console.log('Onboarding trusted input passed: Next, Back, Finish, Close, Escape, Skip');
    // Restore the first-run UI expected by the rest of this smoke test.
    await evaluate(client, `document.querySelector(${JSON.stringify(ROOT_SELECTOR)}).querySelector('.fp-chat-close').click()`);

    const scanPreparation = await evaluate(client, `(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      for (let index = 0; index < 75; index += 1) {
        const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
        if (root?.querySelector('.fp-launcher') && root.querySelector('.fp-onboarding-dialog')) break;
        await sleep(200);
      }
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      if (!root) return { ready: false, reason: 'Không tìm thấy FinPilot 0.13.2' };
      const onboardingDialog = root.querySelector('.fp-onboarding-dialog');
      const onboardingChecks = {
        visible: Boolean(onboardingDialog && !root.querySelector('.fp-onboarding-layer')?.classList.contains('fp-hidden')),
        modal: onboardingDialog?.getAttribute('aria-modal') === 'true',
        stepCount: root.querySelectorAll('.fp-onboarding-progress span').length
      };
      root.querySelector('.fp-onboarding-skip')?.click();
      await sleep(120);
      const launcher = root.querySelector('.fp-launcher');
      launcher.click();
      await sleep(100);
      const draft = root.querySelector('.fp-chat-input');
      draft.value = 'Bản nháp cần giữ khi đổi màn';
      draft.dispatchEvent(new Event('input', { bubbles: true }));
      root.querySelector('.fp-main-nav-button[data-view="scan"]').click();
      root.querySelector('.fp-main-nav-button[data-view="chat"]').click();
      const restoredDraft = root.querySelector('.fp-chat-input');
      if (restoredDraft.value !== 'Bản nháp cần giữ khi đổi màn') throw new Error('Chat draft lost while navigating');
      restoredDraft.value = '';
      restoredDraft.dispatchEvent(new Event('input', { bubbles: true }));
      root.querySelector('.fp-chat-menu-toggle')?.click();
      await sleep(60);
      root.querySelector('.fp-chat-menu-item[data-view="alerts"]')?.click();
      await sleep(120);
      const alertText = root.querySelector('.fp-chat-panel')?.textContent || '';
      const policyText = root.querySelector('.fp-alert-policy-summary')?.textContent || '';
      const alertChecks = {
        hasVolumePrimary: alertText.includes('Khối lượng đã khớp'),
        hasSmartPolicy: policyText.includes('Gom') && policyText.includes('nghỉ') && policyText.includes('/ngày'),
        hasSecureOptionsAction: Boolean(root.querySelector('.fp-open-options')),
        hasSecretInput: Boolean(root.querySelector('.fp-settings-key, .fp-alert-secret, .fp-alert-webhook'))
      };
      root.querySelector('.fp-chat-back')?.click();
      await sleep(100);
      root.querySelector('.fp-chat-menu-toggle')?.click();
      await sleep(60);
      root.querySelector('.fp-chat-menu-item[data-view="scan"]')?.click();
      const scanDeadline = Date.now() + 12000;
      let scanButton = null;
      while (Date.now() < scanDeadline) {
        scanButton = root.querySelector('.fp-watchlist-scan');
        if (scanButton || root.querySelector('.fp-scan-row') || root.querySelector('.fp-view-error')) break;
        await sleep(200);
      }
      const rect = scanButton?.getBoundingClientRect();
      return {
        ready: true,
        onboardingChecks,
        alertChecks,
        needScan: !root.querySelector('.fp-scan-row'),
        scanPoint: rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null
      };
    })()`);
    if (!scanPreparation?.ready) {
      throw new Error(scanPreparation?.reason || "Không chuẩn bị được UI smoke");
    }
    if (!scanPreparation.onboardingChecks?.visible || !scanPreparation.onboardingChecks?.modal || scanPreparation.onboardingChecks?.stepCount !== 3) {
      throw new Error(JSON.stringify({ onboardingChecks: scanPreparation.onboardingChecks }));
    }
    if (scanPreparation.needScan) {
      if (!scanPreparation.scanPoint) throw new Error("Không tìm thấy nút Quét bảng");
      await dispatchTrustedClick(client, scanPreparation.scanPoint);
      await new Promise((resolve) => setTimeout(resolve, 2200));
    }

    const prepared = await evaluate(client, `(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const launcher = root.querySelector('.fp-launcher');
      const panel = root.querySelector('.fp-chat-panel');
      const count = launcher.querySelector('.fp-launcher-alert-count');
      const launcherRect = launcher.getBoundingClientRect();
      const launcherStyle = getComputedStyle(launcher);
      const panelRect = panel.getBoundingClientRect();
      const scanRow = root.querySelector('.fp-scan-row');
      const scanList = root.querySelector('.fp-scan-list');
      const curatedRows = root.querySelectorAll('.fp-scan-row').length;
      const scanExpand = root.querySelector('.fp-scan-expand');
      const scanTotalMatch = scanExpand?.textContent?.match(/([0-9]+)/);
      const scanTotal = scanTotalMatch ? Number(scanTotalMatch[1]) : 0;
      scanExpand?.click();
      await sleep(80);
      const expandedRows = root.querySelectorAll('.fp-scan-row').length;
      root.querySelector('.fp-scan-expand')?.click();
      await sleep(80);
      const scanChecks = {
        scanRows: curatedRows,
        expandedScanRows: expandedRows,
        scanTotal,
        scanAllRowsRendered: scanTotal > 0 && expandedRows === scanTotal,
        scanExpandedNotSmaller: expandedRows >= curatedRows,
        scanGrid: scanRow ? getComputedStyle(scanRow).gridTemplateColumns : '',
        scanOverflow: scanList ? scanList.scrollWidth > scanList.clientWidth + 1 : false,
        hasScanExpand: Boolean(root.querySelector('.fp-scan-expand')),
        scanIsCurated: root.querySelectorAll('.fp-scan-row').length <= 8
      };
      root.querySelector('.fp-chat-back')?.click();
      await sleep(100);
      const hasCleanEmptyState = Boolean(root.querySelector('.fp-chat-empty-title')) && !root.querySelector('.fp-chat-example');
      const hasRestoredChatWelcome = root.querySelector('.fp-chat-empty-title')?.textContent?.includes('Trợ lý F0')
        && (root.querySelector('.fp-chat-empty p')?.textContent || '').includes('Hỏi thuật ngữ');
      const input = root.querySelector('.fp-chat-input');
      const sendButton = root.querySelector('.fp-chat-send');
      if (!input || !sendButton) return { ready: false, reason: 'Không tìm thấy ô chat' };
      input.value = 'ê';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const sendRect = sendButton.getBoundingClientRect();
      return {
        ready: true,
        sendPoint: { x: sendRect.left + sendRect.width / 2, y: sendRect.top + sendRect.height / 2 },
        launcherText: launcher.textContent.replace(/\\s+/g, ' ').trim(),
        launcherWidth: Math.round(launcherRect.width),
        launcherHeight: Math.round(launcherRect.height),
        launcherRadius: launcherStyle.borderRadius,
        countClass: count?.className || '',
        countDisplay: count ? getComputedStyle(count).display : null,
        panelWidth: Math.round(panelRect.width),
        panelHeight: Math.round(panelRect.height),
        horizontalOverflow: panel.scrollWidth > panel.clientWidth + 1,
        hasCleanEmptyState,
        hasRestoredChatWelcome,
        hasReadyTip: Boolean(root.querySelector('.fp-launcher-ready-tip')),
        hasCompactSubtitle: (root.querySelector('.fp-chat-subtitle')?.textContent || '').includes('Hỏi nhanh, giải thích gọn'),
        hasLauncherStatusDot: Boolean(root.querySelector('.fp-launcher-status')),
        ...${JSON.stringify(scanPreparation.alertChecks)},
        ...scanChecks
      };
    })()`);
    if (!prepared?.ready) throw new Error(prepared?.reason || "UI smoke preparation failed");

    await dispatchTrustedClick(client, prepared.sendPoint);
    await new Promise((resolve) => setTimeout(resolve, 350));
    const greetingAnswer = await evaluate(client, `(() => {
      const root = document.querySelector(${JSON.stringify(ROOT_SELECTOR)});
      const messages = Array.from(root.querySelectorAll('.fp-chat-message.fp-chat-assistant'));
      return messages.at(-1)?.textContent?.replace(/\\s+/g, ' ').trim() || '';
    })()`);
    const result = { ...prepared, greetingAnswer };

    const screenshot = await client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(SCREENSHOT_PATH, Buffer.from(screenshot.result.data, "base64"));
    const closeState = await evaluate(client, `(() => {
      const root = document.querySelector('#finpilot-extension-root');
      root?.querySelector('.fp-chat-close')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      const panel = root?.querySelector('.fp-chat-panel');
      return {
        hidden: Boolean(panel?.classList.contains('fp-hidden')),
        display: panel ? getComputedStyle(panel).display : null,
        ariaHidden: panel?.getAttribute('aria-hidden'),
        expanded: root?.querySelector('.fp-launcher')?.getAttribute('aria-expanded')
      };
    })()`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const closedScreenshot = await client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    const launcherScreenshotPath = SCREENSHOT_PATH.replace(/\.png$/i, "-launcher.png");
    fs.writeFileSync(launcherScreenshotPath, Buffer.from(closedScreenshot.result.data, "base64"));

    if (result.launcherWidth !== 52 || result.launcherHeight !== 52 || result.launcherRadius !== "50%"
      || result.panelWidth > 360 || result.horizontalOverflow || !result.hasCleanEmptyState || !result.hasRestoredChatWelcome || !result.hasReadyTip || !result.hasCompactSubtitle || !result.greetingAnswer.includes('Mình đây') || result.hasLauncherStatusDot
      || !result.hasVolumePrimary || !result.hasSmartPolicy || !result.hasSecureOptionsAction || result.hasSecretInput
      || result.scanRows < 1 || !result.scanAllRowsRendered || !result.scanExpandedNotSmaller || result.scanOverflow || !result.hasScanExpand || !result.scanIsCurated
      || !closeState?.hidden || closeState.display !== "none" || closeState.ariaHidden !== "true" || closeState.expanded !== "false") {
      throw new Error(JSON.stringify({ result, closeState }));
    }
    console.log(JSON.stringify({ ...result, closeState, screenshot: SCREENSHOT_PATH, launcherScreenshot: launcherScreenshotPath }, null, 2));
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
