/**
 * URL validation shared by the content script, the service worker and the converter page.
 * Keeping one strict parser prevents any of the three entry points from fetching
 * arbitrary origins or non-MP4 resources.
 */

export const TWIMG_HOST = 'video.twimg.com';

/**
 * Accept only https://video.twimg.com/<...>.mp4 (query allowed, fragment stripped).
 * Returns the normalized URL string or null.
 *
 * @param {unknown} raw
 * @returns {string | null}
 */
export function parseTwimgMp4Url(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text || text.length > 4096) return null;

  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:') return null;
  // URL#hostname is already lower-cased; reject lookalike suffixes and trailing dots.
  if (url.hostname !== TWIMG_HOST) return null;
  // Default https port is normalized to ''; any explicit non-default port stays here.
  if (url.port !== '') return null;
  if (url.username !== '' || url.password !== '') return null;
  if (!/\.mp4$/i.test(url.pathname)) return null;

  url.hash = '';
  return url.href;
}

/**
 * True when raw is already a normalized URL accepted by parseTwimgMp4Url.
 * @param {unknown} raw
 */
export function isTwimgMp4Url(raw) {
  return typeof raw === 'string' && parseTwimgMp4Url(raw) === raw;
}
