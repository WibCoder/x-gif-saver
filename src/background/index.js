import { parseTwimgMp4Url } from '../shared/url.js';
import {
  MSG_OPEN_CONVERTER,
  buildConverterPageUrl,
  pickExistingContext,
} from './helpers.js';

/**
 * Service worker: message routing + opening/focusing the converter window only.
 * It never fetches media, never reads page contents and never uploads anything.
 */

const WINDOW_SIZE = Object.freeze({ width: 620, height: 900 });

/** Fallback for browsers without chrome.runtime.getContexts (or a cold service worker). */
/** @type {Map<number, string>} windowId -> normalized mp4 URL */
const knownWindows = new Map();
/** @type {Map<string, Promise<any>>} mp4 URL -> in-flight open request */
const inFlight = new Map();

if (chrome.windows && chrome.windows.onRemoved) {
  chrome.windows.onRemoved.addListener((windowId) => {
    knownWindows.delete(windowId);
  });
}

async function focusExisting(windowId, tabId) {
  try {
    if (typeof tabId === 'number') {
      try {
        await chrome.tabs.update(tabId, { active: true });
      } catch {
        // The tab might be gone; focusing the window is still worth trying.
      }
    }
    await chrome.windows.update(windowId, { focused: true });
    return true;
  } catch {
    return false;
  }
}

async function findExistingConverter(mp4Url) {
  if (typeof chrome.runtime.getContexts === 'function') {
    try {
      const contexts = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
      const hit = pickExistingContext(contexts, mp4Url);
      if (hit) return { windowId: hit.windowId, tabId: hit.tabId };
    } catch {
      // Fall through to the in-memory window map.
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
      type: 'popup',
      width: WINDOW_SIZE.width,
      height: WINDOW_SIZE.height,
      focused: true,
    });
  } catch {
    // Some managed environments disallow popup windows; a normal window is equivalent.
    return chrome.windows.create({ url: pageUrl, focused: true });
  }
}

async function openConverter(rawUrl) {
  const mp4Url = parseTwimgMp4Url(rawUrl);
  if (!mp4Url) {
    return { ok: false, error: '仅支持 https://video.twimg.com/ 的 MP4 视频地址。' };
  }

  const existing = await findExistingConverter(mp4Url);
  if (existing) {
    const focused = await focusExisting(existing.windowId, existing.tabId);
    if (focused) return { ok: true, focused: true, windowId: existing.windowId };
    knownWindows.delete(existing.windowId);
  }

  const pageUrl = buildConverterPageUrl(chrome.runtime.getURL(''), mp4Url);
  const created = await createConverterWindow(pageUrl);
  const windowId = created && typeof created.id === 'number' ? created.id : -1;
  if (windowId >= 0) knownWindows.set(windowId, mp4Url);
  return { ok: true, focused: false, windowId };
}

function handleOpenRequest(rawUrl) {
  // Validate before using the URL as an in-flight key.
  const mp4Url = parseTwimgMp4Url(rawUrl);
  if (!mp4Url) return openConverter(rawUrl);

  const pending = inFlight.get(mp4Url);
  if (pending) return pending;

  const task = openConverter(mp4Url)
    .catch((error) => {
      console.error('[X 动图保存器] 打开转换窗口失败：', error && error.message ? error.message : error);
      return { ok: false, error: '打开转换窗口失败，请刷新 X 页面后重试。' };
    })
    .finally(() => {
      inFlight.delete(mp4Url);
    });
  inFlight.set(mp4Url, task);
  return task;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== MSG_OPEN_CONVERTER) return false;
  // Accept only messages from this extension's own content scripts.
  if (!sender || sender.id !== chrome.runtime.id) return false;

  handleOpenRequest(message.url).then(sendResponse);
  // Keep the message channel open for the async response.
  return true;
});
