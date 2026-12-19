import { applyPalette } from '../converter/core/gifenc.js';
import { paletteFromRgbaFrames } from '../converter/core/palette.js';
import { GIF_DEFAULTS, computeOutputSize, planGifTimeline } from '../converter/core/timeline.js';
import { finalizeCapturedFrames } from './capture-core.js';

/**
 * In-page capture path for X videos whose source is a blob:/MSE/HLS stream rather than
 * a directly fetchable video.twimg.com MP4. It plays the existing <video> element muted
 * in real time, samples the rendered picture into a canvas at 15fps (up to 15s), and
 * encodes a real GIF89a locally with the shared palette/GIF encoder.
 */

export class CaptureError extends Error {
  /**
   * @param {string} code
   * @param {string} message Chinese message shown to the user
   * @param {unknown} [cause]
   */
  constructor(code, message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'CaptureError';
    this.code = code;
  }
}

const SAMPLE_PALETTE_FRAMES = 6;
const PREPARE_WAIT_MS = 2500;
const SEEK_WAIT_MS = 3500;
const FIRST_FRAME_WAIT_MS = 250;
const STALL_LIMIT_MS = 5000;
const PAUSE_RESUME_DELAY_MS = 400;

const NOT_READY_MESSAGE =
  '视频源暂时没有可截取的画面：请先点一下视频播放，等画面出现后再点「存 GIF」。';
const VIDEO_ERROR_MESSAGE = '视频源无法播放或已失效，请刷新 X 页面后再点「存 GIF」。';
const SEEK_FAILED_MESSAGE = '视频无法回到开头，不能从头录制 GIF；请刷新 X 页面后重试。';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** @param {HTMLVideoElement} video */
function isPlayable(video) {
  return Boolean(video) && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
}

async function waitForPlayable(video, timeoutMs) {
  const started = performance.now();
  while (performance.now() - started < timeoutMs) {
    if (!video.isConnected || video.error) return false;
    if (isPlayable(video)) return true;
    await sleep(40);
  }
  return isPlayable(video);
}

/**
 * Draw the current <video> frame into the output-sized canvas and read its pixels.
 * A tainted canvas (cross-origin protection) throws SecurityError here.
 */
function readVideoFrame(ctx, video, width, height) {
  try {
    ctx.drawImage(video, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  } catch (error) {
    const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : '';
    const raw = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
    if (name === 'SecurityError' || /taint|cross-origin|insecure/i.test(raw)) {
      throw new CaptureError(
        'TAINTED',
        '无法读取这条视频的画面（受跨域保护限制，canvas 被污染），不能截帧转 GIF。',
        error
      );
    }
    throw new CaptureError(
      'DRAW_FAILED',
      `截取视频画面失败：${raw || '浏览器未能绘制当前帧'}`,
      error
    );
  }
}

function seekVideo(video, timeSec, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      clearTimeout(timer);
    };
    const finishOk = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const finishErr = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onSeeked = () => finishOk();
    const timer = setTimeout(() => {
      if (video.readyState >= 2 && Math.abs(video.currentTime - timeSec) <= 0.25) finishOk();
      else finishErr(new CaptureError('SEEK_FAILED', SEEK_FAILED_MESSAGE));
    }, timeoutMs);
    video.addEventListener('seeked', onSeeked);
    try {
      video.currentTime = timeSec;
      if (!video.seeking && Math.abs(video.currentTime - timeSec) < 0.01) finishOk();
    } catch (error) {
      finishErr(new CaptureError('SEEK_FAILED', SEEK_FAILED_MESSAGE, error));
    }
  });
}

/** Wait for the browser to present a frame after seeking (with a timeout for hidden tabs). */
function waitForPresentedFrame(video, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    let frameCallbackId = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (frameCallbackId !== null && typeof video.cancelVideoFrameCallback === 'function') {
        try {
          video.cancelVideoFrameCallback(frameCallbackId);
        } catch {
          // Ignore cancel errors.
        }
      }
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    if (typeof video.requestVideoFrameCallback === 'function') {
      try {
        frameCallbackId = video.requestVideoFrameCallback(() => finish());
      } catch {
        frameCallbackId = null;
      }
    }
    if (frameCallbackId === null) {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => finish());
    }
  });
}

/**
 * Restore the <video> playback state we borrowed for recording.
 * Best effort: never throws, never leaves the element paused/muted if we changed it.
 */
function restoreVideoState(video, original) {
  if (!video || !video.isConnected) return;
  try {
    video.pause();
  } catch {
    // Ignore.
  }
  try {
    video.loop = original.loop;
  } catch {
    // Ignore.
  }
  try {
    video.playbackRate = original.playbackRate;
  } catch {
    // Ignore.
  }

  let targetTime = Number.isFinite(original.currentTime) && original.currentTime > 0 ? original.currentTime : 0;
  if (Number.isFinite(video.duration) && video.duration > 0 && targetTime > video.duration - 0.05) {
    targetTime = Math.max(0, video.duration - 0.1);
  }
  if (Math.abs(video.currentTime - targetTime) > 0.05) {
    try {
      video.currentTime = targetTime;
    } catch {
      // Ignore seek errors on streams that disallow seeking back.
    }
  }

  if (original.paused) {
    try {
      video.muted = original.muted;
    } catch {
      // Ignore.
    }
    return;
  }

  // Resume playback muted first (autoplay-safe), then restore the user's mute state.
  try {
    video.muted = true;
  } catch {
    // Ignore.
  }
  let playResult;
  try {
    playResult = video.play();
  } catch {
    playResult = null;
  }
  const restoreMute = () => {
    if (!video.isConnected) return;
    try {
      video.muted = original.muted;
    } catch {
      // Ignore.
    }
  };
  if (playResult && typeof playResult.then === 'function') {
    playResult.then(restoreMute, restoreMute);
  } else {
    restoreMute();
  }
}

/**
 * Capture the currently rendered <video> frames in real time and encode a GIF.
 *
 * @param {HTMLVideoElement} video
 * @param {{ onProgress?: (progress: {
 *   phase: 'prepare' | 'recording' | 'encoding' | 'done',
 *   ratio?: number,
 *   currentTimeSec?: number,
 *   durationSec: number,
 *   frameCount: number,
 *   width?: number,
 *   height?: number,
 *   truncated?: boolean,
 * }) => void }} [options]
 */
export async function captureVideoToGif(video, options = {}) {
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  if (!video || !video.isConnected) {
    throw new CaptureError('NO_VIDEO', '视频已不在页面中，请重新打开推文后再试。');
  }

  const original = {
    paused: video.paused,
    muted: video.muted,
    loop: video.loop,
    currentTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
    playbackRate: video.playbackRate,
  };
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    restoreVideoState(video, original);
  };

  const fps = GIF_DEFAULTS.fps;
  const maxDurationSec = GIF_DEFAULTS.maxDurationSec;
  const maxColors = GIF_DEFAULTS.maxColors;

  /** @type {Array<{ slot: number, indices: Uint8Array }>} */
  let ready = [];
  /** @type {Array<{ slot: number, data: Uint8ClampedArray | Uint8Array }>} */
  let queued = [];
  /** @type {number[][] | null} */
  let palette = null;
  let lastSlot = 0;

  try {
    if (!isPlayable(video)) {
      // Not loaded yet (e.g. X videos with preload="none"): nudge playback while muted,
      // still inside the click handler's user activation, and wait briefly for data.
      try {
        video.muted = true;
        const nudge = video.play();
        if (nudge && typeof nudge.catch === 'function') nudge.catch(() => {});
      } catch {
        // Ignore and fall through to the timeout/error checks below.
      }
      await waitForPlayable(video, PREPARE_WAIT_MS);
      if (!video.isConnected) {
        throw new CaptureError('REMOVED', '视频已被页面移除，请重新打开推文后再试。');
      }
      if (!isPlayable(video)) {
        if (video.error) throw new CaptureError('VIDEO_ERROR', VIDEO_ERROR_MESSAGE);
        throw new CaptureError('NOT_READY', NOT_READY_MESSAGE);
      }
    }

    const { width: outWidth, height: outHeight } = computeOutputSize(
      video.videoWidth,
      video.videoHeight,
      GIF_DEFAULTS.width
    );
    const rawDuration = Number(video.duration);
    const knownDuration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : NaN;
    const plan = planGifTimeline(knownDuration, { fps, maxDurationSec });
    const plannedDuration = plan.effectiveDurationSec;
    const plannedFrames = plan.frameCount;

    onProgress({
      phase: 'prepare',
      ratio: 0,
      durationSec: plannedDuration,
      frameCount: plannedFrames,
      width: outWidth,
      height: outHeight,
      truncated: plan.truncated,
    });

    const canvas = document.createElement('canvas');
    canvas.width = outWidth;
    canvas.height = outHeight;
    let ctx = null;
    try {
      ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    } catch {
      ctx = null;
    }
    if (!ctx) throw new CaptureError('NO_CANVAS', '浏览器无法创建画布来截取视频画面。');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Borrow the element: paused, muted, no loop, normal speed, starting at 0.
    try {
      video.pause();
    } catch {
      // Ignore.
    }
    try {
      video.muted = true;
    } catch {
      // Ignore.
    }
    try {
      video.loop = false;
    } catch {
      // Ignore.
    }
    try {
      video.playbackRate = 1;
    } catch {
      // Ignore.
    }

    if (Math.abs(video.currentTime) > 0.001 || video.ended) {
      await seekVideo(video, 0, SEEK_WAIT_MS);
    }
    if (!isPlayable(video)) {
      const ok = await waitForPlayable(video, SEEK_WAIT_MS);
      if (!ok) {
        if (video.error) throw new CaptureError('VIDEO_ERROR', VIDEO_ERROR_MESSAGE);
        throw new CaptureError('NOT_READY', NOT_READY_MESSAGE);
      }
    }
    await waitForPresentedFrame(video, FIRST_FRAME_WAIT_MS);

    const storeFrame = (slot, imageData) => {
      if (!palette) {
        queued.push({ slot, data: imageData.data });
        const sampleTarget = Math.min(SAMPLE_PALETTE_FRAMES, plannedFrames);
        if (queued.length >= sampleTarget) {
          palette = paletteFromRgbaFrames(
            queued.map((item) => item.data),
            outWidth,
            outHeight,
            { maxColors }
          );
          for (const item of queued) {
            ready.push({ slot: item.slot, indices: applyPalette(item.data, palette, 'rgb565') });
          }
          queued = [];
        }
      } else {
        ready.push({ slot, indices: applyPalette(imageData.data, palette, 'rgb565') });
      }
    };
    const captureSlot = (slot) => {
      const imageData = readVideoFrame(ctx, video, outWidth, outHeight);
      storeFrame(slot, imageData);
      lastSlot = slot;
    };

    // Slot 0 comes from the paused frame at t=0, before playback starts.
    captureSlot(0);
    onProgress({
      phase: 'recording',
      ratio: 0,
      currentTimeSec: 0,
      durationSec: plannedDuration,
      frameCount: plannedFrames,
      width: outWidth,
      height: outHeight,
    });

    let playError = null;
    try {
      await video.play();
    } catch (error) {
      playError = error;
    }
    if (playError) {
      if (playError && playError.name === 'NotAllowedError') {
        throw new CaptureError(
          'PLAY_BLOCKED',
          '浏览器阻止了视频自动播放：请先点一下视频开始播放，再点「存 GIF」。',
          playError
        );
      }
      throw new CaptureError(
        'PLAY_FAILED',
        `视频无法播放，不能截帧转 GIF：${playError && playError.message ? playError.message : '未知错误'}`,
        playError
      );
    }

    const recordOutcome = await new Promise((resolve, reject) => {
      let rafId = 0;
      let settled = false;
      let highestSlot = 0;
      let lastNow = video.currentTime;
      let lastAdvanceAt = performance.now();
      let pausedSince = null;
      let pausedByVisibility = false;

      const cleanup = () => {
        settled = true;
        if (rafId) cancelAnimationFrame(rafId);
        document.removeEventListener('visibilitychange', onVisibility);
        video.removeEventListener('ended', onEnded);
        video.removeEventListener('error', onVideoError);
      };
      const finishOk = (outcome) => {
        if (settled) return;
        cleanup();
        resolve(outcome);
      };
      const finishErr = (error) => {
        if (settled) return;
        cleanup();
        reject(error);
      };
      const onEnded = () => finishOk({ ended: true });
      const onVideoError = () =>
        finishErr(new CaptureError('VIDEO_ERROR', '视频在录制过程中出错，请刷新 X 页面后重试。'));

      const onVisibility = () => {
        if (settled) return;
        if (document.hidden) {
          if (!video.paused && !video.ended) {
            pausedByVisibility = true;
            try {
              video.pause();
            } catch {
              // Ignore.
            }
          }
          return;
        }
        if (pausedByVisibility) {
          pausedByVisibility = false;
          pausedSince = null;
          lastAdvanceAt = performance.now();
          try {
            const resumed = video.play();
            if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
          } catch {
            // The tick loop will report a pause timeout if playback cannot resume.
          }
        }
      };

      video.addEventListener('ended', onEnded);
      video.addEventListener('error', onVideoError);
      document.addEventListener('visibilitychange', onVisibility);
      if (document.hidden) onVisibility();

      const tick = () => {
        if (settled) return;
        const wallNow = performance.now();
        if (!video.isConnected) {
          finishErr(
            new CaptureError('REMOVED', '视频已被页面移除，录制中断；请重新点一下视频后再试。')
          );
          return;
        }
        if (video.error) {
          finishErr(new CaptureError('VIDEO_ERROR', '视频在录制过程中出错，请刷新 X 页面后重试。'));
          return;
        }

        const now = video.currentTime;
        if (video.ended) {
          finishOk({ ended: true });
          return;
        }
        if (now >= plannedDuration - 0.002) {
          finishOk({ reachedEnd: true });
          return;
        }
        // X's player can loop the element back to 0 when it reaches the end.
        if (now + 0.2 < lastNow) {
          finishOk({ wrapped: true });
          return;
        }

        if (now > lastNow + 0.0005) {
          lastNow = now;
          lastAdvanceAt = wallNow;
          pausedSince = null;
        } else if (video.paused && !video.ended && !pausedByVisibility && !document.hidden) {
          // The user (or page) paused playback: try to resume automatically while muted.
          if (pausedSince === null) pausedSince = wallNow;
          if (wallNow - pausedSince > PAUSE_RESUME_DELAY_MS) {
            pausedSince = wallNow;
            try {
              const resumed = video.play();
              if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
            } catch {
              // Reported by the timeout below.
            }
          }
        } else if (!video.paused) {
          pausedSince = null;
        }

        if (!document.hidden && !pausedByVisibility && wallNow - lastAdvanceAt > STALL_LIMIT_MS) {
          if (video.paused) {
            finishErr(
              new CaptureError(
                'PAUSED',
                '视频处于暂停状态，无法继续录制；请保持视频播放后再点「存 GIF」。'
              )
            );
          } else {
            finishErr(
              new CaptureError(
                'STALLED',
                '视频播放卡住了，录制超时；请保持视频正常播放后再试。'
              )
            );
          }
          return;
        }

        const currentSlot = Math.min(plannedFrames - 1, Math.floor((now + 0.0005) * fps));
        if (currentSlot > highestSlot) {
          try {
            captureSlot(currentSlot);
            highestSlot = currentSlot;
            onProgress({
              phase: 'recording',
              ratio: plannedDuration > 0 ? Math.min(1, now / plannedDuration) : 1,
              currentTimeSec: now,
              durationSec: plannedDuration,
              frameCount: plannedFrames,
              width: outWidth,
              height: outHeight,
            });
          } catch (error) {
            finishErr(error);
            return;
          }
        }
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    });

    // Stop playback as soon as recording finishes; restore before the (sync) encode.
    try {
      video.pause();
    } catch {
      // Ignore.
    }
    restore();

    onProgress({
      phase: 'encoding',
      ratio: 1,
      durationSec: plannedDuration,
      frameCount: plannedFrames,
      width: outWidth,
      height: outHeight,
    });
    await sleep(0);

    const unknownDuration = plan.sourceDurationSec === null;
    const endedEarly = unknownDuration && recordOutcome && (recordOutcome.ended || recordOutcome.wrapped);
    const totalFrames = endedEarly
      ? Math.max(1, Math.min(plannedFrames, lastSlot + 1))
      : plannedFrames;

    const result = finalizeCapturedFrames({
      width: outWidth,
      height: outHeight,
      frameCount: totalFrames,
      frames: ready,
      queued,
      palette,
      fps,
      maxColors,
      truncated: plan.truncated,
      sourceDurationSec: plan.sourceDurationSec,
      maxDurationSec,
    });
    onProgress({
      phase: 'done',
      ratio: 1,
      durationSec: result.durationSec,
      frameCount: result.frameCount,
      width: result.width,
      height: result.height,
    });
    return result;
  } catch (error) {
    restore();
    if (error instanceof CaptureError) throw error;
    throw new CaptureError(
      'CAPTURE_FAILED',
      `截帧转 GIF 失败：${error && error.message ? error.message : '未知错误'}`,
      error
    );
  }
}
