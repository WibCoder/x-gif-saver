import { MSG_OPEN_CONVERTER } from '../background/helpers.js';
import { formatBytes, gifFilename } from '../converter/core/format.js';
import { captureVideoToGif } from './capture-gif.js';
import { chooseSaveRoute } from './source-resolver.js';

/**
 * Content script for x.com / twitter.com.
 * Injects a small "存 GIF" button into the corner of every tweet video container.
 * Direct video.twimg.com MP4 sources open the converter window; blob:/MSE or HLS
 * streams are captured in-page from the rendered <video> and downloaded as GIF.
 */

const OVERLAY_ATTR = 'data-xgs-gif-host';
const TOAST_ATTR = 'data-xgs-gif-toast';
const IDLE_LABEL = '存 GIF';
const IDLE_ARIA = '保存这条推文里的动图为 GIF';

const BUTTON_CSS = `
  .xgs-save {
    all: unset;
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 10px 0 8px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.34);
    background: rgba(15, 20, 25, 0.92);
    color: #ffffff;
    font: 700 12px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif;
    letter-spacing: 0.01em;
    white-space: nowrap;
    cursor: pointer;
    pointer-events: auto;
    user-select: none;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.38);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
    transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
  }
  .xgs-save:hover { background: #e11d48; border-color: #e11d48; }
  .xgs-save:active { transform: scale(0.96); }
  .xgs-save:focus-visible { outline: 2px solid #ffffff; outline-offset: 2px; }
  .xgs-save[data-state="busy"] { background: #1f2937; cursor: progress; }
  .xgs-save[data-state="capturing"] { background: #7c2d12; border-color: #fb923c; cursor: progress; }
  .xgs-save[data-state="opened"] { background: #047857; border-color: #10b981; cursor: default; }
  .xgs-save:disabled { opacity: 0.96; }
  .xgs-arrow {
    display: inline-block;
    font-size: 13px;
    line-height: 1;
    font-weight: 800;
    transform: translateY(-0.5px);
  }
  .xgs-save[data-state="busy"] .xgs-arrow,
  .xgs-save[data-state="capturing"] .xgs-arrow { animation: xgs-pulse 0.9s ease-in-out infinite; }
  @keyframes xgs-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
`;

const TOAST_CSS = `
  .xgs-toast {
    box-sizing: border-box;
    max-width: min(440px, calc(100vw - 32px));
    padding: 10px 16px;
    border-radius: 12px;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-left: 4px solid #34d399;
    background: #0f1419;
    color: #ffffff;
    font: 600 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.42);
    text-align: left;
    opacity: 0;
    transform: translateY(10px);
    transition: opacity 0.18s ease, transform 0.18s ease;
  }
  .xgs-toast[data-show="true"] { opacity: 1; transform: translateY(0); }
  .xgs-toast[data-kind="error"] { border-left-color: #ff5a4f; }
`;

function createShadow(host, cssText) {
  const shadow = host.attachShadow({ mode: 'open' });
  // Constructable stylesheets are not subject to the page's style-src CSP.
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cssText);
    shadow.adoptedStyleSheets = [sheet];
    return shadow;
  } catch {
    const style = document.createElement('style');
    style.textContent = cssText;
    shadow.appendChild(style);
    return shadow;
  }
}

/* ----------------------------------------------------------------------- */
/* Toast                                                                   */
/* ----------------------------------------------------------------------- */

/** @type {HTMLElement | null} */
let toastHost = null;
/** @type {HTMLElement | null} */
let toastEl = null;
let toastTimer = 0;

function ensureToast() {
  if (toastHost && toastHost.isConnected) return;
  toastHost = document.createElement('div');
  toastHost.setAttribute(TOAST_ATTR, '');
  toastHost.style.cssText =
    'position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483647;' +
    'pointer-events:none;display:flex;justify-content:center;max-width:calc(100vw - 32px);';
  const shadow = createShadow(toastHost, TOAST_CSS);
  toastEl = document.createElement('div');
  toastEl.className = 'xgs-toast';
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');
  toastEl.dataset.show = 'false';
  toastEl.dataset.kind = 'info';
  shadow.appendChild(toastEl);
  (document.body || document.documentElement).appendChild(toastHost);
}

/**
 * @param {string} text
 * @param {'info' | 'error'} [kind]
 * @param {number} [durationMs]
 */
function showToast(text, kind = 'info', durationMs = 3800) {
  ensureToast();
  if (!toastEl) return;
  toastEl.textContent = text;
  toastEl.dataset.kind = kind;
  toastEl.dataset.show = 'true';
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    if (toastEl) toastEl.dataset.show = 'false';
  }, durationMs);
}

/* ----------------------------------------------------------------------- */
/* Overlay buttons                                                         */
/* ----------------------------------------------------------------------- */

/**
 * @typedef {{
 *   video: HTMLVideoElement,
 *   seenAt: number,
 *   host: HTMLElement | null,
 *   overlay: HTMLElement | null,
 *   button: HTMLButtonElement | null,
 *   label: HTMLElement | null,
 *   busy: boolean,
 *   cooldownTimer: number,
 * }} VideoRecord
 */

/** @type {Map<HTMLVideoElement, VideoRecord>} */
const records = new Map();

function isBoundary(el) {
  if (!(el instanceof Element)) return true;
  return el.matches(
    'article, [role="article"], [data-testid="cellInnerDiv"], [data-testid="tweet"], main, body, html'
  );
}

function containsOnlyVideo(el, video) {
  const videos = el.querySelectorAll('video');
  return videos.length === 1 && videos[0] === video;
}

/**
 * Find the per-video wrapper that should host the overlay button.
 * Prefer X's own video wrappers so quotes and multi-video tweets each get their own host.
 * @param {HTMLVideoElement} video
 * @returns {HTMLElement | null}
 */
function findMediaHost(video) {
  const preferred = ['[data-testid="videoPlayer"]', '[data-testid="videoComponent"]', '[data-testid="tweetPhoto"]'];
  for (const selector of preferred) {
    const el = video.closest(selector);
    if (el instanceof HTMLElement && !isBoundary(el) && containsOnlyVideo(el, video)) return el;
  }

  let node = video.parentElement;
  if (!node) return null;
  let best = null;
  for (let depth = 0; node && depth < 6; depth += 1, node = node.parentElement) {
    if (isBoundary(node) || !containsOnlyVideo(node, video)) break;
    best = node;
  }
  return best || video.parentElement;
}

function ensurePositioned(host) {
  try {
    if (window.getComputedStyle(host).position === 'static') host.style.position = 'relative';
  } catch {
    // Ignore detached nodes; the next scan will clean them up.
  }
}

/**
 * @param {VideoRecord} record
 * @param {HTMLElement} host
 */
function createOverlay(record, host) {
  const overlay = document.createElement('div');
  overlay.setAttribute(OVERLAY_ATTR, '');
  overlay.style.cssText =
    'position:absolute;top:8px;right:8px;z-index:30;display:block;margin:0;padding:0;' +
    'line-height:0;pointer-events:none;width:auto;height:auto;';

  const shadow = createShadow(overlay, BUTTON_CSS);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'xgs-save';
  button.dataset.state = 'idle';
  button.setAttribute('aria-label', IDLE_ARIA);
  button.title = '在本地转成 GIF 并自动下载（也可下载原 MP4）';

  const arrow = document.createElement('span');
  arrow.className = 'xgs-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '↓';
  const label = document.createElement('span');
  label.className = 'xgs-label';
  label.textContent = IDLE_LABEL;
  button.append(arrow, label);
  shadow.appendChild(button);

  for (const type of ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'dblclick']) {
    button.addEventListener(type, (event) => event.stopPropagation(), { passive: true });
  }
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    void handleSaveClick(record);
  });

  record.host = host;
  record.overlay = overlay;
  record.button = button;
  record.label = label;
  return overlay;
}

/**
 * @param {VideoRecord} record
 * @param {'idle' | 'busy' | 'opened'} state
 */
function setButtonState(record, state) {
  const { button, label } = record;
  if (!button || !label) return;
  button.dataset.state = state;
  if (state === 'busy') {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.setAttribute('aria-label', '正在打开转换窗口');
    label.textContent = '正在打开…';
  } else if (state === 'opened') {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.setAttribute('aria-label', '已打开转换窗口');
    label.textContent = '已打开';
  } else {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.setAttribute('aria-label', IDLE_ARIA);
    label.textContent = IDLE_LABEL;
  }
}

function openFailedToast(responseError) {
  if (typeof responseError === 'string' && responseError.trim()) return responseError.trim();
  return '打开转换窗口失败，请刷新 X 页面后重试。';
}

/**
 * Show live capture progress on the clicked video's own button.
 * @param {VideoRecord} record
 * @param {string} text
 */
function setCaptureState(record, text) {
  const { button, label } = record;
  if (!button || !label) return;
  button.dataset.state = 'capturing';
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.setAttribute('aria-label', '正在录制视频画面并转为 GIF');
  label.textContent = text;
}

/**
 * Download generated GIF bytes from the content script via a Blob URL + <a download>.
 * Keeps the manifest free of the `downloads` permission.
 * @param {Blob} blob
 * @param {string} filename
 */
function triggerBlobDownload(blob, filename) {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  (document.body || document.documentElement).appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // Ignore revoke errors after navigation.
    }
  }, 60000);
}

/** @param {VideoRecord} record */
async function openConverterFlow(record, mp4Url) {
  record.busy = true;
  if (record.cooldownTimer) {
    clearTimeout(record.cooldownTimer);
    record.cooldownTimer = 0;
  }
  setButtonState(record, 'busy');

  /** @type {any} */
  let response;
  try {
    response = await chrome.runtime.sendMessage({ type: MSG_OPEN_CONVERTER, url: mp4Url });
  } catch (error) {
    const raw = String(error && error.message ? error.message : '');
    const detail = /Extension context invalidated/i.test(raw)
      ? '扩展刚刚更新或重新加载，请刷新 X 页面后再试。'
      : openFailedToast('');
    showToast(detail, 'error');
    record.busy = false;
    setButtonState(record, 'idle');
    return;
  }

  if (!response || !response.ok) {
    showToast(openFailedToast(response && response.error), 'error');
    record.busy = false;
    setButtonState(record, 'idle');
    return;
  }

  setButtonState(record, 'opened');
  showToast(
    response.focused
      ? '转换窗口已打开，已切换到之前的窗口。'
      : '已打开转换窗口，完成后会自动下载 GIF。',
    'info'
  );
  record.cooldownTimer = window.setTimeout(() => {
    record.cooldownTimer = 0;
    record.busy = false;
    setButtonState(record, 'idle');
  }, 1500);
}

/** @param {VideoRecord} record */
async function runCaptureFlow(record) {
  const video = record.video;
  record.busy = true;
  if (record.cooldownTimer) {
    clearTimeout(record.cooldownTimer);
    record.cooldownTimer = 0;
  }
  setCaptureState(record, '准备录制…');

  try {
    const result = await captureVideoToGif(video, {
      onProgress(progress) {
        if (!progress) return;
        if (progress.phase === 'prepare') {
          setCaptureState(record, '准备录制…');
          const seconds = Math.max(1, Math.ceil(progress.durationSec));
          showToast(
            `正在录制视频画面转 GIF，请保持 X 标签页在前台（约 ${seconds} 秒）…`,
            'info',
            5000
          );
        } else if (progress.phase === 'recording') {
          setCaptureState(record, `录制中 ${Math.round((progress.ratio || 0) * 100)}%`);
        } else if (progress.phase === 'encoding') {
          setCaptureState(record, '转 GIF…');
        }
      },
    });

    const blob = new Blob([result.bytes], { type: 'image/gif' });
    const filename = gifFilename(new Date());
    triggerBlobDownload(blob, filename);

    const truncatedNote = result.truncated
      ? `；源视频超过 ${result.maxDurationSec} 秒，已截取前 ${result.maxDurationSec} 秒`
      : '';
    showToast(
      `已保存 GIF：${result.width}×${result.height}，${result.frameCount} 帧，` +
        `${formatBytes(result.bytes.byteLength)}，${result.durationSec.toFixed(2)} 秒${truncatedNote}。` +
        `已自动下载 ${filename}（流媒体/blob 视频没有原 MP4 可下载）。`,
      'info',
      8000
    );
  } catch (error) {
    const message =
      error && typeof error.message === 'string' && error.message.trim()
        ? error.message.trim()
        : '截帧转 GIF 失败，请刷新 X 页面后重试。';
    console.warn('[X 动图保存器] 截帧转 GIF 失败：', error);
    showToast(message, 'error', 6000);
  } finally {
    record.busy = false;
    setButtonState(record, 'idle');
  }
}

/** @param {VideoRecord} record */
async function handleSaveClick(record) {
  if (record.busy) return;
  const video = record.video;
  if (!video || !video.isConnected) return;

  let resources = [];
  try {
    resources = performance.getEntriesByType('resource');
  } catch {
    resources = [];
  }
  const route = chooseSaveRoute(video, { resources, seenAt: record.seenAt });
  if (route.mode === 'converter') {
    await openConverterFlow(record, route.url);
    return;
  }
  await runCaptureFlow(record);
}

/* ----------------------------------------------------------------------- */
/* Scanning                                                                */
/* ----------------------------------------------------------------------- */

function scan() {
  if (!document.documentElement) return;
  const videos = Array.from(document.querySelectorAll('video')).filter(
    (v) => v instanceof HTMLVideoElement
  );
  const live = new Set(videos);

  // Clean up overlays for videos removed by X's virtualized timeline / SPA navigation.
  for (const [video, record] of records) {
    if (!live.has(video) || !video.isConnected) {
      if (record.cooldownTimer) clearTimeout(record.cooldownTimer);
      if (record.overlay) record.overlay.remove();
      records.delete(video);
    }
  }

  // Remove orphaned overlays (for example from a previous content-script instance).
  const trackedOverlays = new Set();
  for (const record of records.values()) {
    if (record.overlay) trackedOverlays.add(record.overlay);
  }
  for (const el of document.querySelectorAll(`[${OVERLAY_ATTR}]`)) {
    if (!trackedOverlays.has(el)) el.remove();
  }

  for (const video of videos) {
    let record = records.get(video);
    if (!record) {
      record = {
        video,
        seenAt: performance.now(),
        host: null,
        overlay: null,
        button: null,
        label: null,
        busy: false,
        cooldownTimer: 0,
      };
      records.set(video, record);
    }

    const host = findMediaHost(video);
    if (!host) {
      if (record.overlay) record.overlay.remove();
      record.overlay = null;
      record.host = null;
      continue;
    }

    ensurePositioned(host);

    if (record.overlay && record.overlay.isConnected && record.host === host) {
      continue;
    }

    if (record.overlay) record.overlay.remove();
    // Guard against duplicates from a previous script instance or a DOM move.
    for (const child of Array.from(host.children)) {
      if (child.hasAttribute(OVERLAY_ATTR)) child.remove();
    }
    host.appendChild(createOverlay(record, host));
  }
}

/* ----------------------------------------------------------------------- */
/* Bootstrap                                                               */
/* ----------------------------------------------------------------------- */

let debounceTimer = 0;

function scheduleScan(delay = 120) {
  if (debounceTimer) return;
  debounceTimer = window.setTimeout(() => {
    debounceTimer = 0;
    scan();
  }, delay);
}

function start() {
  scan();

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'childList' && (mutation.addedNodes.length > 0 || mutation.removedNodes.length > 0)) {
        scheduleScan();
        return;
      }
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  // X's virtualized feed can recycle nodes on scroll without childList changes we notice first.
  window.addEventListener('scroll', () => scheduleScan(150), { passive: true, capture: true });
  window.addEventListener('popstate', () => scheduleScan(60));
  window.addEventListener('hashchange', () => scheduleScan(60));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) scheduleScan(60);
  });

  // Lightweight safety net for SPA route changes and node recycling.
  window.setInterval(() => {
    if (!document.hidden) scan();
  }, 2000);
}

if (document.documentElement) {
  start();
} else {
  window.addEventListener('DOMContentLoaded', start, { once: true });
}
