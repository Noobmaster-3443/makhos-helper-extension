// จัดการ Side Panel, จับภาพหน้าจอ และส่ง Trusted Mouse Events ผ่าน chrome.debugger
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

const attachedTabs = new Set();

chrome.debugger.onDetach.addListener((source) => {
  if (source && source.tabId) attachedTabs.delete(source.tabId);
});

async function ensureDebugger(tabId) {
  if (attachedTabs.has(tabId)) return;
  await new Promise((resolve, reject) => {
    chrome.debugger.attach({ tabId }, "1.3", () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        attachedTabs.add(tabId);
        resolve();
      }
    });
  });
}

function sendDebuggerCmd(tabId, method, params) {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand({ tabId }, method, params, (res) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(res);
      }
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function performTrustedClick(tabId, x, y) {
  await ensureDebugger(tabId);
  const rx = Math.round(x);
  const ry = Math.round(y);

  await sendDebuggerCmd(tabId, "Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: rx,
    y: ry,
    button: "none",
    buttons: 0
  });
  await sleep(40 + Math.random() * 30);

  await sendDebuggerCmd(tabId, "Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: rx,
    y: ry,
    button: "left",
    buttons: 1,
    clickCount: 1
  });
  await sleep(80 + Math.random() * 40);

  await sendDebuggerCmd(tabId, "Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: rx,
    y: ry,
    button: "left",
    buttons: 0,
    clickCount: 1
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;

  if (msg.type === "CAPTURE_TAB") {
    chrome.tabs.captureVisibleTab(null, { format: "png" }, (dataUrl) => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ ok: true, dataUrl });
      }
    });
    return true;
  }

  if (msg.type === "TRUSTED_CLICK_SEQUENCE") {
    (async () => {
      try {
        const tabId = msg.tabId || (sender.tab && sender.tab.id);
        if (!tabId) throw new Error("ไม่พบ Tab ID");
        const points = msg.points || [];
        for (let i = 0; i < points.length; i++) {
          if (i === 0) {
            await sleep(320 + Math.random() * 260);
          } else {
            await sleep(280 + Math.random() * 160);
          }
          await performTrustedClick(tabId, points[i].x, points[i].y);
        }
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true;
  }
});
