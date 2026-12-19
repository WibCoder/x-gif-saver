import { parseTwimgMp4Url } from '../shared/url.js';

/** Chinese user-facing messages for every resolver failure code. */
export const SOURCE_ERROR_MESSAGES = Object.freeze({
  'blob-no-source':
    '没有读到这条视频的 MP4 地址：请先点一下视频播放，等画面出现后再点「存 GIF」。',
  hls: '这个视频使用 m3u8 流媒体，暂时无法转成 GIF。请换用 MP4 的 X 动图/视频。',
  'unsupported-source': '只支持 video.twimg.com 的 MP4 视频，这条推文的视频源不受支持。',
  'no-source': '还没找到这条推文的视频源，请先点一下视频播放后再试。',
});

/**
 * Collect direct https://video.twimg.com/...mp4 URLs from currentSrc, src and <source>.
 * @param {any} video
 * @returns {string | null}
 */
export function extractDirectMp4Url(video) {
  if (!video) return null;
  const raw = [];
  if (typeof video.currentSrc === 'string' && video.currentSrc) raw.push(video.currentSrc);
  if (typeof video.src === 'string' && video.src) raw.push(video.src);

  let sources = [];
  if (typeof video.querySelectorAll === 'function') {
    sources = Array.from(video.querySelectorAll('source'));
  } else if (Array.isArray(video.sources)) {
    sources = video.sources;
  }
  for (const source of sources) {
    if (typeof source === 'string') {
      raw.push(source);
      continue;
    }
    if (!source) continue;
    if (typeof source.src === 'string' && source.src) raw.push(source.src);
    else if (typeof source.getAttribute === 'function') {
      const attr = source.getAttribute('src');
      if (attr) raw.push(attr);
    }
  }

  for (const candidate of raw) {
    const ok = parseTwimgMp4Url(candidate);
    if (ok) return ok;
  }
  return null;
}

/** @param {any} video */
export function rawPrimarySrc(video) {
  if (!video) return '';
  if (typeof video.currentSrc === 'string' && video.currentSrc) return video.currentSrc;
  if (typeof video.src === 'string' && video.src) return video.src;
  if (typeof video.querySelector === 'function') {
    const source = video.querySelector('source[src]');
    if (source) {
      const value = source.getAttribute('src') || source.src || '';
      if (value) return value;
    }
  }
  if (Array.isArray(video.sources) && video.sources.length) {
    const first = video.sources[0];
    if (typeof first === 'string') return first;
    if (first && typeof first.src === 'string') return first.src;
  }
  return '';
}

/**
 * Build deduplicated MP4 candidates from PerformanceResourceTiming-like entries.
 * Keeps the latest startTime per URL so timing comparison uses the most recent fetch.
 * @param {Array<{name?: string, startTime?: number}>} entries
 * @returns {Array<{url: string, startTime: number}>}
 */
export function resourceMp4Candidates(entries) {
  /** @type {Map<string, number>} */
  const byUrl = new Map();
  for (const entry of entries || []) {
    if (!entry) continue;
    const ok = parseTwimgMp4Url(entry.name);
    if (!ok) continue;
    const start = Number.isFinite(entry.startTime) ? entry.startTime : 0;
    const prev = byUrl.get(ok);
    if (prev === undefined || start > prev) byUrl.set(ok, start);
  }
  return Array.from(byUrl, ([url, startTime]) => ({ url, startTime }));
}

/**
 * Best-effort blob:/MSE fallback. PerformanceResourceTiming is not linked to a specific
 * <video>, so when several MP4 candidates exist we pick the most recent one that had
 * already started when this video first appeared in the DOM (else the most recent one).
 *
 * @param {Array<{name?: string, startTime?: number}>} entries
 * @param {{ seenAt?: number }} [options]
 * @returns {string | null}
 */
export function pickResourceMp4(entries, { seenAt = Number.NaN } = {}) {
  const candidates = resourceMp4Candidates(entries);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0].url;

  if (Number.isFinite(seenAt)) {
    const startedBefore = candidates
      .filter((c) => c.startTime <= seenAt)
      .sort((a, b) => b.startTime - a.startTime);
    if (startedBefore.length > 0) return startedBefore[0].url;
    return [...candidates].sort((a, b) => a.startTime - b.startTime)[0].url;
  }

  return [...candidates].sort((a, b) => b.startTime - a.startTime)[0].url;
}

/**
 * Decide which save pipeline handles a click:
 * - only a direct https://video.twimg.com/...mp4 in currentSrc/src/<source> uses the
 *   existing converter popup (it can fetch the original MP4 with host permission);
 * - blob:/MSE, HLS, unsupported hosts and unresolved sources use the in-page capture path.
 *
 * @param {any} video
 * @param {{ resources?: Array<{name?: string, startTime?: number}>, seenAt?: number }} [context]
 * @returns {{ mode: 'converter', url: string, via: 'direct' } | { mode: 'capture', reason: 'blob' | 'hls' | 'unsupported' | 'no-source' }}
 */
export function chooseSaveRoute(video, context = {}) {
  const resolved = resolveVideoSource(video, context);
  if (resolved.url && resolved.via === 'direct') {
    return { mode: 'converter', url: resolved.url, via: 'direct' };
  }

  const primary = rawPrimarySrc(video).trim();
  if (/^blob:/i.test(primary)) return { mode: 'capture', reason: 'blob' };
  if (/\.m3u8(?:$|[?#])/i.test(primary)) return { mode: 'capture', reason: 'hls' };
  if (primary) return { mode: 'capture', reason: 'unsupported' };
  return { mode: 'capture', reason: 'no-source' };
}

/**
 * Resolve the MP4 source for a <video> element.
 * @param {any} video
 * @param {{ resources?: Array<{name?: string, startTime?: number}>, seenAt?: number }} [context]
 * @returns {{ url: string | null, via?: 'direct' | 'resource', error?: keyof typeof SOURCE_ERROR_MESSAGES }}
 */
export function resolveVideoSource(video, { resources = [], seenAt = Number.NaN } = {}) {
  const direct = extractDirectMp4Url(video);
  if (direct) return { url: direct, via: 'direct' };

  const primary = rawPrimarySrc(video).trim();
  if (/^blob:/i.test(primary)) {
    const picked = pickResourceMp4(resources, { seenAt });
    if (picked) return { url: picked, via: 'resource' };
    return { url: null, error: 'blob-no-source' };
  }

  if (/\.m3u8(?:$|[?#])/i.test(primary)) {
    return { url: null, error: 'hls' };
  }

  if (primary) return { url: null, error: 'unsupported-source' };
  return { url: null, error: 'no-source' };
}
