import { parseTwimgMp4Url } from '../shared/url.js';

export const MSG_OPEN_CONVERTER = 'XGS_OPEN_CONVERTER';

/**
 * Build the extension converter page URL for an already validated MP4 URL.
 * @param {string} runtimeBaseUrl e.g. chrome.runtime.getURL('') -> "chrome-extension://<id>/"
 * @param {string} mp4Url normalized video.twimg.com MP4 URL
 */
export function buildConverterPageUrl(runtimeBaseUrl, mp4Url) {
  const base = String(runtimeBaseUrl || '').replace(/\/?$/, '/');
  return `${base}converter.html?url=${encodeURIComponent(mp4Url)}`;
}

/**
 * True when a converter page document URL targets the same normalized MP4 URL.
 * Handles different percent-encoding variants by comparing normalized values.
 * @param {unknown} documentUrl
 * @param {string} mp4Url
 */
export function sameConverterTarget(documentUrl, mp4Url) {
  if (typeof documentUrl !== 'string') return false;
  try {
    const url = new URL(documentUrl);
    if (url.protocol !== 'chrome-extension:' && url.protocol !== 'edge-extension:') return false;
    if (url.pathname !== '/converter.html') return false;
    const target = parseTwimgMp4Url(url.searchParams.get('url'));
    return target !== null && target === mp4Url;
  } catch {
    return false;
  }
}

/**
 * Pick an existing extension context (popup window tab) already showing converter.html
 * for the same MP4 URL.
 * @param {Array<any>} contexts result of chrome.runtime.getContexts({ contextTypes: ['TAB'] })
 * @param {string} mp4Url
 * @returns {any | null}
 */
export function pickExistingContext(contexts, mp4Url) {
  if (!Array.isArray(contexts)) return null;
  for (const context of contexts) {
    if (
      context &&
      typeof context.windowId === 'number' &&
      context.windowId >= 0 &&
      sameConverterTarget(context.documentUrl, mp4Url)
    ) {
      return context;
    }
  }
  return null;
}
