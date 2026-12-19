(() => {
  // src/shared/url.js
  var TWIMG_HOST = "video.twimg.com";
  function parseTwimgMp4Url(raw) {
    if (typeof raw !== "string") return null;
    const text = raw.trim();
    if (!text || text.length > 4096) return null;
    let url;
    try {
      url = new URL(text);
    } catch {
      return null;
    }
    if (url.protocol !== "https:") return null;
    if (url.hostname !== TWIMG_HOST) return null;
    if (url.port !== "") return null;
    if (url.username !== "" || url.password !== "") return null;
    if (!/\.mp4$/i.test(url.pathname)) return null;
    url.hash = "";
    return url.href;
  }

  // src/background/helpers.js
  var MSG_OPEN_CONVERTER = "XGS_OPEN_CONVERTER";
  function buildConverterPageUrl(runtimeBaseUrl, mp4Url) {
    const base = String(runtimeBaseUrl || "").replace(/\/?$/, "/");
    return `${base}converter.html?url=${encodeURIComponent(mp4Url)}`;
  }
  function sameConverterTarget(documentUrl, mp4Url) {
    if (typeof documentUrl !== "string") return false;
    try {
      const url = new URL(documentUrl);
      if (url.protocol !== "chrome-extension:" && url.protocol !== "edge-extension:") return false;
      if (url.pathname !== "/converter.html") return false;
      const target = parseTwimgMp4Url(url.searchParams.get("url"));
      return target !== null && target === mp4Url;
    } catch {
      return false;
    }
  }
  function pickExistingContext(contexts, mp4Url) {
    if (!Array.isArray(contexts)) return null;
    for (const context of contexts) {
      if (context && typeof context.windowId === "number" && context.windowId >= 0 && sameConverterTarget(context.documentUrl, mp4Url)) {
        return context;
      }
    }
    return null;
  }

  // src/background/index.js
  var WINDOW_SIZE = Object.freeze({ width: 620, height: 900 });
  var knownWindows = /* @__PURE__ */ new Map();
  var inFlight = /* @__PURE__ */ new Map();
  if (chrome.windows && chrome.windows.onRemoved) {
    chrome.windows.onRemoved.addListener((windowId) => {
      knownWindows.delete(windowId);
    });
  }
  async function focusExisting(windowId, tabId) {
    try {
      if (typeof tabId === "number") {
        try {
          await chrome.tabs.update(tabId, { active: true });
        } catch {
        }
      }
      await chrome.windows.update(windowId, { focused: true });
      return true;
    } catch {
      return false;
    }
  }
  async function findExistingConverter(mp4Url) {
    if (typeof chrome.runtime.getContexts === "function") {
      try {
        const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"] });
        const hit = pickExistingContext(contexts, mp4Url);
        if (hit) return { windowId: hit.windowId, tabId: hit.tabId };
      } catch {
      }
    }
    for (const [windowId, url] of knownWindows) {
      if (url !== mp4Url) continue;
      try {
        await chrome.windows.get(windowId);
        return { windowId, tabId: null };
      } catch {
        knownWindows.delete(windowId);
      }
    }
    return null;
  }
  async function createConverterWindow(pageUrl) {
    try {
      return await chrome.windows.create({
        url: pageUrl,
        type: "popup",
        width: WINDOW_SIZE.width,
        height: WINDOW_SIZE.height,
        focused: true
      });
    } catch {
      return chrome.windows.create({ url: pageUrl, focused: true });
    }
  }
  async function openConverter(rawUrl) {
    const mp4Url = parseTwimgMp4Url(rawUrl);
    if (!mp4Url) {
      return { ok: false, error: "\u4EC5\u652F\u6301 https://video.twimg.com/ \u7684 MP4 \u89C6\u9891\u5730\u5740\u3002" };
    }
    const existing = await findExistingConverter(mp4Url);
    if (existing) {
      const focused = await focusExisting(existing.windowId, existing.tabId);
      if (focused) return { ok: true, focused: true, windowId: existing.windowId };
      knownWindows.delete(existing.windowId);
    }
    const pageUrl = buildConverterPageUrl(chrome.runtime.getURL(""), mp4Url);
    const created = await createConverterWindow(pageUrl);
    const windowId = created && typeof created.id === "number" ? created.id : -1;
    if (windowId >= 0) knownWindows.set(windowId, mp4Url);
    return { ok: true, focused: false, windowId };
  }
  function handleOpenRequest(rawUrl) {
    const mp4Url = parseTwimgMp4Url(rawUrl);
    if (!mp4Url) return openConverter(rawUrl);
    const pending = inFlight.get(mp4Url);
    if (pending) return pending;
    const task = openConverter(mp4Url).catch((error) => {
      console.error("[X \u52A8\u56FE\u4FDD\u5B58\u5668] \u6253\u5F00\u8F6C\u6362\u7A97\u53E3\u5931\u8D25\uFF1A", error && error.message ? error.message : error);
      return { ok: false, error: "\u6253\u5F00\u8F6C\u6362\u7A97\u53E3\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0 X \u9875\u9762\u540E\u91CD\u8BD5\u3002" };
    }).finally(() => {
      inFlight.delete(mp4Url);
    });
    inFlight.set(mp4Url, task);
    return task;
  }
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== MSG_OPEN_CONVERTER) return false;
    if (!sender || sender.id !== chrome.runtime.id) return false;
    handleOpenRequest(message.url).then(sendResponse);
    return true;
  });
})();
