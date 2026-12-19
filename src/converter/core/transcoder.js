import { applyPalette } from './gifenc.js';
import { transcodeError } from './errors.js';
import { encodeIndexedGif } from './gif-builder.js';
import { demuxMp4Video } from './mp4-demux.js';
import { paletteFromRgbaFrames } from './palette.js';
import { GIF_DEFAULTS, computeOutputSize, planGifTimeline } from './timeline.js';

const SAMPLE_PALETTE_FRAMES = 6;
const DECODE_QUEUE_HIGH_WATER = 24;
const TRIM_GUARD_SEC = 0.5;

function yieldToEventLoop() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Build the WebCodecs VideoDecoder config from demuxed track info.
 * @param {Awaited<ReturnType<typeof demuxMp4Video>>} demuxed
 */
export function buildDecoderConfig(demuxed) {
  const config = {
    codec: demuxed.codec,
    codedWidth: demuxed.codedWidth,
    codedHeight: demuxed.codedHeight,
  };
  if (demuxed.description && demuxed.description.byteLength > 0) {
    config.description = demuxed.description;
  }
  return config;
}

/**
 * When the source is longer than the cap, only feed chunks up to the cap plus a small
 * reorder guard so we do not decode minutes of unused video. DTS is monotonic in decode order.
 * @param {Awaited<ReturnType<typeof demuxMp4Video>>['samples']} samples
 * @param {ReturnType<typeof planGifTimeline>} plan
 * @param {number} maxDurationSec
 */
export function selectChunksForPlan(samples, plan, maxDurationSec) {
  if (!plan.truncated) return samples;
  let baseDtsSec = Infinity;
  for (const sample of samples) {
    const sec = sample.dts / sample.timescale;
    if (sec < baseDtsSec) baseDtsSec = sec;
  }
  const limit = maxDurationSec + TRIM_GUARD_SEC;
  const selected = [];
  for (const sample of samples) {
    if (sample.dts / sample.timescale - baseDtsSec > limit) break;
    selected.push(sample);
  }
  return selected.length > 0 ? selected : samples;
}

/**
 * Decode demuxed H.264 samples with WebCodecs and encode a true animated GIF locally.
 * No network, no workers, no wasm.
 *
 * @param {Awaited<ReturnType<typeof demuxMp4Video>>} demuxed
 * @param {{
 *   targetWidth?: number,
 *   fps?: number,
 *   maxDurationSec?: number,
 *   maxColors?: number,
 *   onProgress?: (progress: { phase: 'decode' | 'encode' | 'done', frame?: number, total?: number, ratio?: number, width?: number, height?: number }) => void,
 * }} [options]
 */
export async function transcodeDemuxedToGif(demuxed, options = {}) {
  const targetWidth = options.targetWidth ?? GIF_DEFAULTS.width;
  const fps = options.fps ?? GIF_DEFAULTS.fps;
  const maxDurationSec = options.maxDurationSec ?? GIF_DEFAULTS.maxDurationSec;
  const maxColors = options.maxColors ?? GIF_DEFAULTS.maxColors;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};

  if (typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') {
    throw transcodeError(
      'NO_WEBCODECS',
      '当前浏览器不支持 WebCodecs 视频解码（需要较新的桌面版 Chrome 或 Edge）。'
    );
  }

  const plan = planGifTimeline(demuxed.durationSec, { fps, maxDurationSec });
  const totalFrames = plan.frameCount;
  const config = buildDecoderConfig(demuxed);

  let support = null;
  try {
    support = await VideoDecoder.isConfigSupported(config);
  } catch (error) {
    throw transcodeError(
      'UNSUPPORTED_CODEC',
      `当前浏览器无法解码这种视频编码（${demuxed.codec || '未知'}），请下载原 MP4。`,
      error
    );
  }
  if (!support || !support.supported) {
    throw transcodeError(
      'UNSUPPORTED_CODEC',
      `当前浏览器不支持解码 ${demuxed.codec || '该视频编码'}，无法转成 GIF；可下载原 MP4。`
    );
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) throw transcodeError('CANVAS_FAILED', '无法创建画布来渲染视频帧。');

  let outWidth = 0;
  let outHeight = 0;
  let sourceWidth = demuxed.width;
  let sourceHeight = demuxed.height;
  /** @type {number[][] | null} */
  let palette = null;
  /** @type {Array<{ slot: number, imageData: ImageData }>} */
  let queued = [];
  /** @type {Array<{ slot: number, indices: Uint8Array }>} */
  const ready = [];
  let firstTs = null;
  /** @type {{ frame: VideoFrame, slot: number, tsUs: number } | null} */
  let pending = null;
  let finalizedCount = 0;
  let processingError = null;

  const closePending = () => {
    if (!pending) return;
    try {
      pending.frame.close();
    } catch {
      // Already closed.
    }
    pending = null;
  };

  /** Render and quantize the pending frame into its 15fps slot. */
  const finalizePending = () => {
    if (!pending) return;
    const { frame, slot } = pending;
    pending = null;
    try {
      if (outWidth === 0) {
        const frameWidth = frame.displayWidth || demuxed.width;
        const frameHeight = frame.displayHeight || demuxed.height;
        const size = computeOutputSize(frameWidth, frameHeight, targetWidth);
        outWidth = size.width;
        outHeight = size.height;
        sourceWidth = frameWidth;
        sourceHeight = frameHeight;
        canvas.width = outWidth;
        canvas.height = outHeight;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
      }

      ctx.drawImage(frame, 0, 0, outWidth, outHeight);
      const imageData = ctx.getImageData(0, 0, outWidth, outHeight);
      finalizedCount += 1;

      if (!palette) {
        queued.push({ slot, imageData });
        const framesForPalette = Math.min(SAMPLE_PALETTE_FRAMES, totalFrames);
        if (queued.length >= framesForPalette) {
          palette = paletteFromRgbaFrames(
            queued.map((item) => item.imageData.data),
            outWidth,
            outHeight,
            { maxColors }
          );
          for (const item of queued) {
            ready.push({ slot: item.slot, indices: applyPalette(item.imageData.data, palette, 'rgb565') });
          }
          queued = [];
        }
      } else {
        ready.push({ slot, indices: applyPalette(imageData.data, palette, 'rgb565') });
      }

      onProgress({
        phase: 'decode',
        frame: finalizedCount,
        total: totalFrames,
        ratio: Math.min(1, finalizedCount / totalFrames),
        width: outWidth,
        height: outHeight,
      });
    } finally {
      try {
        frame.close();
      } catch {
        // Already closed.
      }
    }
  };

  /** @param {VideoFrame} frame */
  const handleFrame = (frame) => {
    try {
      if (processingError) {
        frame.close();
        return;
      }
      if (firstTs === null) firstTs = frame.timestamp;
      const relUs = frame.timestamp - firstTs;
      const relSec = Math.max(0, relUs / 1e6);
      const slot = Math.round(relSec * fps);
      if (slot >= totalFrames) {
        // Beyond the 15 second cap (or a duplicate trailing frame).
        frame.close();
        return;
      }

      if (pending === null) {
        pending = { frame, slot, tsUs: relUs };
        return;
      }
      if (slot === pending.slot) {
        // Two decoded frames fall into the same 15fps slot: keep the one nearest the target time.
        const targetUs = (slot * 1e6) / fps;
        const newDistance = Math.abs(relUs - targetUs);
        const oldDistance = Math.abs(pending.tsUs - targetUs);
        if (newDistance < oldDistance) {
          const previous = pending.frame;
          pending = { frame, slot, tsUs: relUs };
          previous.close();
        } else {
          frame.close();
        }
        return;
      }
      if (slot > pending.slot) {
        finalizePending();
        pending = { frame, slot, tsUs: relUs };
        return;
      }
      // Presentation timestamps should be monotonic; drop any late out-of-order frame.
      frame.close();
    } catch (error) {
      try {
        frame.close();
      } catch {
        // Already closed.
      }
      if (!processingError) processingError = error;
    }
  };

  const chunks = selectChunksForPlan(demuxed.samples, plan, maxDurationSec);
  let decoder = null;
  let feedError = null;
  let decodeError = null;

  try {
    decoder = new VideoDecoder({
      output: handleFrame,
      error: (error) => {
        decodeError = error;
      },
    });
    decoder.configure(config);

    for (const sample of chunks) {
      if (processingError) break;
      const timestamp = Math.round((sample.cts / sample.timescale) * 1e6);
      const durationUs = Math.round((sample.duration / sample.timescale) * 1e6);
      const init = {
        type: sample.isSync ? 'key' : 'delta',
        timestamp,
        data: sample.data,
      };
      if (durationUs > 0) init.duration = durationUs;
      decoder.decode(new EncodedVideoChunk(init));
      if (decoder.decodeQueueSize > DECODE_QUEUE_HIGH_WATER) await yieldToEventLoop();
    }
    if (!processingError) await decoder.flush();
  } catch (error) {
    feedError = error;
  } finally {
    if (decoder && decoder.state !== 'closed') {
      try {
        decoder.close();
      } catch {
        // Ignore close errors.
      }
    }
  }

  if (processingError) {
    closePending();
    throw processingError;
  }
  if (decodeError || feedError) {
    closePending();
    const detail = String((decodeError && decodeError.message) || (feedError && feedError.message) || '');
    throw transcodeError(
      'DECODE_FAILED',
      `视频解码失败${detail ? `：${detail}` : '，视频可能已损坏或编码不受支持'}。仍可下载原 MP4。`,
      feedError || decodeError
    );
  }

  try {
    finalizePending();
  } catch (error) {
    closePending();
    throw error;
  }

  if (queued.length > 0) {
    palette = paletteFromRgbaFrames(
      queued.map((item) => item.imageData.data),
      outWidth,
      outHeight,
      { maxColors }
    );
    for (const item of queued) {
      ready.push({ slot: item.slot, indices: applyPalette(item.imageData.data, palette, 'rgb565') });
    }
    queued = [];
  }

  if (!palette || ready.length === 0) {
    throw transcodeError('NO_FRAMES', '视频解码没有产生可用的画面，无法生成 GIF。');
  }

  // Fill missing slots (very low source fps) by repeating the nearest previous frame, so the
  // GIF always has 15fps timing and holds each image for the right amount of time.
  const fullFrames = new Array(totalFrames);
  const firstSlot = Math.max(0, Math.min(totalFrames - 1, ready[0].slot));
  for (let s = 0; s < firstSlot; s += 1) fullFrames[s] = ready[0].indices;
  for (let i = 0; i < ready.length; i += 1) {
    const item = ready[i];
    if (item.slot < 0 || item.slot >= totalFrames) continue;
    fullFrames[item.slot] = item.indices;
    let nextSlot = totalFrames;
    for (let j = i + 1; j < ready.length; j += 1) {
      if (ready[j].slot > item.slot) {
        nextSlot = Math.min(ready[j].slot, totalFrames);
        break;
      }
    }
    for (let s = item.slot + 1; s < nextSlot; s += 1) fullFrames[s] = item.indices;
  }
  let lastFrame = ready[0].indices;
  for (let s = 0; s < totalFrames; s += 1) {
    if (fullFrames[s]) lastFrame = fullFrames[s];
    else fullFrames[s] = lastFrame;
  }

  onProgress({ phase: 'encode', frame: totalFrames, total: totalFrames, ratio: 0.96, width: outWidth, height: outHeight });
  const encoded = encodeIndexedGif({
    width: outWidth,
    height: outHeight,
    frames: fullFrames,
    palette,
    fps,
    repeat: GIF_DEFAULTS.repeat,
  });
  const totalDelayCs = encoded.delaysCs.reduce((sum, value) => sum + value, 0);
  onProgress({ phase: 'done', frame: totalFrames, total: totalFrames, ratio: 1, width: outWidth, height: outHeight });

  return {
    bytes: encoded.bytes,
    width: outWidth,
    height: outHeight,
    sourceWidth,
    sourceHeight,
    frameCount: encoded.frameCount,
    fps,
    delaysCs: encoded.delaysCs,
    durationSec: totalDelayCs / 100,
    paletteSize: palette.length,
    loop: 0,
    truncated: plan.truncated,
    sourceDurationSec: plan.sourceDurationSec,
    maxDurationSec,
  };
}

/**
 * Full browser pipeline: MP4 ArrayBuffer -> demux -> WebCodecs decode -> quantize -> GIF89a bytes.
 * @param {ArrayBuffer | ArrayBufferView} arrayBuffer
 * @param {Parameters<typeof transcodeDemuxedToGif>[1]} [options]
 */
export async function convertMp4ToGif(arrayBuffer, options = {}) {
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  onProgress({ phase: 'demux', ratio: 0 });
  const demuxed = await demuxMp4Video(arrayBuffer);
  return transcodeDemuxedToGif(demuxed, options);
}
