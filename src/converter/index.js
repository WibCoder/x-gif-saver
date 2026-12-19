import { parseTwimgMp4Url } from '../shared/url.js';
import { friendlyErrorMessage } from './core/errors.js';
import { formatBytes, gifFilename, videoFilename } from './core/format.js';
import { GIF_DEFAULTS } from './core/timeline.js';
import { convertMp4ToGif } from './core/transcoder.js';

/**
 * Converter page controller.
 * Validates the URL, downloads the MP4 with host permission, converts it locally to GIF
 * and triggers real downloads via object URLs + <a download> (no downloads permission).
 */

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

const els = {
  body: document.body,
  stepDownload: $('step-download'),
  stepTranscode: $('step-transcode'),
  stepDone: $('step-done'),
  statusTitle: $('status-title'),
  statusDetail: $('status-detail'),
  progressFill: $('progress-fill'),
  progressPercent: $('progress-percent'),
  progressbar: $('progressbar'),
  errorBox: $('error-box'),
  errorTitle: $('error-title'),
  errorDetail: $('error-detail'),
  warningBox: $('warning-box'),
  warningDetail: $('warning-detail'),
  preview: /** @type {HTMLImageElement} */ ($('preview')),
  previewPlaceholder: $('preview-placeholder'),
  previewTag: $('preview-tag'),
  previewStage: $('preview-stage'),
  statSize: $('stat-size'),
  statFrames: $('stat-frames'),
  statDuration: $('stat-duration'),
  statFps: $('stat-fps'),
  statBytes: $('stat-bytes'),
  statLoop: $('stat-loop'),
  sourceUrl: $('source-url'),
  sourceMeta: $('source-meta'),
  btnAgain: /** @type {HTMLButtonElement} */ ($('btn-again')),
  btnMp4: /** @type {HTMLButtonElement} */ ($('btn-mp4')),
  actionNote: $('action-note'),
};

/** @type {{ mp4Url: string | null, sourceBuffer: ArrayBuffer | null, sourceBlobUrl: string | null, gifBlobUrl: string | null, result: any | null }} */
const state = {
  mp4Url: null,
  sourceBuffer: null,
  sourceBlobUrl: null,
  gifBlobUrl: null,
  result: null,
};

/* ----------------------------- UI helpers ----------------------------- */

function setBodyState(value) {
  els.body.dataset.state = value;
}

/** @param {number} percent */
function setProgress(percent) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  els.progressFill.style.width = `${clamped}%`;
  els.progressPercent.textContent = `${clamped}%`;
  els.progressbar.setAttribute('aria-valuenow', String(clamped));
}

/** @param {'pending' | 'active' | 'done' | 'error'} status */
function setStep(stepEl, status) {
  stepEl.dataset.status = status;
}

function setStatus(title, detail) {
  els.statusTitle.textContent = title;
  els.statusDetail.textContent = detail;
}

function showError(title, detail) {
  els.errorTitle.textContent = title;
  els.errorDetail.textContent = detail;
  els.errorBox.hidden = false;
}

function hideError() {
  els.errorBox.hidden = true;
}

function showWarning(detail) {
  els.warningDetail.textContent = detail;
  els.warningBox.hidden = false;
}

function hideWarning() {
  els.warningBox.hidden = true;
}

/**
 * Trigger a download using a temporary <a download> pointing at an object URL.
 * @param {string} objectUrl
 * @param {string} filename
 * @returns {string} the filename handed to the browser
 */
function triggerDownload(objectUrl, filename) {
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  return filename;
}

/* --------------------------- Download actions -------------------------- */

els.btnAgain.addEventListener('click', () => {
  if (!state.gifBlobUrl) return;
  const filename = gifFilename(new Date());
  try {
    triggerDownload(state.gifBlobUrl, filename);
    els.actionNote.textContent = `已再次触发下载：${filename}`;
  } catch {
    els.actionNote.textContent = '再次下载没有成功触发，请重新从 X 推文打开本页。';
  }
});

els.btnMp4.addEventListener('click', () => {
  if (!state.sourceBlobUrl) return;
  const filename = videoFilename(new Date());
  try {
    triggerDownload(state.sourceBlobUrl, filename);
    els.actionNote.textContent = `已触发原 MP4 下载：${filename}`;
  } catch {
    els.actionNote.textContent = '原 MP4 下载没有成功触发，请重新从 X 推文打开本页。';
  }
});

/* ------------------------------- Fetching ------------------------------ */

/**
 * Fetch the validated MP4 with extension host permission, streaming for progress.
 * @param {string} mp4Url
 * @returns {Promise<ArrayBuffer>}
 */
async function fetchSourceVideo(mp4Url) {
  setProgress(4);
  setStatus('正在下载源视频…', '正在使用扩展的 video.twimg.com 访问权限获取 MP4（不携带登录凭据）。');

  let response;
  try {
    response = await fetch(mp4Url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'default',
    });
  } catch (error) {
    const detail = error && error.message ? `（${error.message}）` : '';
    throw new Error(`无法连接视频服务器，可能是网络问题、视频已失效或请求被拒绝${detail}。`);
  }

  if (!response.ok) {
    throw new Error(`视频服务器返回 HTTP ${response.status}，源视频可能已失效。`);
  }

  const rawLength = Number(response.headers.get('content-length'));
  const total = Number.isFinite(rawLength) && rawLength > 16 ? rawLength : 0;

  let buffer;
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    /** @type {Uint8Array[]} */
    const chunks = [];
    let received = 0;
    for (;;) {
      let result;
      try {
        result = await reader.read();
      } catch (error) {
        throw new Error('下载源视频时连接中断，请重试。');
      }
      if (result.done) break;
      const value = result.value;
      if (!value || !value.byteLength) continue;
      chunks.push(value);
      received += value.byteLength;
      if (total > 0) {
        const ratio = Math.min(1, received / total);
        setProgress(5 + ratio * 21);
        setStatus('正在下载源视频…', `已接收 ${formatBytes(received)} / ${formatBytes(total)}。`);
      } else {
        setProgress(12 + Math.min(8, received / (64 * 1024)));
        setStatus('正在下载源视频…', `已接收 ${formatBytes(received)}。`);
      }
    }
    if (received === 0) throw new Error('视频服务器返回了空内容。');
    const merged = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    buffer = merged.buffer;
  } else {
    try {
      buffer = await response.arrayBuffer();
    } catch {
      throw new Error('读取视频内容失败，请重试。');
    }
    if (!buffer || buffer.byteLength === 0) throw new Error('视频服务器返回了空内容。');
  }

  setProgress(27);
  return buffer;
}

/* ------------------------------ Progress ------------------------------- */

/** @param {any} progress */
function handleTranscodeProgress(progress) {
  if (!progress) return;
  if (progress.phase === 'demux') {
    setBodyState('decoding');
    setProgress(28);
    setStatus('正在解码转 GIF…', '正在解析 MP4 视频轨道并忽略音轨…');
    return;
  }
  if (progress.phase === 'decode') {
    setBodyState('decoding');
    setProgress(28 + (progress.ratio || 0) * 54);
    const sizeText = progress.width ? `，输出尺寸 ${progress.width} × ${progress.height}` : '';
    setStatus(
      '正在解码转 GIF…',
      `正在处理第 ${progress.frame} / ${progress.total} 帧${sizeText}。`
    );
    return;
  }
  if (progress.phase === 'encode') {
    setBodyState('encoding');
    setProgress(93);
    setStatus('正在编码 GIF 文件…', `正在用 ${GIF_DEFAULTS.maxColors} 色调色板压缩 ${progress.total} 帧，马上就好。`);
    return;
  }
  if (progress.phase === 'done') {
    setProgress(98);
  }
}

/* ------------------------------- Finish -------------------------------- */

/** @param {any} result */
function finishSuccess(result) {
  const gifBlob = new Blob([result.bytes], { type: 'image/gif' });
  const gifObjectUrl = URL.createObjectURL(gifBlob);
  state.gifBlobUrl = gifObjectUrl;
  state.result = result;

  els.preview.src = gifObjectUrl;
  els.preview.hidden = false;
  els.previewPlaceholder.hidden = true;
  els.previewStage.classList.add('has-image');
  els.previewTag.textContent = '真实 GIF · 无限循环';

  els.statSize.textContent = `${result.width} × ${result.height}`;
  els.statFrames.textContent = `${result.frameCount} 帧`;
  els.statDuration.textContent = `${result.durationSec.toFixed(2)} 秒`;
  els.statFps.textContent = `${result.fps} fps`;
  els.statBytes.textContent = formatBytes(result.bytes.byteLength);
  els.statLoop.textContent = result.loop === 0 ? '无限循环' : `${result.loop} 次`;

  els.sourceMeta.textContent =
    `video.twimg.com · 原 MP4 ${formatBytes(state.sourceBuffer ? state.sourceBuffer.byteLength : 0)} · 音轨已忽略`;

  hideError();
  if (result.truncated) {
    const sourceSeconds = result.sourceDurationSec ? result.sourceDurationSec.toFixed(2) : '超过 15';
    showWarning(
      `源视频时长约 ${sourceSeconds} 秒，超过 ${result.maxDurationSec} 秒上限：GIF 只截取前 ${result.maxDurationSec} 秒。完整内容请点「下载原 MP4」。`
    );
  } else {
    hideWarning();
  }

  const filename = gifFilename(new Date());
  let autoDownloaded = true;
  try {
    triggerDownload(gifObjectUrl, filename);
  } catch {
    autoDownloaded = false;
  }

  setStep(els.stepTranscode, 'done');
  setStep(els.stepDone, 'done');
  setBodyState('done');
  setProgress(100);
  els.btnAgain.disabled = false;
  els.btnMp4.disabled = false;
  if (autoDownloaded) {
    setStatus(
      '完成！已自动下载 GIF。',
      `${filename}（${formatBytes(result.bytes.byteLength)}）已触发下载；没看到文件可点「再存一份」。`
    );
    els.actionNote.textContent = `已自动下载：${filename}`;
  } else {
    setStatus('转换完成，请点「再存一份」下载 GIF。', `${filename} 的自动下载未触发，文件已在页面里准备好。`);
    els.actionNote.textContent = '自动下载未触发，请点「再存一份」重试。';
  }
  document.title = `GIF 已保存 · ${filename}`;
}

/** @param {unknown} error */
function showTranscodeFailure(error) {
  const message = friendlyErrorMessage(error);
  setStep(els.stepDownload, 'done');
  setStep(els.stepTranscode, 'error');
  setBodyState('error');
  els.previewTag.textContent = '转换失败';
  showError('转换失败', `${message} 源视频已经保留好了，可以点下方「下载原 MP4」保存它。`);
  setStatus('转换失败，仍可下载原 MP4。', 'GIF 没有生成；已下载的原始 MP4 不受影响。');
  els.btnAgain.disabled = true;
  els.btnMp4.disabled = !state.sourceBlobUrl;
  els.actionNote.textContent = '兜底：点击「下载原 MP4」可保存已取得的源视频，不受转码失败影响。';
}

/** @param {unknown} error */
function showFetchFailure(error) {
  const message = friendlyErrorMessage(error);
  setStep(els.stepDownload, 'error');
  setBodyState('fetch-error');
  els.previewTag.textContent = '未开始';
  showError('下载源视频失败', `${message} 未取得源视频，无法转换或下载原 MP4；请检查网络后重新点击「存 GIF」。`);
  setStatus('下载源视频失败。', '没有取得源文件，转换未开始。');
  els.btnAgain.disabled = true;
  els.btnMp4.disabled = true;
  els.actionNote.textContent = '未取得源视频，暂时没有可下载的文件。';
}

/* -------------------------------- Main --------------------------------- */

function showInvalidUrl(rawUrl) {
  state.mp4Url = null;
  setBodyState('invalid');
  els.previewTag.textContent = '未开始';
  setProgress(0);
  setStep(els.stepDownload, 'pending');
  setStep(els.stepTranscode, 'pending');
  setStep(els.stepDone, 'pending');
  const missing = rawUrl === null || rawUrl === '';
  setStatus('链接无效，未下载任何内容。', missing ? '缺少 url 参数。' : '只接受 https://video.twimg.com/ 的 MP4 地址。');
  showError(
    '链接无效',
    missing
      ? '缺少视频地址参数。请从 X 推文上的「存 GIF」按钮重新打开本页。'
      : '只支持 https://video.twimg.com/ 的 MP4 视频地址；为保证安全，其他链接一律拒绝，也没有发起任何网络请求。'
  );
  els.sourceUrl.textContent = '未接受该地址';
  els.sourceMeta.textContent = '仅允许 https://video.twimg.com/ 的 MP4 地址';
  els.btnAgain.disabled = true;
  els.btnMp4.disabled = true;
  els.actionNote.textContent = '链接未通过校验，没有可下载的文件。';
  document.title = '链接无效 · X 动图保存器';
}

async function run() {
  const rawUrl = new URLSearchParams(window.location.search).get('url');
  const mp4Url = parseTwimgMp4Url(rawUrl);
  if (!mp4Url) {
    showInvalidUrl(rawUrl);
    return;
  }

  state.mp4Url = mp4Url;
  hideError();
  hideWarning();
  els.sourceUrl.textContent = mp4Url;
  els.sourceUrl.title = mp4Url;
  els.sourceMeta.textContent = 'video.twimg.com · 等待下载…';
  els.previewTag.textContent = '下载源视频中';
  els.btnAgain.disabled = true;
  els.btnMp4.disabled = true;
  setStep(els.stepDownload, 'active');
  setStep(els.stepTranscode, 'pending');
  setStep(els.stepDone, 'pending');
  setBodyState('downloading');
  setProgress(2);

  let buffer;
  try {
    buffer = await fetchSourceVideo(mp4Url);
  } catch (error) {
    showFetchFailure(error);
    return;
  }

  // As soon as the source MP4 is in memory, keep a durable fallback download ready.
  state.sourceBuffer = buffer;
  state.sourceBlobUrl = URL.createObjectURL(new Blob([buffer], { type: 'video/mp4' }));
  els.btnMp4.disabled = false;
  els.sourceMeta.textContent = `video.twimg.com · 原 MP4 ${formatBytes(buffer.byteLength)} · 已保留原始文件作为兜底`;
  els.previewTag.textContent = '正在转换…';
  setStep(els.stepDownload, 'done');
  setStep(els.stepTranscode, 'active');
  setBodyState('decoding');
  setProgress(28);
  setStatus('源视频已就绪，正在解码转 GIF…', `已取得 ${formatBytes(buffer.byteLength)}，正在解析 MP4（忽略音轨）…`);

  try {
    const result = await convertMp4ToGif(buffer, {
      targetWidth: GIF_DEFAULTS.width,
      fps: GIF_DEFAULTS.fps,
      maxDurationSec: GIF_DEFAULTS.maxDurationSec,
      maxColors: GIF_DEFAULTS.maxColors,
      onProgress: handleTranscodeProgress,
    });
    finishSuccess(result);
  } catch (error) {
    console.error('[X 动图保存器] 转码失败：', error);
    showTranscodeFailure(error);
  }
}

run().catch((error) => {
  console.error('[X 动图保存器] 未预期的错误：', error);
  if (state.sourceBlobUrl) showTranscodeFailure(error);
  else showFetchFailure(error);
});
