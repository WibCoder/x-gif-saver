import { applyPalette } from '../converter/core/gifenc.js';
import { encodeIndexedGif } from '../converter/core/gif-builder.js';
import { paletteFromRgbaFrames } from '../converter/core/palette.js';
import { GIF_DEFAULTS } from '../converter/core/timeline.js';

/**
 * Pure helpers for the in-page capture path (unit tested in Node).
 * The browser-only capture loop lives in capture-gif.js.
 */

/**
 * Turn captured RGBA/indexed frames into a GIF89a using the same global palette,
 * 15fps cumulative delays, infinite loop and 480px width rules as the MP4 converter.
 *
 * `queued` holds the first few raw RGBA frames (before the palette exists);
 * `frames` holds already-indexed frames `{ slot, indices }`. Missing slots
 * (low source fps, dropped animation frames, trailing frames after `ended`)
 * are filled with the previous frame, matching the converter's timing rules.
 *
 * @param {{
 *   width: number,
 *   height: number,
 *   frameCount: number,
 *   frames?: Array<{ slot: number, indices: Uint8Array }>,
 *   queued?: Array<{ slot: number, data: Uint8ClampedArray | Uint8Array }>,
 *   palette?: number[][] | null,
 *   fps?: number,
 *   maxColors?: number,
 *   truncated?: boolean,
 *   sourceDurationSec?: number | null,
 *   maxDurationSec?: number,
 * }} params
 */
export function finalizeCapturedFrames({
  width,
  height,
  frameCount,
  frames = [],
  queued = [],
  palette = null,
  fps = GIF_DEFAULTS.fps,
  maxColors = GIF_DEFAULTS.maxColors,
  truncated = false,
  sourceDurationSec = null,
  maxDurationSec = GIF_DEFAULTS.maxDurationSec,
}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError('GIF 尺寸无效');
  }
  if (!Number.isInteger(frameCount) || frameCount <= 0) {
    throw new RangeError('GIF 帧数必须为正整数');
  }
  const pixelCount = width * height;
  const frameBytes = pixelCount * 4;

  /** @type {Array<{ slot: number, indices: Uint8Array }>} */
  const ready = Array.isArray(frames)
    ? frames.map((item) => ({ slot: item.slot, indices: item.indices }))
    : [];
  /** @type {Array<{ slot: number, data: Uint8ClampedArray | Uint8Array }>} */
  const raw = Array.isArray(queued) ? queued.slice() : [];
  for (const item of raw) {
    if (!item || !item.data || item.data.length !== frameBytes) {
      throw new RangeError('截帧画面的尺寸不一致');
    }
  }

  /** @type {number[][] | null} */
  let finalPalette = palette && palette.length > 0 ? palette : null;
  if (!finalPalette) {
    if (raw.length === 0) throw new RangeError('没有可编码的画面');
    finalPalette = paletteFromRgbaFrames(
      raw.map((item) => item.data),
      width,
      height,
      { maxColors }
    );
  }
  for (const item of raw) {
    ready.push({ slot: item.slot, indices: applyPalette(item.data, finalPalette, 'rgb565') });
  }

  const valid = ready
    .filter(
      (item) =>
        item &&
        Number.isInteger(item.slot) &&
        item.slot >= 0 &&
        item.slot < frameCount &&
        item.indices instanceof Uint8Array &&
        item.indices.length === pixelCount
    )
    .sort((a, b) => a.slot - b.slot);

  if (valid.length === 0) throw new RangeError('没有可编码的画面');

  const fullFrames = new Array(frameCount);
  const firstSlot = Math.max(0, Math.min(frameCount - 1, valid[0].slot));
  for (let s = 0; s < firstSlot; s += 1) fullFrames[s] = valid[0].indices;

  for (let i = 0; i < valid.length; i += 1) {
    const item = valid[i];
    fullFrames[item.slot] = item.indices;
    let nextSlot = frameCount;
    for (let j = i + 1; j < valid.length; j += 1) {
      if (valid[j].slot > item.slot) {
        nextSlot = Math.min(valid[j].slot, frameCount);
        break;
      }
    }
    for (let s = item.slot + 1; s < nextSlot; s += 1) fullFrames[s] = item.indices;
  }

  let lastFrame = valid[0].indices;
  for (let s = 0; s < frameCount; s += 1) {
    if (fullFrames[s]) lastFrame = fullFrames[s];
    else fullFrames[s] = lastFrame;
  }

  const encoded = encodeIndexedGif({
    width,
    height,
    frames: fullFrames,
    palette: finalPalette,
    fps,
    repeat: GIF_DEFAULTS.repeat,
  });
  const totalDelayCs = encoded.delaysCs.reduce((sum, value) => sum + value, 0);

  return {
    bytes: encoded.bytes,
    width,
    height,
    frameCount: encoded.frameCount,
    fps,
    delaysCs: encoded.delaysCs,
    durationSec: totalDelayCs / 100,
    paletteSize: finalPalette.length,
    loop: GIF_DEFAULTS.repeat === 0 ? 0 : GIF_DEFAULTS.repeat,
    truncated,
    sourceDurationSec,
    maxDurationSec,
  };
}
