/** Output defaults and pure timeline/size math (unit tested in Node). */

export const GIF_DEFAULTS = Object.freeze({
  width: 480,
  fps: 15,
  maxDurationSec: 15,
  maxColors: 256,
  repeat: 0, // 0 = loop forever in the NETSCAPE2.0 block
});

/**
 * Compute the GIF output size: fixed target width (default 480), aspect ratio kept,
 * both dimensions even and at least 2px.
 *
 * @param {number} sourceWidth
 * @param {number} sourceHeight
 * @param {number} [targetWidth]
 * @returns {{ width: number, height: number }}
 */
export function computeOutputSize(sourceWidth, sourceHeight, targetWidth = GIF_DEFAULTS.width) {
  if (!(Number.isFinite(sourceWidth) && sourceWidth > 0 && Number.isFinite(sourceHeight) && sourceHeight > 0)) {
    throw new RangeError('视频尺寸无效');
  }
  if (!(Number.isFinite(targetWidth) && targetWidth > 0)) {
    throw new RangeError('目标宽度无效');
  }
  const width = Math.max(2, Math.round(targetWidth / 2) * 2);
  const rawHeight = (sourceHeight * width) / sourceWidth;
  const height = Math.max(2, Math.round(rawHeight / 2) * 2);
  return { width, height };
}

/**
 * Plan how many GIF frames to produce.
 * 15fps, at most 15 seconds; anything beyond 15s is trimmed and flagged as truncated.
 *
 * @param {number} durationSec source duration in seconds (0 / NaN means unknown)
 * @param {{ fps?: number, maxDurationSec?: number }} [options]
 */
export function planGifTimeline(durationSec, { fps = GIF_DEFAULTS.fps, maxDurationSec = GIF_DEFAULTS.maxDurationSec } = {}) {
  const maxFrames = Math.max(1, Math.round(maxDurationSec * fps));
  const known = Number.isFinite(durationSec) && durationSec > 0;
  const sourceDurationSec = known ? durationSec : null;
  const truncated = known && durationSec > maxDurationSec + 1e-6;
  const plannedDuration = Math.min(known ? durationSec : maxDurationSec, maxDurationSec);
  const frameCount = Math.min(maxFrames, Math.max(1, Math.round(plannedDuration * fps)));
  return {
    frameCount,
    fps,
    truncated,
    sourceDurationSec,
    effectiveDurationSec: plannedDuration,
    gifDurationSec: frameCount / fps,
    maxDurationSec,
  };
}

/**
 * GIF frame delays are stored in centiseconds. 1/15s = 6.667cs cannot be represented
 * exactly, so alternate 7/6/7/7/6... centiseconds (cumulative rounding) to average 15fps
 * with no drift. For 15fps every 15 frames sum to exactly 100cs = 1 second.
 *
 * @param {number} frameCount
 * @param {number} [fps]
 * @returns {number[]} delays in centiseconds (1/100 s)
 */
export function buildDelayTable(frameCount, fps = GIF_DEFAULTS.fps) {
  if (!Number.isInteger(frameCount) || frameCount <= 0) throw new RangeError('帧数必须为正整数');
  if (!(Number.isFinite(fps) && fps > 0)) throw new RangeError('帧率无效');
  const delays = new Array(frameCount);
  for (let i = 0; i < frameCount; i += 1) {
    delays[i] = Math.round(((i + 1) * 100) / fps) - Math.round((i * 100) / fps);
  }
  return delays;
}

/**
 * Map a decoded presentation timestamp to the nearest 15fps target slot.
 * Returns -1 for slots outside [0, frameCount).
 *
 * @param {number} timestampUs presentation timestamp in microseconds
 * @param {number} firstTimestampUs timestamp of the first presented frame
 * @param {number} fps
 * @param {number} frameCount
 */
export function slotForTimestamp(timestampUs, firstTimestampUs, fps, frameCount) {
  const relSec = (timestampUs - firstTimestampUs) / 1e6;
  if (relSec < -0.5 / fps) return -1;
  const slot = Math.round(Math.max(0, relSec) * fps);
  return slot >= 0 && slot < frameCount ? slot : -1;
}
