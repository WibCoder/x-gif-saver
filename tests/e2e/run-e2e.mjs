#!/usr/bin/env node
/**
 * Real-browser end-to-end verification for X 动图保存器.
 *
 * Launches the locally installed Playwright Chromium (headless, persistent profile) with the
 * unpacked extension loaded, intercepts ALL http(s) requests with local fixtures, and walks the
 * complete flow: content-script button -> popup converter window -> local MP4 fetch ->
 * WebCodecs decode -> GIF encode -> real browser download.
 *
 * No real X login, no external network, no system changes.
 */
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGif } from '../helpers/gif-parse.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const extDir = path.join(root, 'extension');
const fixtureDir = path.join(root, 'tests', 'fixtures');
const htmlFixtureDir = path.join(here, 'fixtures');
const evidenceDir = path.join(root, 'tests', 'evidence');

const MAIN_MP4 = 'https://video.twimg.com/tweet_video/original_3s.mp4';

const originalMp4 = fs.readFileSync(path.join(fixtureDir, 'original-3s.mp4'));
const longMp4 = fs.readFileSync(path.join(fixtureDir, 'long-16s.mp4'));
const corruptBytes = Buffer.from('this is definitely not an mp4 file, just plain text bytes for the fallback test', 'utf8');
const htmlFixtures = {
  '/home': fs.readFileSync(path.join(htmlFixtureDir, 'x-home.html'), 'utf8'),
  '/': fs.readFileSync(path.join(htmlFixtureDir, 'x-home.html'), 'utf8'),
  '/multi': fs.readFileSync(path.join(htmlFixtureDir, 'x-multi.html'), 'utf8'),
  '/blob': fs.readFileSync(path.join(htmlFixtureDir, 'x-blob.html'), 'utf8'),
  '/no-source': fs.readFileSync(path.join(htmlFixtureDir, 'x-no-source.html'), 'utf8'),
};

const report = {
  startedAt: new Date().toISOString(),
  finishedAt: null,
  ok: false,
  error: null,
  executablePath: null,
  extensionId: null,
  steps: [],
  checks: {},
  downloads: [],
  pillow: null,
  pillowCapture: null,
  unexpectedRequests: [],
  fixtures: {
    'original-3s.mp4': { bytes: originalMp4.length, source: 'ffmpeg testsrc2 640x360 30fps 3s H.264 (synthetic, original)' },
    'long-16s.mp4': { bytes: longMp4.length, source: 'ffmpeg testsrc2 320x180 10fps 16s H.264 (synthetic, original)' },
    'corrupt.mp4': { bytes: corruptBytes.length, source: '79 bytes of plain text used only for the transcode-failure fallback test' },
  },
};

const evidence = (name) => path.join(evidenceDir, name);

function writeReport() {
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.writeFileSync(path.join(evidenceDir, 'e2e-report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function step(name, fn) {
  const started = Date.now();
  console.log(`\n▶ ${name}`);
  try {
    const detail = await fn();
    const ms = Date.now() - started;
    report.steps.push({ name, ok: true, ms, detail: detail ?? null });
    writeReport();
    console.log(`  ✔ 通过（${ms} ms）`);
    return detail;
  } catch (error) {
    const ms = Date.now() - started;
    report.steps.push({ name, ok: false, ms, error: error && error.stack ? error.stack : String(error) });
    writeReport();
    console.error(`  ✘ 失败（${ms} ms）：${error && error.message ? error.message : error}`);
    throw error;
  }
}

async function waitUntil(fn, { timeout = 15000, interval = 100, message = '条件' } = {}) {
  const started = Date.now();
  let lastError = null;
  for (;;) {
    try {
      const result = await fn();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() - started > timeout) {
      throw new Error(`等待超时（${timeout} ms）：${message}${lastError ? `；最后一次错误：${lastError.message}` : ''}`);
    }
    await sleep(interval);
  }
}

function findChromiumExecutable() {
  const fromEnv = process.env.E2E_CHROME_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const base = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ms-playwright') : null;
  if (base && fs.existsSync(base)) {
    const candidates = fs
      .readdirSync(base)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const dir of candidates) {
      for (const rel of [
        'chrome-win64/chrome.exe',
        'chrome-win/chrome.exe',
        'chrome-linux/chrome',
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
      ]) {
        const candidate = path.join(base, dir, rel);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

function findPillowPython() {
  const candidates = [process.env.E2E_PYTHON, 'python', 'python3'].filter(Boolean);
  for (const candidate of candidates) {
    if (/[\\/]/.test(candidate) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'import PIL; print(PIL.__version__)'], { encoding: 'utf8', timeout: 15000 });
    if (probe.status === 0) return { exe: candidate, pillowVersion: probe.stdout.trim() };
  }
  return null;
}

async function main() {
  fs.mkdirSync(evidenceDir, { recursive: true });
  // Remove only artifacts regenerated by this run; keep captured test-output .txt files and notes.
  for (const name of fs.readdirSync(evidenceDir)) {
    if (
      /\.(png|gif|jpe?g|webp)$/i.test(name) ||
      ['e2e-report.json', 'pillow-report.json', 'pillow-capture-report.json'].includes(name)
    ) {
      fs.rmSync(path.join(evidenceDir, name), { force: true });
    }
  }
  fs.mkdirSync(extDir, { recursive: true });

  const exePath = findChromiumExecutable();
  if (!exePath) throw new Error('未找到可用的 Playwright Chromium（ms-playwright/chromium-*/chrome-*/chrome.exe），可通过 E2E_CHROME_PATH 指定。');
  report.executablePath = path.basename(exePath);
  const python = findPillowPython();
  console.log(`Chromium: ${path.basename(exePath)}`);
  console.log(`Pillow: ${python ? `${path.basename(python.exe)} (${python.pillowVersion})` : '未找到，将跳过 Pillow 独立校验'}`);
  console.log(`扩展目录: extension/`);

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xgs-e2e-profile-'));
  /** @type {import('playwright-core').BrowserContext | null} */
  let context = null;
  let exitCode = 0;

  // Request routing state: every http(s) request is fulfilled locally or blocked + recorded.
  const unexpectedRequests = [];
  report.unexpectedRequests = unexpectedRequests;
  const twimgRequests = [];
  const requestHosts = new Set();

  function handleXFixture(route, url) {
    requestHosts.add(url.hostname);
    if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204, body: '' });
    const body = htmlFixtures[url.pathname];
    if (body === undefined) return route.fulfill({ status: 404, contentType: 'text/plain; charset=utf-8', body: 'fixture route not found' });
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
  }

  function handleVideoFixture(route, url, request) {
    requestHosts.add(url.hostname);
    const name = url.pathname.split('/').pop();
    let body = null;
    let contentType = 'video/mp4';
    let status = 200;
    if (name === 'long_16s.mp4') body = longMp4;
    else if (name === 'corrupt.mp4') body = corruptBytes;
    else if (['original_3s.mp4', 'quote_3s.mp4', 'multi_a.mp4', 'multi_b.mp4', 'multi_c.mp4', 'blob_source.mp4'].includes(name)) body = originalMp4;
    else {
      status = 404;
      contentType = 'text/plain; charset=utf-8';
      body = Buffer.from('video fixture not found');
    }
    twimgRequests.push({
      url: url.href,
      name,
      kind: request.resourceType(),
      range: request.headers()['range'] || null,
      status,
    });
    const headers = {
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    };
    if (status === 200) headers['content-length'] = String(body.length);
    return route.fulfill({ status, contentType, body, headers });
  }

  async function installRoutes(ctx) {
    await ctx.route('**/*', async (route) => {
      const request = route.request();
      const raw = request.url();
      let url;
      try {
        url = new URL(raw);
      } catch {
        unexpectedRequests.push(raw);
        return route.abort('blockedbyclient');
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return route.continue();
      if (url.hostname === 'x.com' || url.hostname === 'twitter.com') return handleXFixture(route, url);
      if (url.hostname === 'video.twimg.com') return handleVideoFixture(route, url, request);
      unexpectedRequests.push(raw);
      return route.abort('blockedbyclient');
    });
  }

  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath: exePath,
      headless: true,
      acceptDownloads: true,
      viewport: { width: 1180, height: 980 },
      locale: 'zh-CN',
      args: [
        `--disable-extensions-except=${extDir}`,
        `--load-extension=${extDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-networking',
      ],
    });
    await installRoutes(context);

    let sw = context.serviceWorkers()[0];
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    const extensionId = new URL(sw.url()).host;
    assert.match(extensionId, /^[a-p]{32}$/, '扩展 ID 格式');
    report.extensionId = extensionId;
    assert.equal(new URL(sw.url()).pathname, '/background.js');

    const fixtureErrors = [];
    let xPage = null;
    let mainPopup = null;
    let sampleGifBytes = null;

    async function waitForExtensionPageUrl(page, timeout = 8000) {
      return waitUntil(
        () => {
          const current = page.url();
          return current.startsWith('chrome-extension://') ? current : null;
        },
        { timeout, interval: 30, message: '扩展页面 URL' }
      );
    }

    async function clickAndOpenPopup(button, timeout = 15000) {
      const popupPromise = context.waitForEvent('page', { timeout });
      await button.click();
      const popup = await popupPromise;
      const popupUrl = await waitForExtensionPageUrl(popup, timeout);
      await popup.waitForLoadState('domcontentloaded').catch(() => {});
      return { popup, popupUrl };
    }

    function parseConverterUrl(pageUrl) {
      const parsed = new URL(pageUrl);
      assert.equal(parsed.protocol, 'chrome-extension:');
      assert.equal(parsed.host, extensionId);
      assert.equal(parsed.pathname, '/converter.html');
      return { target: parsed.searchParams.get('url'), href: pageUrl };
    }

    /* ------------------------------------------------------------------ */
    /* 1. Extension loaded + toolbar popup                                 */
    /* ------------------------------------------------------------------ */
    await step('扩展加载与工具栏 popup 内容/版本', async () => {
      const info = await sw.evaluate(() => ({
        id: chrome.runtime.id,
        name: chrome.runtime.getManifest().name,
        version: chrome.runtime.getManifest().version,
        manifestVersion: chrome.runtime.getManifest().manifest_version,
        hasGetContexts: typeof chrome.runtime.getContexts === 'function',
        hasWindowsCreate: typeof chrome.windows.create === 'function',
      }));
      assert.equal(info.id, extensionId);
      assert.equal(info.name, 'X 动图保存器');
      assert.equal(info.version, '1.0.1');
      assert.equal(info.manifestVersion, 3);
      assert.equal(info.hasGetContexts, true);
      assert.equal(info.hasWindowsCreate, true);
      report.checks.extension = info;

      const popup = await context.newPage();
      await popup.setViewportSize({ width: 356, height: 640 });
      await popup.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'load' });
      assert.equal(await popup.title(), 'X 动图保存器');
      assert.equal((await popup.locator('#version').textContent()).trim(), 'v1.0.1');
      const text = await popup.locator('body').innerText();
      for (const phrase of ['三步保存', '打开 x.com', '存 GIF', '480', '15', '256', '本地处理', '下载原 MP4', 'blob', '实时']) {
        assert.ok(text.includes(phrase), `popup 文案缺少「${phrase}」`);
      }
      const screenshot = evidence('07-popup.png');
      await popup.screenshot({ path: screenshot, fullPage: true });
      await popup.close();
      return { manifest: info, popupTextLength: text.length, screenshot: 'tests/evidence/07-popup.png' };
    });

    /* ------------------------------------------------------------------ */
    /* 2. Content script injection on X home + dynamic quote               */
    /* ------------------------------------------------------------------ */
    await step('X 主页：初始注入「存 GIF」按钮，引用推文动态加载后再注入第二个', async () => {
      xPage = await context.newPage();
      xPage.on('pageerror', (error) => fixtureErrors.push(`x:${error.message}`));
      await xPage.goto('https://x.com/home', { waitUntil: 'domcontentloaded' });

      // The quote tweet is inserted 1200 ms after page script runs, so initially exactly one button exists.
      await waitUntil(
        () => xPage.evaluate(() => document.querySelectorAll('[data-xgs-gif-host]').length === 1),
        { timeout: 5000, interval: 40, message: '初始推文注入第 1 个按钮' }
      );
      assert.equal(await xPage.locator('button.xgs-save').count(), 1);

      const initial = await xPage.evaluate(() => {
        const hosts = Array.from(document.querySelectorAll('[data-xgs-gif-host]'));
        const host = hosts[0];
        const btn = host?.shadowRoot?.querySelector('button.xgs-save');
        const media = host?.closest('[data-testid="videoPlayer"]');
        const hr = host.getBoundingClientRect();
        const br = btn.getBoundingClientRect();
        const mr = media.getBoundingClientRect();
        const controls = media.querySelector('.fixture-controls').getBoundingClientRect();
        const badge = media.querySelector('.fixture-native-badge').getBoundingClientRect();
        const overlaps = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
        return {
          videos: document.querySelectorAll('video').length,
          hosts: hosts.length,
          insideMedia: hr.left >= mr.left - 1 && hr.right <= mr.right + 1 && hr.top >= mr.top - 1 && hr.bottom <= mr.bottom + 1,
          topGap: Math.round(hr.top - mr.top),
          rightGap: Math.round(mr.right - hr.right),
          buttonWidth: Math.round(br.width),
          buttonHeight: Math.round(br.height),
          ariaLabel: btn.getAttribute('aria-label'),
          text: btn.textContent.replace(/\s+/g, ' ').trim(),
          disabled: btn.disabled,
          overlapsNativeControls: overlaps(br, controls),
          overlapsNativeBadge: overlaps(br, badge),
          parentTag: host.parentElement?.getAttribute('data-testid'),
          mediaPosition: getComputedStyle(media).position,
        };
      });
      assert.equal(initial.videos, 1);
      assert.equal(initial.hosts, 1);
      assert.equal(initial.insideMedia, true, '按钮应位于视频媒体容器内');
      assert.ok(initial.topGap >= 0 && initial.topGap <= 16, `topGap=${initial.topGap}`);
      assert.ok(initial.rightGap >= 0 && initial.rightGap <= 16, `rightGap=${initial.rightGap}`);
      assert.ok(initial.buttonWidth >= 48 && initial.buttonHeight >= 24 && initial.buttonHeight <= 36, '按钮应小而清晰');
      assert.equal(initial.ariaLabel, '保存这条推文里的动图为 GIF');
      assert.ok(initial.text.includes('存 GIF'));
      assert.equal(initial.disabled, false);
      assert.equal(initial.overlapsNativeControls, false, '按钮不能遮挡 X 原控件');
      assert.equal(initial.overlapsNativeBadge, false);
      assert.equal(initial.parentTag, 'videoPlayer');

      // Wait for the SPA-style dynamic quote insertion and the MutationObserver-driven second button.
      await waitUntil(
        () =>
          xPage.evaluate(
            () =>
              document.documentElement.dataset.quoteInjected === '1' &&
              document.querySelectorAll('[data-xgs-gif-host]').length === 2
          ),
        { timeout: 8000, interval: 60, message: '引用推文插入后出现第 2 个按钮' }
      );
      assert.equal(await xPage.locator('button.xgs-save').count(), 2);

      const dynamic = await xPage.evaluate(() => {
        const hosts = Array.from(document.querySelectorAll('[data-xgs-gif-host]'));
        const buttons = hosts.map((host) => host.shadowRoot?.querySelector('button.xgs-save'));
        return {
          videos: document.querySelectorAll('video').length,
          hosts: hosts.length,
          buttons: buttons.filter(Boolean).length,
          labels: buttons.map((btn) => btn?.getAttribute('aria-label')),
          placement: hosts.map((host) => ({
            parentTag: host.parentElement?.getAttribute('data-testid'),
            duplicateSiblings: host.parentElement.querySelectorAll(':scope > [data-xgs-gif-host]').length,
            inQuote: Boolean(host.closest('[data-testid="quoteTweet"]')),
            inMain: Boolean(host.closest('#tweet-main')),
          })),
        };
      });
      assert.equal(dynamic.videos, 2);
      assert.equal(dynamic.hosts, 2);
      assert.equal(dynamic.buttons, 2, '不能重复注入按钮');
      assert.deepEqual(dynamic.labels, ['保存这条推文里的动图为 GIF', '保存这条推文里的动图为 GIF']);
      assert.deepEqual(dynamic.placement, [
        { parentTag: 'videoPlayer', duplicateSiblings: 1, inQuote: false, inMain: true },
        { parentTag: 'videoPlayer', duplicateSiblings: 1, inQuote: true, inMain: false },
      ]);

      // Scroll away and back: X's virtualized timeline may move nodes; overlays must stay valid.
      await xPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await sleep(300);
      const scrolledHosts = await xPage.evaluate(() => document.querySelectorAll('[data-xgs-gif-host]').length);
      assert.equal(scrolledHosts, 2);
      await xPage.evaluate(() => window.scrollTo(0, 0));
      await sleep(900); // let the quoted video paint a frame for the screenshot
      const videoReady = await xPage.evaluate(() =>
        Array.from(document.querySelectorAll('video')).map((video) => ({ id: video.id || video.className, readyState: video.readyState }))
      );
      await xPage.mouse.move(6, 6);
      const screenshot = evidence('01-x-content-buttons.png');
      await xPage.screenshot({ path: screenshot, fullPage: true });

      report.checks.content = { initial, dynamic, scrolledHosts, videoReady, screenshot: 'tests/evidence/01-x-content-buttons.png' };
      console.log(`  初始按钮: topGap=${initial.topGap}px rightGap=${initial.rightGap}px ${initial.buttonWidth}×${initial.buttonHeight}px；动态后 hosts=${dynamic.hosts}`);
      return { initial, dynamic, scrolledHosts, videoReady };
    });

    /* ------------------------------------------------------------------ */
    /* 3. Full pipeline: click -> converter window -> auto-downloaded GIF  */
    /* ------------------------------------------------------------------ */
    await step('真实链路：点击「存 GIF」→ 打开转换页 → 自动下载真实 .gif 并校验', async () => {
      const firstButton = xPage.locator('button.xgs-save').first();
      const popupPromise = context.waitForEvent('page', { timeout: 15000 });
      await firstButton.click();

      const immediate = await firstButton.evaluate((el) => ({
        disabled: el.disabled,
        state: el.dataset.state,
        ariaBusy: el.getAttribute('aria-busy'),
        ariaLabel: el.getAttribute('aria-label'),
        text: el.textContent.replace(/\s+/g, ' ').trim(),
      }));
      assert.ok(['busy', 'opened'].includes(immediate.state), `点击后按钮应进入忙碌/已打开状态，实际 ${immediate.state}`);
      assert.equal(immediate.disabled, true);
      assert.equal(immediate.ariaBusy, 'true');
      assert.ok(!immediate.text.includes('存 GIF'), `忙碌文案应替换原文字，实际「${immediate.text}」`);

      const conv = await popupPromise;
      mainPopup = conv;
      const autoDownloadPromise = conv.waitForEvent('download', { timeout: 60000 });
      const convErrors = [];
      conv.on('console', (message) => {
        if (message.type() === 'error') convErrors.push(message.text());
      });
      conv.on('pageerror', (error) => convErrors.push(error.message));
      await conv.setViewportSize({ width: 600, height: 900 });
      const convPageUrl = await waitForExtensionPageUrl(conv);
      await conv.waitForLoadState('domcontentloaded').catch(() => {});

      const parsedConvUrl = parseConverterUrl(convPageUrl);
      assert.equal(parsedConvUrl.target, MAIN_MP4);
      assert.equal(parsedConvUrl.href, `${convPageUrl.split('?')[0]}?url=${encodeURIComponent(MAIN_MP4)}`, '转换页 URL 必须使用 encodeURIComponent');

      const stepStatuses = () =>
        conv.evaluate(() => ({
          download: document.getElementById('step-download').dataset.status,
          transcode: document.getElementById('step-transcode').dataset.status,
          done: document.getElementById('step-done').dataset.status,
          bodyState: document.body.dataset.state,
        }));

      const progress = await waitUntil(
        async () => {
          const view = await conv.evaluate(() => {
            const state = document.body.dataset.state;
            if (state !== 'decoding' && state !== 'encoding') return null;
            return {
              state,
              title: document.getElementById('status-title').textContent,
              detail: document.getElementById('status-detail').textContent,
              percent: document.getElementById('progress-percent').textContent,
              steps: {
                download: document.getElementById('step-download').dataset.status,
                transcode: document.getElementById('step-transcode').dataset.status,
                done: document.getElementById('step-done').dataset.status,
              },
            };
          });
          return view;
        },
        { timeout: 15000, interval: 20, message: '转换页进入解码/编码中状态' }
      );
      assert.match(progress.title, /解码|编码/);
      assert.equal(progress.steps.download, 'done');
      assert.equal(progress.steps.transcode, 'active');
      const progressScreenshot = evidence('02-converter-progress.png');
      await conv.screenshot({ path: progressScreenshot });

      await waitUntil(
        async () => ['done', 'error', 'fetch-error', 'invalid'].includes((await stepStatuses()).bodyState),
        { timeout: 60000, interval: 100, message: '转换完成或失败终态' }
      );
      const finalState = (await stepStatuses()).bodyState;
      assert.equal(finalState, 'done', `预期 done，实际 ${finalState}`);

      // Preview must load as a real browser <img>.
      await waitUntil(
        () =>
          conv.evaluate(() => {
            const img = document.getElementById('preview');
            return !img.hidden && img.complete && img.naturalWidth > 0;
          }),
        { timeout: 5000, interval: 50, message: 'GIF 预览图加载完成' }
      );

      const ui = await conv.evaluate(() => {
        const img = document.getElementById('preview');
        return {
          bodyState: document.body.dataset.state,
          statusTitle: document.getElementById('status-title').textContent,
          statusDetail: document.getElementById('status-detail').textContent,
          errorHidden: document.getElementById('error-box').hidden,
          warningHidden: document.getElementById('warning-box').hidden,
          steps: {
            download: document.getElementById('step-download').dataset.status,
            transcode: document.getElementById('step-transcode').dataset.status,
            done: document.getElementById('step-done').dataset.status,
          },
          percent: document.getElementById('progress-percent').textContent,
          previewHidden: img.hidden,
          previewSrc: img.src,
          previewNaturalWidth: img.naturalWidth,
          previewNaturalHeight: img.naturalHeight,
          previewComplete: img.complete,
          placeholderHidden: document.getElementById('preview-placeholder').hidden,
          previewTag: document.getElementById('preview-tag').textContent,
          stats: {
            size: document.getElementById('stat-size').textContent,
            frames: document.getElementById('stat-frames').textContent,
            duration: document.getElementById('stat-duration').textContent,
            fps: document.getElementById('stat-fps').textContent,
            bytes: document.getElementById('stat-bytes').textContent,
            loop: document.getElementById('stat-loop').textContent,
          },
          btnAgainDisabled: document.getElementById('btn-again').disabled,
          btnMp4Disabled: document.getElementById('btn-mp4').disabled,
          actionNote: document.getElementById('action-note').textContent,
          sourceUrl: document.getElementById('source-url').textContent,
          title: document.title,
        };
      });
      assert.match(ui.statusTitle, /完成/);
      assert.match(ui.statusTitle, /自动下载/);
      assert.equal(ui.errorHidden, true);
      assert.equal(ui.warningHidden, true);
      assert.deepEqual(ui.steps, { download: 'done', transcode: 'done', done: 'done' });
      assert.equal(ui.percent, '100%');
      assert.equal(ui.previewHidden, false);
      assert.match(ui.previewSrc, /^blob:/);
      assert.equal(ui.previewNaturalWidth, 480);
      assert.equal(ui.previewNaturalHeight, 270);
      assert.equal(ui.previewComplete, true);
      assert.equal(ui.placeholderHidden, true);
      assert.match(ui.previewTag, /真实 GIF/);
      assert.deepEqual(ui.stats, {
        size: '480 × 270',
        frames: '45 帧',
        duration: '3.00 秒',
        fps: '15 fps',
        bytes: ui.stats.bytes,
        loop: '无限循环',
      });
      assert.match(ui.stats.bytes, /^\d+(\.\d+)? (KB|MB)$/);
      assert.equal(ui.btnAgainDisabled, false);
      assert.equal(ui.btnMp4Disabled, false);
      assert.match(ui.actionNote, /已自动下载：x-gif-\d{8}-\d{6}\.gif/);
      assert.equal(ui.sourceUrl, MAIN_MP4);
      assert.match(ui.title, /GIF 已保存/);

      // Auto-triggered download: parse the real file produced by the browser.
      const autoDownload = await autoDownloadPromise;
      assert.equal(await autoDownload.failure(), null, '自动下载不应失败');
      const gifName = autoDownload.suggestedFilename();
      assert.match(gifName, /^x-gif-\d{8}-\d{6}\.gif$/);
      const samplePath = evidence('sample-output.gif');
      await autoDownload.saveAs(samplePath);
      const gifBytes = fs.readFileSync(samplePath);
      sampleGifBytes = gifBytes;
      const gif = parseGif(gifBytes);
      assert.equal(gif.signature, 'GIF89a');
      assert.equal(gif.width, 480);
      assert.equal(gif.height, 270);
      assert.equal(gif.frameCount, 45);
      assert.ok(gif.frameCount > 1, '必须是多帧动画');
      assert.equal(gif.netscape, true, '必须包含 NETSCAPE2.0 循环扩展');
      assert.equal(gif.loop, 0);
      assert.equal(gif.loopForever, true);
      assert.equal(gif.totalDurationSec, 3);
      assert.equal(gif.delaysCs.reduce((a, b) => a + b, 0), 300);
      assert.ok(gif.delaysCs.every((v) => v === 6 || v === 7), '15fps 延迟应为 6/7 厘秒交替');
      assert.equal(gif.localColorTables, 0);
      assert.equal(gif.gctColorCount, 256);
      assert.equal(gif.imageDataMinCodeSize, 8);
      assert.equal(gif.trailer, true);
      assert.ok(gifBytes.length > 100000, `GIF 体积过小：${gifBytes.length}`);

      report.downloads.push({
        kind: 'gif-auto',
        name: gifName,
        bytes: gifBytes.length,
        frames: gif.frameCount,
        savedTo: 'tests/evidence/sample-output.gif',
      });

      // Independent Pillow verification (uses the Python discovered by findPillowPython).
      if (python) {
        const run = spawnSync(
          python.exe,
          [
            path.join(root, 'scripts', 'verify-gif.py'),
            samplePath,
            '--width',
            '480',
            '--height',
            '270',
            '--min-frames',
            '45',
            '--expect-loop',
            '0',
          ],
          { encoding: 'utf8', timeout: 60000 }
        );
        assert.equal(run.status, 0, `Pillow 校验失败：${run.stderr || run.stdout}`);
        const pillow = JSON.parse(run.stdout);
        assert.equal(pillow.ok, true);
        assert.equal(pillow.format, 'GIF');
        assert.equal(pillow.width, 480);
        assert.equal(pillow.height, 270);
        assert.equal(pillow.n_frames, 45);
        assert.equal(pillow.is_animated, true);
        assert.equal(pillow.loop, 0);
        assert.ok(pillow.distinct_frames > 1, 'Pillow 应看到多张不同的画面');
        assert.equal(pillow.total_duration_ms, 3000);
        assert.deepEqual(pillow.frame_durations_ms_unique, [60, 70]);
        fs.writeFileSync(evidence('pillow-report.json'), `${JSON.stringify(pillow, null, 2)}\n`, 'utf8');
        report.pillow = pillow;
        console.log(`  Pillow: ${pillow.n_frames} 帧 / ${pillow.distinct_frames} 张不同画面 / ${pillow.total_duration_ms}ms / loop=${pillow.loop}`);
      } else {
        report.pillow = { skipped: true, reason: '未找到已安装 Pillow 的 Python，已由浏览器 <img> 预览与本脚本块解析验证' };
      }

      const doneScreenshot = evidence('03-converter-done.png');
      await conv.screenshot({ path: doneScreenshot, fullPage: true });

      // "再存一份": second GIF download with a fresh timestamp.
      const againPromise = conv.waitForEvent('download', { timeout: 15000 });
      await conv.locator('#btn-again').click();
      const againDl = await againPromise;
      assert.equal(await againDl.failure(), null);
      const againName = againDl.suggestedFilename();
      assert.match(againName, /^x-gif-\d{8}-\d{6}\.gif$/);
      const againPath = await againDl.path();
      assert.ok(againPath, '应取得「再存一份」下载文件路径');
      const againBytes = fs.readFileSync(againPath);
      assert.equal(againBytes.length, gifBytes.length);
      assert.equal(againBytes.equals(gifBytes), true, '「再存一份」应与首次 GIF 完全一致');
      const afterAgainNote = await conv.locator('#action-note').textContent();
      assert.match(afterAgainNote, /已再次触发下载：x-gif-\d{8}-\d{6}\.gif/);
      report.downloads.push({ kind: 'gif-again', name: againName, bytes: againBytes.length, equalsFirst: true });

      // "下载原 MP4": fallback download equals the original fixture byte-for-byte.
      const mp4Promise = conv.waitForEvent('download', { timeout: 15000 });
      await conv.locator('#btn-mp4').click();
      const mp4Dl = await mp4Promise;
      assert.equal(await mp4Dl.failure(), null);
      const mp4Name = mp4Dl.suggestedFilename();
      assert.match(mp4Name, /^x-video-\d{8}-\d{6}\.mp4$/);
      const mp4Path = await mp4Dl.path();
      assert.ok(mp4Path, '应取得原 MP4 下载文件路径');
      const mp4Bytes = fs.readFileSync(mp4Path);
      assert.equal(mp4Bytes.equals(originalMp4), true, '下载的原 MP4 应与测试夹具逐字节一致');
      const afterMp4Note = await conv.locator('#action-note').textContent();
      assert.match(afterMp4Note, /已触发原 MP4 下载：x-video-\d{8}-\d{6}\.mp4/);
      report.downloads.push({ kind: 'mp4-original', name: mp4Name, bytes: mp4Bytes.length, equalsFixture: true });

      assert.deepEqual(convErrors, [], `主转换页不应有控制台错误：${convErrors.join(' | ')}`);

      const detail = {
        convUrl: parsedConvUrl,
        immediateButton: immediate,
        progressSnapshot: progress,
        ui,
        autoDownload: { name: gifName, bytes: gifBytes.length },
        gif: {
          signature: gif.signature,
          width: gif.width,
          height: gif.height,
          frameCount: gif.frameCount,
          gctColorCount: gif.gctColorCount,
          loop: gif.loop,
          netscape: gif.netscape,
          totalDurationSec: gif.totalDurationSec,
          firstDelaysCs: gif.delaysCs.slice(0, 8),
          localColorTables: gif.localColorTables,
        },
        againDownload: { name: againName, bytes: againBytes.length },
        originalMp4Download: { name: mp4Name, bytes: mp4Bytes.length },
        screenshots: ['tests/evidence/02-converter-progress.png', 'tests/evidence/03-converter-done.png'],
      };
      report.checks.mainFlow = detail;
      console.log(`  GIF: ${gifName} / ${gif.width}×${gif.height} / ${gif.frameCount} 帧 / ${gifBytes.length} bytes / loop=${gif.loop} / delays ${gif.delaysCs.slice(0, 5).join(',')}…`);
      return detail;
    });

    /* ------------------------------------------------------------------ */
    /* 4. Repeated click focuses the existing window (no duplicate window)  */
    /* ------------------------------------------------------------------ */
    await step('重复点击「存 GIF」：聚焦已有转换窗口，不再开第二个窗口', async () => {
      assert.ok(mainPopup && !mainPopup.isClosed(), '主转换窗口应仍打开');
      const firstButton = xPage.locator('button.xgs-save').first();
      await waitUntil(() => firstButton.evaluate((el) => !el.disabled && el.textContent.includes('存 GIF')), {
        timeout: 5000,
        interval: 80,
        message: '主按钮冷却结束',
      });
      const pagesBefore = context.pages().length;
      const popupUrlBefore = mainPopup.url();
      await firstButton.click();
      const secondImmediate = await firstButton.evaluate((el) => ({ disabled: el.disabled, state: el.dataset.state, text: el.textContent.replace(/\s+/g, ' ').trim() }));
      assert.ok(['busy', 'opened'].includes(secondImmediate.state));
      assert.equal(secondImmediate.disabled, true);

      const focusedToast = await waitUntil(
        () =>
          xPage.evaluate(() => {
            const host = document.querySelector('[data-xgs-gif-toast]');
            const el = host?.shadowRoot?.querySelector('.xgs-toast');
            if (!el || el.dataset.show !== 'true') return null;
            const text = el.textContent || '';
            return text.includes('已切换到之前的窗口') ? text : null;
          }),
        { timeout: 6000, interval: 50, message: '出现「已切换到之前的窗口」提示' }
      );
      await sleep(700);
      assert.equal(context.pages().length, pagesBefore, '重复点击不应创建新页面/新窗口');
      assert.equal(mainPopup.isClosed(), false, '已有转换窗口应保持打开');
      assert.equal(mainPopup.url(), popupUrlBefore);

      await mainPopup.close();
      mainPopup = null;
      await sleep(250);
      return { pagesBefore, pagesAfter: pagesBefore, focusedToast };
    });

    /* ------------------------------------------------------------------ */
    /* 4b. SPA route switch: pushState + timeline DOM replacement          */
    /* ------------------------------------------------------------------ */
    await step('SPA 路由切换：pushState 并替换时间线 DOM 后，旧按钮清理、新视频注入新按钮', async () => {
      assert.ok(xPage && !xPage.isClosed(), 'X 主页应仍打开');
      const before = await xPage.evaluate(() => ({
        pathname: location.pathname,
        hosts: document.querySelectorAll('[data-xgs-gif-host]').length,
        buttons: document.querySelectorAll('[data-xgs-gif-host]').length,
      }));
      assert.equal(before.hosts, 2);

      await xPage.evaluate(() => {
        history.pushState({}, '', '/spa-route-switch');
        document.getElementById('timeline').innerHTML = `
          <article class="tweet" data-testid="tweet" role="article" id="spa-tweet">
            <div class="avatar avatar-a" aria-hidden="true">新</div>
            <div class="tweet-body">
              <div class="tweet-head"><div><span class="name">SPA 切换测试员</span><span class="handle">@spa_fixture · 刚刚</span></div><span class="more" aria-hidden="true">···</span></div>
              <p class="tweet-text">模拟 X 单页应用切换：history.pushState 后时间线 DOM 被整段替换，新视频应重新出现「存 GIF」按钮，旧按钮不残留。</p>
              <div class="media-frame" data-testid="tweetPhoto">
                <div class="video-shell" data-testid="videoPlayer">
                  <div class="video-component" data-testid="videoComponent">
                    <video id="spa-video" src="https://video.twimg.com/tweet_video/multi_a.mp4" muted loop playsinline preload="metadata"></video>
                  </div>
                </div>
              </div>
            </div>
          </article>`;
        window.scrollTo(0, 0);
      });

      await waitUntil(
        () => xPage.evaluate(() => document.querySelectorAll('[data-xgs-gif-host]').length === 1),
        { timeout: 6000, interval: 50, message: 'SPA 切换后只剩新视频的 1 个按钮' }
      );
      const afterSwitch = await xPage.evaluate(() => {
        const hosts = Array.from(document.querySelectorAll('[data-xgs-gif-host]'));
        const buttons = hosts.map((host) => host.shadowRoot?.querySelector('button.xgs-save')).filter(Boolean);
        const host = hosts[0];
        return {
          pathname: location.pathname,
          hosts: hosts.length,
          buttons: buttons.length,
          parentTag: host?.parentElement?.getAttribute('data-testid'),
          videoId: host?.closest('[data-testid="videoPlayer"]')?.querySelector('video')?.id,
          oldTweetGone: !document.getElementById('tweet-main'),
          ariaLabel: buttons[0]?.getAttribute('aria-label'),
          text: buttons[0]?.textContent.replace(/\s+/g, ' ').trim(),
        };
      });
      assert.equal(afterSwitch.pathname, '/spa-route-switch');
      assert.equal(afterSwitch.hosts, 1, '旧推文的按钮必须被清理');
      assert.equal(afterSwitch.buttons, 1);
      assert.equal(afterSwitch.parentTag, 'videoPlayer');
      assert.equal(afterSwitch.videoId, 'spa-video');
      assert.equal(afterSwitch.oldTweetGone, true);
      assert.equal(afterSwitch.ariaLabel, '保存这条推文里的动图为 GIF');
      assert.ok(afterSwitch.text.includes('存 GIF'));

      // Navigate to a route with no videos: every overlay must be removed.
      await xPage.evaluate(() => {
        history.pushState({}, '', '/spa-empty');
        document.getElementById('timeline').innerHTML = '<section style="padding:24px;color:#71767b;font-size:15px">这个页面没有视频。</section>';
      });
      await waitUntil(
        () => xPage.evaluate(() => document.querySelectorAll('[data-xgs-gif-host]').length === 0),
        { timeout: 6000, interval: 50, message: '无视频路由清理全部按钮' }
      );
      assert.equal(await xPage.locator('button.xgs-save').count(), 0);
      await xPage.close();
      xPage = null;
      return { before, afterSwitch, emptyRouteHosts: 0 };
    });

    /* ------------------------------------------------------------------ */
    /* 5. Multi-video tweet + quote/other mapping                          */
    /* ------------------------------------------------------------------ */
    await step('同一推文多段媒体 + <source> 子元素：每个按钮对应自己那段视频', async () => {
      const multiPage = await context.newPage();
      multiPage.on('pageerror', (error) => fixtureErrors.push(`multi:${error.message}`));
      await multiPage.setViewportSize({ width: 1180, height: 900 });
      await multiPage.goto('https://x.com/multi', { waitUntil: 'domcontentloaded' });
      await waitUntil(() => multiPage.evaluate(() => document.querySelectorAll('[data-xgs-gif-host]').length === 3), {
        timeout: 8000,
        interval: 60,
        message: '多段媒体页注入 3 个按钮',
      });
      assert.equal(await multiPage.locator('button.xgs-save').count(), 3);

      const placement = await multiPage.evaluate(() =>
        Array.from(document.querySelectorAll('[data-xgs-gif-host]')).map((host) => ({
          parentTag: host.parentElement?.getAttribute('data-testid'),
          videoId: host.closest('[data-testid="videoPlayer"]')?.querySelector('video')?.id,
        }))
      );
      assert.deepEqual(placement, [
        { parentTag: 'videoPlayer', videoId: 'video-a' },
        { parentTag: 'videoPlayer', videoId: 'video-b' },
        { parentTag: 'videoPlayer', videoId: 'video-c' },
      ]);

      await multiPage.mouse.move(5, 5);
      await multiPage.screenshot({ path: evidence('01b-x-multi-buttons.png'), fullPage: true });

      const expectedTargets = [
        'https://video.twimg.com/tweet_video/multi_a.mp4',
        'https://video.twimg.com/tweet_video/multi_b.mp4',
        'https://video.twimg.com/ext_tw_video/source_tag/456/pu/vid/480x270/multi_c.mp4?tag=9',
      ];
      const openedTargets = [];
      for (let i = 0; i < 3; i += 1) {
        const button = multiPage.locator('[data-testid="videoPlayer"]').nth(i).locator('button.xgs-save');
        await waitUntil(() => button.evaluate((el) => !el.disabled), { timeout: 5000, interval: 60, message: `第 ${i + 1} 个按钮可用` });
        const popupPromise = context.waitForEvent('page', { timeout: 15000 });
        await button.click();
        const popup = await popupPromise;
        const popupUrl = await waitForExtensionPageUrl(popup);
        const { target } = parseConverterUrl(popupUrl);
        openedTargets.push(target);
        await popup.close();
        await sleep(150);
      }
      assert.deepEqual(openedTargets, expectedTargets);
      await multiPage.close();
      return { placement, openedTargets, screenshot: 'tests/evidence/01b-x-multi-buttons.png' };
    });

    /* ------------------------------------------------------------------ */
    /* 6. twitter.com domain                                               */
    /* ------------------------------------------------------------------ */
    await step('twitter.com 域名：content script 同样注入按钮', async () => {
      const twPage = await context.newPage();
      await twPage.setViewportSize({ width: 1180, height: 900 });
      await twPage.goto('https://twitter.com/home', { waitUntil: 'domcontentloaded' });
      await waitUntil(() => twPage.evaluate(() => document.querySelectorAll('[data-xgs-gif-host]').length >= 1), {
        timeout: 8000,
        interval: 60,
        message: 'twitter.com 注入「存 GIF」按钮',
      });
      const buttonsSeen = await twPage.locator('button.xgs-save').count();
      assert.ok(buttonsSeen >= 1);
      await twPage.close();
      return { domain: 'twitter.com', buttonsSeen };
    });

    /* ------------------------------------------------------------------ */
    /* 7. blob:/MSE video -> in-page realtime capture -> real GIF download  */
    /* ------------------------------------------------------------------ */
    await step('blob: 视频（无资源时间线）：内容脚本实时截帧转 GIF 并自动下载', async () => {
      const blobPage = await context.newPage();
      const blobConsoleErrors = [];
      blobPage.on('pageerror', (error) => fixtureErrors.push(`blob:${error.message}`));
      blobPage.on('console', (message) => {
        if (message.type() === 'error') blobConsoleErrors.push(message.text());
      });
      await blobPage.setViewportSize({ width: 1000, height: 760 });
      await blobPage.goto('https://x.com/blob', { waitUntil: 'domcontentloaded' });
      await waitUntil(
        () =>
          blobPage.evaluate(() => {
            const state = document.documentElement.dataset.blobState || '';
            return state === 'ready' || state.startsWith('error:');
          }),
        { timeout: 10000, interval: 60, message: 'blob 视频页面加载完成或报错' }
      );
      const beforeClick = await blobPage.evaluate(() => {
        const video = document.getElementById('blob-video');
        return {
          blobState: document.documentElement.dataset.blobState,
          src: video.currentSrc || video.src,
          preloadAttr: video.getAttribute('preload'),
          readyState: video.readyState,
          duration: video.duration,
          videoWidth: video.videoWidth,
          videoHeight: video.videoHeight,
          paused: video.paused,
          muted: video.muted,
          loop: video.loop,
          currentTime: video.currentTime,
          hosts: document.querySelectorAll('[data-xgs-gif-host]').length,
          twimgResources: performance
            .getEntriesByType('resource')
            .map((entry) => entry.name)
            .filter((name) => name.includes('video.twimg.com')),
        };
      });
      assert.equal(beforeClick.blobState, 'ready', `blob 夹具加载失败：${beforeClick.blobState}`);
      assert.ok(beforeClick.src.startsWith('blob:'), 'video.src 应为 blob: URL');
      assert.equal(beforeClick.preloadAttr, 'none');
      assert.equal(beforeClick.paused, true);
      assert.equal(beforeClick.muted, false);
      assert.equal(beforeClick.loop, false);
      assert.ok(Math.abs(beforeClick.currentTime - 0.4) < 0.1, `夹具应从 0.4 秒开始，实际 ${beforeClick.currentTime}`);
      assert.ok(Number.isFinite(beforeClick.duration) && beforeClick.duration > 2.5 && beforeClick.duration < 3.5);
      assert.equal(beforeClick.videoWidth, 640);
      assert.equal(beforeClick.videoHeight, 360);
      assert.equal(beforeClick.hosts, 1);
      assert.deepEqual(beforeClick.twimgResources, [], '真实 X 风格夹具不应保留性能时间线资源');

      const blobButton = blobPage.locator('button.xgs-save').first();
      await waitUntil(() => blobButton.evaluate((el) => !el.disabled), { timeout: 5000, interval: 60, message: 'blob 按钮可用' });
      const pagesBefore = context.pages().length;
      const twimgBefore = twimgRequests.length;
      const downloadPromise = blobPage.waitForEvent('download', { timeout: 30000 });
      await blobButton.click();

      const immediate = await blobButton.evaluate((el) => ({
        disabled: el.disabled,
        state: el.dataset.state,
        ariaBusy: el.getAttribute('aria-busy'),
        ariaLabel: el.getAttribute('aria-label'),
        text: el.textContent.replace(/\s+/g, ' ').trim(),
      }));
      assert.equal(immediate.disabled, true);
      assert.equal(immediate.state, 'capturing');
      assert.equal(immediate.ariaBusy, 'true');
      assert.match(immediate.ariaLabel, /录制/);
      assert.ok(!immediate.text.includes('存 GIF'), `录制中按钮不应仍是原文案，实际「${immediate.text}」`);

      const progress = await waitUntil(
        () =>
          blobPage.evaluate(() => {
            const host = document.querySelector('[data-xgs-gif-host]');
            const btn = host?.shadowRoot?.querySelector('button.xgs-save');
            const label = btn?.querySelector('.xgs-label')?.textContent || '';
            const toastHost = document.querySelector('[data-xgs-gif-toast]');
            const toast = toastHost?.shadowRoot?.querySelector('.xgs-toast');
            if (!btn || !/录制中|转 GIF/.test(label)) return null;
            return {
              label,
              disabled: btn.disabled,
              state: btn.dataset.state,
              toastShow: toast?.dataset.show === 'true',
              toastKind: toast?.dataset.kind || '',
              toastText: toast?.textContent || '',
            };
          }),
        { timeout: 5000, interval: 25, message: '按钮进入录制中/转 GIF 进度状态' }
      );
      assert.equal(progress.disabled, true);
      assert.equal(progress.state, 'capturing');
      assert.equal(progress.toastKind, 'info');
      assert.match(progress.toastText, /录制视频画面转 GIF/);
      assert.match(progress.toastText, /前台/);
      await blobPage.screenshot({ path: evidence('09-x-capture-progress.png') });

      // The real browser download event must fire from the content script's Blob URL + <a download>.
      const captureDownload = await downloadPromise;
      assert.equal(await captureDownload.failure(), null, '截帧 GIF 下载不应失败');
      const gifName = captureDownload.suggestedFilename();
      assert.match(gifName, /^x-gif-\d{8}-\d{6}\.gif$/);
      const capturePath = evidence('capture-output.gif');
      await captureDownload.saveAs(capturePath);
      const gifBytes = fs.readFileSync(capturePath);
      const gif = parseGif(gifBytes);

      const expectedFrames = Math.max(
        1,
        Math.round(Math.min(beforeClick.duration, 15) * 15)
      );
      assert.equal(gif.signature, 'GIF89a');
      assert.equal(gif.width, 480);
      assert.equal(gif.height, 270);
      assert.equal(gif.height % 2, 0, '输出高度必须为偶数');
      assert.ok(expectedFrames >= 40 && expectedFrames <= 50, `夹具时长预期约 45 帧，实际预期 ${expectedFrames}`);
      assert.equal(gif.frameCount, expectedFrames);
      assert.ok(gif.frameCount > 1, '必须是多帧动画');
      assert.equal(gif.netscape, true, '必须包含 NETSCAPE2.0 循环扩展');
      assert.equal(gif.loop, 0);
      assert.equal(gif.loopForever, true);
      assert.ok(gif.delaysCs.every((v) => v === 6 || v === 7), '15fps 延迟应为 6/7 厘秒交替');
      const expectedDelayCs = Math.round((expectedFrames * 100) / 15);
      assert.equal(gif.delaysCs.reduce((a, b) => a + b, 0), expectedDelayCs);
      assert.equal(gif.localColorTables, 0);
      assert.ok(gif.gctColorCount >= 2 && gif.gctColorCount <= 256);
      assert.equal(gif.trailer, true);
      assert.ok(gifBytes.length > 50000, `截帧 GIF 体积过小：${gifBytes.length}`);

      const done = await waitUntil(
        () =>
          blobPage.evaluate(() => {
            const host = document.querySelector('[data-xgs-gif-host]');
            const btn = host?.shadowRoot?.querySelector('button.xgs-save');
            const label = btn?.querySelector('.xgs-label')?.textContent || '';
            const toastHost = document.querySelector('[data-xgs-gif-toast]');
            const toast = toastHost?.shadowRoot?.querySelector('.xgs-toast');
            if (!btn || btn.disabled || !toast) return null;
            if (toast.dataset.show !== 'true' || !toast.textContent.includes('已保存 GIF')) return null;
            return {
              buttonState: btn.dataset.state,
              disabled: btn.disabled,
              ariaBusy: btn.getAttribute('aria-busy'),
              ariaLabel: btn.getAttribute('aria-label'),
              label,
              toastKind: toast.dataset.kind,
              toastText: toast.textContent,
              role: toast.getAttribute('role'),
              ariaLive: toast.getAttribute('aria-live'),
            };
          }),
        { timeout: 15000, interval: 50, message: '截帧完成并出现成功 toast、按钮恢复可用' }
      );
      assert.equal(done.buttonState, 'idle');
      assert.equal(done.disabled, false);
      assert.equal(done.ariaBusy, null);
      assert.equal(done.ariaLabel, '保存这条推文里的动图为 GIF');
      assert.equal(done.label, '存 GIF');
      assert.equal(done.toastKind, 'info');
      assert.equal(done.role, 'status');
      assert.equal(done.ariaLive, 'polite');
      assert.match(done.toastText, /已保存 GIF/);
      assert.match(done.toastText, /480×270/);
      assert.match(done.toastText, new RegExp(`${expectedFrames} 帧`));
      assert.match(done.toastText, /\d+\.\d{2} 秒/);
      assert.match(done.toastText, /(KB|MB)/);
      assert.match(done.toastText, new RegExp(gifName.replace('.', '\\.')));
      assert.match(done.toastText, /(流媒体|blob).*原 MP4/);

      const restored = await waitUntil(
        () =>
          blobPage.evaluate((expectedTime) => {
            const video = document.getElementById('blob-video');
            if (!video.paused || video.muted || Math.abs(video.currentTime - expectedTime) > 0.2) return null;
            return {
              paused: video.paused,
              muted: video.muted,
              loop: video.loop,
              currentTime: video.currentTime,
              readyState: video.readyState,
            };
          }, beforeClick.currentTime),
        { timeout: 3000, interval: 50, message: '录制后恢复视频暂停/静音/播放位置' }
      );
      assert.equal(restored.paused, true);
      assert.equal(restored.muted, false);
      assert.equal(restored.loop, false);
      assert.ok(Math.abs(restored.currentTime - beforeClick.currentTime) <= 0.2);
      assert.ok(restored.readyState >= 2);

      assert.equal(context.pages().length, pagesBefore, '截帧路径不应打开转换窗口或新页面');
      assert.equal(twimgRequests.length, twimgBefore, '截帧路径不应再发起 video.twimg.com 请求');
      assert.deepEqual(blobConsoleErrors, [], `截帧页面不应有控制台错误：${blobConsoleErrors.join(' | ')}`);

      await blobPage.screenshot({ path: evidence('10-x-capture-done.png') });

      let pillowCapture = null;
      if (python) {
        const run = spawnSync(
          python.exe,
          [
            path.join(root, 'scripts', 'verify-gif.py'),
            capturePath,
            '--width',
            '480',
            '--height',
            '270',
            '--min-frames',
            String(expectedFrames),
            '--expect-loop',
            '0',
          ],
          { encoding: 'utf8', timeout: 60000 }
        );
        assert.equal(run.status, 0, `截帧 GIF Pillow 校验失败：${run.stderr || run.stdout}`);
        pillowCapture = JSON.parse(run.stdout);
        assert.equal(pillowCapture.ok, true);
        assert.equal(pillowCapture.format, 'GIF');
        assert.equal(pillowCapture.width, 480);
        assert.equal(pillowCapture.height, 270);
        assert.equal(pillowCapture.n_frames, expectedFrames);
        assert.equal(pillowCapture.is_animated, true);
        assert.equal(pillowCapture.loop, 0);
        assert.ok(pillowCapture.distinct_frames > 1, 'Pillow 应看到多张不同的画面');
        assert.equal(pillowCapture.total_duration_ms, expectedDelayCs * 10);
        assert.ok(
          pillowCapture.frame_durations_ms_unique.every((v) => v === 60 || v === 70),
          `截帧 GIF 帧时长应仅含 60/70ms，实际 ${pillowCapture.frame_durations_ms_unique}`
        );
        fs.writeFileSync(evidence('pillow-capture-report.json'), `${JSON.stringify(pillowCapture, null, 2)}\n`, 'utf8');
        report.pillowCapture = pillowCapture;
        console.log(
          `  截帧 GIF：${gifName} / ${gif.width}×${gif.height} / ${gif.frameCount} 帧 / ${gifBytes.length} bytes / Pillow ${pillowCapture.distinct_frames} 张不同画面 / ${pillowCapture.total_duration_ms}ms`
        );
      } else {
        report.pillowCapture = { skipped: true, reason: '未找到已安装 Pillow 的 Python，已由 Node GIF 块解析校验' };
      }

      report.downloads.push({
        kind: 'gif-capture-blob',
        name: gifName,
        bytes: gifBytes.length,
        frames: gif.frameCount,
        savedTo: 'tests/evidence/capture-output.gif',
      });
      report.checks.blobCapture = {
        beforeClick,
        immediateButton: immediate,
        progress,
        done,
        restored,
        download: { name: gifName, bytes: gifBytes.length, savedTo: 'tests/evidence/capture-output.gif' },
        gif: {
          signature: gif.signature,
          width: gif.width,
          height: gif.height,
          frameCount: gif.frameCount,
          gctColorCount: gif.gctColorCount,
          loop: gif.loop,
          netscape: gif.netscape,
          totalDurationSec: gif.totalDurationSec,
          firstDelaysCs: gif.delaysCs.slice(0, 8),
          localColorTables: gif.localColorTables,
        },
        pillow: pillowCapture,
        noNewPages: true,
        noNewTwimgRequests: true,
        screenshots: ['tests/evidence/09-x-capture-progress.png', 'tests/evidence/10-x-capture-done.png'],
      };
      await blobPage.close();
      return report.checks.blobCapture;
    });

    /* ------------------------------------------------------------------ */
    /* 8. No source -> inline Chinese toast, no window                    */
    /* ------------------------------------------------------------------ */
    await step('无法加载画面的 blob 视频：辅助播放失败后出现中文错误 toast，不开窗口、不卡住按钮', async () => {
      const nsPage = await context.newPage();
      nsPage.on('pageerror', (error) => fixtureErrors.push(`no-source:${error.message}`));
      await nsPage.setViewportSize({ width: 1180, height: 780 });
      await nsPage.goto('https://x.com/no-source', { waitUntil: 'domcontentloaded' });
      await waitUntil(() => nsPage.evaluate(() => document.querySelectorAll('[data-xgs-gif-host]').length === 1), {
        timeout: 8000,
        interval: 60,
        message: 'no-source 页注入按钮',
      });
      const pagesBefore = context.pages().length;
      const nsButton = nsPage.locator('button.xgs-save').first();
      await nsButton.click();
      const toast = await waitUntil(
        () =>
          nsPage.evaluate(() => {
            const host = document.querySelector('[data-xgs-gif-toast]');
            const el = host?.shadowRoot?.querySelector('.xgs-toast');
            if (!el || el.dataset.show !== 'true') return null;
            return { text: el.textContent, kind: el.dataset.kind, role: el.getAttribute('role'), ariaLive: el.getAttribute('aria-live') };
          }),
        { timeout: 5000, interval: 50, message: '找不到源时出现中文 toast' }
      );
      assert.equal(toast.kind, 'error');
      assert.equal(toast.role, 'status');
      assert.equal(toast.ariaLive, 'polite');
      assert.match(toast.text, /视频源/);
      assert.match(toast.text, /播放/);
      assert.match(toast.text, /存 GIF/);
      await sleep(400);
      assert.equal(context.pages().length, pagesBefore, '找不到源时不应打开转换窗口');
      const buttonAfter = await nsButton.evaluate((el) => ({
        disabled: el.disabled,
        state: el.dataset.state,
        label: el.textContent.replace(/\s+/g, ' ').trim(),
        ariaLabel: el.getAttribute('aria-label'),
      }));
      assert.equal(buttonAfter.disabled, false, '提示后按钮应恢复可用');
      assert.equal(buttonAfter.state, 'idle');
      assert.ok(buttonAfter.label.includes('存 GIF'));
      assert.equal(buttonAfter.ariaLabel, '保存这条推文里的动图为 GIF');
      const screenshot = evidence('06-x-no-source-toast.png');
      await nsPage.screenshot({ path: screenshot });
      await nsPage.close();
      return { toast, buttonAfter, screenshot: 'tests/evidence/06-x-no-source-toast.png' };
    });

    /* ------------------------------------------------------------------ */
    /* 9. Invalid URL / illegal host rejected with Chinese error           */
    /* ------------------------------------------------------------------ */
    await step('非法 URL / host 被拒绝并显示中文错误（evil.example、http、仿冒域名、缺参数）', async () => {
      const invPage = await context.newPage();
      let invalidDownloads = 0;
      invPage.on('download', () => {
        invalidDownloads += 1;
      });
      await invPage.setViewportSize({ width: 600, height: 900 });

      async function checkInvalid(pageUrl, detailPattern, label) {
        const before = twimgRequests.length + unexpectedRequests.length;
        await invPage.goto(pageUrl, { waitUntil: 'domcontentloaded' });
        await waitUntil(
          () => invPage.evaluate(() => ['invalid', 'fetch-error', 'error', 'done'].includes(document.body.dataset.state)),
          { timeout: 5000, interval: 50, message: `${label} 进入终态` }
        );
        const view = await invPage.evaluate(() => ({
          state: document.body.dataset.state,
          errorHidden: document.getElementById('error-box').hidden,
          errorTitle: document.getElementById('error-title').textContent,
          errorDetail: document.getElementById('error-detail').textContent,
          statusTitle: document.getElementById('status-title').textContent,
          statusDetail: document.getElementById('status-detail').textContent,
          percent: document.getElementById('progress-percent').textContent,
          btnAgainDisabled: document.getElementById('btn-again').disabled,
          btnMp4Disabled: document.getElementById('btn-mp4').disabled,
          previewHidden: document.getElementById('preview').hidden,
          placeholderHidden: document.getElementById('preview-placeholder').hidden,
          title: document.title,
        }));
        assert.equal(view.state, 'invalid');
        assert.equal(view.errorHidden, false);
        assert.equal(view.errorTitle, '链接无效');
        assert.match(view.errorDetail, detailPattern, `${label} 应显示中文原因`);
        assert.match(view.errorDetail, /[\u4e00-\u9fff]/);
        assert.match(view.statusTitle, /链接无效/);
        assert.equal(view.percent, '0%');
        assert.equal(view.btnAgainDisabled, true);
        assert.equal(view.btnMp4Disabled, true);
        assert.equal(view.previewHidden, true);
        assert.equal(view.placeholderHidden, false);
        const after = twimgRequests.length + unexpectedRequests.length;
        assert.equal(after, before, `${label} 不应发起任何网络请求`);
        assert.equal(invalidDownloads, 0);
        return view;
      }

      const invalidHost = await checkInvalid(
        `chrome-extension://${extensionId}/converter.html?url=${encodeURIComponent('https://evil.example/cat.mp4')}`,
        /只支持 https:\/\/video\.twimg\.com\//,
        '非法 host'
      );
      await invPage.screenshot({ path: evidence('04-converter-invalid-url.png'), fullPage: true });
      const httpScheme = await checkInvalid(
        `chrome-extension://${extensionId}/converter.html?url=${encodeURIComponent('http://video.twimg.com/tweet_video/x.mp4')}`,
        /只支持 https:\/\/video\.twimg\.com\//,
        'http 协议'
      );
      const lookalikeHost = await checkInvalid(
        `chrome-extension://${extensionId}/converter.html?url=${encodeURIComponent('https://video.twimg.com.evil.example/x.mp4')}`,
        /只支持 https:\/\/video\.twimg\.com\//,
        '仿冒域名'
      );
      const nonMp4 = await checkInvalid(
        `chrome-extension://${extensionId}/converter.html?url=${encodeURIComponent('https://video.twimg.com/tweet_video/x.m3u8')}`,
        /只支持 https:\/\/video\.twimg\.com\//,
        '非 MP4'
      );
      const missingParam = await checkInvalid(`chrome-extension://${extensionId}/converter.html`, /缺少视频地址/, '缺少 url 参数');
      assert.match(missingParam.statusDetail, /缺少 url 参数/);
      await invPage.close();
      return {
        invalidHost: { state: invalidHost.state, error: `${invalidHost.errorTitle}：${invalidHost.errorDetail}` },
        httpScheme: httpScheme.errorDetail,
        lookalikeHost: lookalikeHost.errorDetail,
        nonMp4: nonMp4.errorDetail,
        missingParam: `${missingParam.errorTitle}：${missingParam.errorDetail}`,
        networkRequestsAdded: 0,
        downloads: 0,
        screenshot: 'tests/evidence/04-converter-invalid-url.png',
      };
    });

    /* ------------------------------------------------------------------ */
    /* 10. Transcode failure keeps original MP4 fallback                   */
    /* ------------------------------------------------------------------ */
    await step('转码失败（损坏 MP4）：显示可读中文错误，「下载原 MP4」兜底仍可用', async () => {
      const badPage = await context.newPage();
      badPage.on('pageerror', (error) => fixtureErrors.push(`corrupt-pageerror:${error.message}`));
      let badAutoDownloads = 0;
      const badDownloadNames = [];
      badPage.on('download', (download) => {
        badAutoDownloads += 1;
        badDownloadNames.push(download.suggestedFilename());
      });
      await badPage.setViewportSize({ width: 600, height: 900 });
      await badPage.goto(
        `chrome-extension://${extensionId}/converter.html?url=${encodeURIComponent('https://video.twimg.com/tweet_video/corrupt.mp4')}`,
        { waitUntil: 'domcontentloaded' }
      );
      const failed = await waitUntil(
        () =>
          badPage.evaluate(() => {
            const state = document.body.dataset.state;
            if (!['error', 'fetch-error', 'done'].includes(state)) return null;
            return {
              state,
              statusTitle: document.getElementById('status-title').textContent,
              errorTitle: document.getElementById('error-title').textContent,
              errorDetail: document.getElementById('error-detail').textContent,
              errorHidden: document.getElementById('error-box').hidden,
              mp4Disabled: document.getElementById('btn-mp4').disabled,
              againDisabled: document.getElementById('btn-again').disabled,
              steps: {
                download: document.getElementById('step-download').dataset.status,
                transcode: document.getElementById('step-transcode').dataset.status,
                done: document.getElementById('step-done').dataset.status,
              },
              previewHidden: document.getElementById('preview').hidden,
              previewTag: document.getElementById('preview-tag').textContent,
              warningHidden: document.getElementById('warning-box').hidden,
              actionNote: document.getElementById('action-note').textContent,
            };
          }),
        { timeout: 30000, interval: 100, message: '损坏 MP4 进入转码失败状态' }
      );
      assert.equal(failed.state, 'error');
      assert.equal(failed.errorHidden, false);
      assert.equal(failed.errorTitle, '转换失败');
      assert.match(failed.errorDetail, /读取 MP4 失败/);
      assert.match(failed.errorDetail, /损坏/);
      assert.match(failed.errorDetail, /下载原 MP4/);
      assert.match(failed.statusTitle, /仍可下载原 MP4/);
      assert.deepEqual(failed.steps, { download: 'done', transcode: 'error', done: 'pending' });
      assert.equal(failed.mp4Disabled, false, '兜底「下载原 MP4」必须可用');
      assert.equal(failed.againDisabled, true);
      assert.equal(failed.previewHidden, true);
      assert.equal(failed.previewTag, '转换失败');
      assert.equal(failed.warningHidden, true);
      assert.match(failed.actionNote, /兜底/);
      await sleep(350);
      assert.equal(badAutoDownloads, 0, '转码失败时不应自动下载 GIF');

      const screenshot = evidence('05-converter-failed-fallback.png');
      await badPage.screenshot({ path: screenshot, fullPage: true });

      const mp4Promise = badPage.waitForEvent('download', { timeout: 15000 });
      await badPage.locator('#btn-mp4').click();
      const mp4Dl = await mp4Promise;
      assert.equal(await mp4Dl.failure(), null);
      const name = mp4Dl.suggestedFilename();
      assert.match(name, /^x-video-\d{8}-\d{6}\.mp4$/);
      const filePath = await mp4Dl.path();
      assert.ok(filePath);
      const bytes = fs.readFileSync(filePath);
      assert.equal(bytes.equals(corruptBytes), true, '兜底原 MP4 应与已下载的源字节一致');
      const note = await badPage.locator('#action-note').textContent();
      assert.match(note, /已触发原 MP4 下载/);
      report.downloads.push({ kind: 'mp4-fallback-after-transcode-error', name, bytes: bytes.length, equalsDownloadedSource: true });
      await badPage.close();
      return { failed, fallbackDownload: { name, bytes: bytes.length }, screenshot: 'tests/evidence/05-converter-failed-fallback.png' };
    });

    /* ------------------------------------------------------------------ */
    /* 11. 16s source is trimmed to 15s / 225 frames with warning          */
    /* ------------------------------------------------------------------ */
    await step('超长视频 16 秒：只截取前 15 秒（225 帧 / 15.00 秒）并显示截取提示', async () => {
      const longPage = await context.newPage();
      longPage.on('pageerror', (error) => fixtureErrors.push(`long-pageerror:${error.message}`));
      const longDownloadPromise = longPage.waitForEvent('download', { timeout: 60000 });
      await longPage.setViewportSize({ width: 600, height: 900 });
      await longPage.goto(
        `chrome-extension://${extensionId}/converter.html?url=${encodeURIComponent('https://video.twimg.com/tweet_video/long_16s.mp4')}`,
        { waitUntil: 'domcontentloaded' }
      );
      const ended = await waitUntil(
        () =>
          longPage.evaluate(() => {
            const state = document.body.dataset.state;
            if (!['done', 'error', 'fetch-error'].includes(state)) return null;
            return {
              state,
              statusTitle: document.getElementById('status-title').textContent,
              warningVisible: !document.getElementById('warning-box').hidden,
              warningTitle: document.querySelector('#warning-box strong')?.textContent,
              warningDetail: document.getElementById('warning-detail').textContent,
              stats: {
                size: document.getElementById('stat-size').textContent,
                frames: document.getElementById('stat-frames').textContent,
                duration: document.getElementById('stat-duration').textContent,
                fps: document.getElementById('stat-fps').textContent,
                loop: document.getElementById('stat-loop').textContent,
              },
              errorHidden: document.getElementById('error-box').hidden,
            };
          }),
        { timeout: 60000, interval: 100, message: '16 秒视频转换完成' }
      );
      assert.equal(ended.state, 'done');
      assert.equal(ended.errorHidden, true);
      assert.equal(ended.warningVisible, true);
      assert.match(ended.warningTitle, /已截取前 15 秒/);
      assert.match(ended.warningDetail, /16\.00 秒/);
      assert.match(ended.warningDetail, /前 15 秒/);
      assert.deepEqual(ended.stats, {
        size: '480 × 270',
        frames: '225 帧',
        duration: '15.00 秒',
        fps: '15 fps',
        loop: '无限循环',
      });

      const download = await longDownloadPromise;
      assert.equal(await download.failure(), null);
      const name = download.suggestedFilename();
      assert.match(name, /^x-gif-\d{8}-\d{6}\.gif$/);
      const filePath = await download.path();
      assert.ok(filePath);
      const bytes = fs.readFileSync(filePath);
      const gif = parseGif(bytes);
      assert.equal(gif.width, 480);
      assert.equal(gif.height, 270);
      assert.equal(gif.frameCount, 225);
      assert.equal(gif.totalDurationSec, 15);
      assert.equal(gif.netscape, true);
      assert.equal(gif.loop, 0);
      assert.ok(gif.delaysCs.every((v) => v === 6 || v === 7));

      await waitUntil(
        () =>
          longPage.evaluate(() => {
            const img = document.getElementById('preview');
            return !img.hidden && img.complete && img.naturalWidth === 480 && img.naturalHeight === 270;
          }),
        { timeout: 5000, interval: 50, message: '16 秒视频的 GIF 预览加载' }
      );
      const screenshot = evidence('08-converter-truncated-15s.png');
      await longPage.screenshot({ path: screenshot, fullPage: true });
      report.downloads.push({ kind: 'gif-15s-cap', name, bytes: bytes.length, frames: 225, durationSec: 15, warningShown: true });
      await longPage.close();
      return {
        warning: `${ended.warningTitle}：${ended.warningDetail}`,
        stats: ended.stats,
        gif: { name, width: gif.width, height: gif.height, frameCount: gif.frameCount, totalDurationSec: gif.totalDurationSec, bytes: bytes.length, loop: gif.loop, netscape: gif.netscape },
        screenshot: 'tests/evidence/08-converter-truncated-15s.png',
      };
    });

    /* ------------------------------------------------------------------ */
    /* 12. Global hygiene                                                  */
    /* ------------------------------------------------------------------ */
    await step('全局检查：无外部网络请求、无夹具页面脚本错误、请求均落在允许域', async () => {
      await sleep(300);
      assert.deepEqual(unexpectedRequests, [], `出现了未拦截的外部请求：${unexpectedRequests.join(', ')}`);
      const allowedHosts = ['x.com', 'twitter.com', 'video.twimg.com'];
      for (const host of requestHosts) assert.ok(allowedHosts.includes(host), `意外的请求域：${host}`);
      assert.deepEqual([...requestHosts].sort(), ['twitter.com', 'video.twimg.com', 'x.com']);
      assert.deepEqual(fixtureErrors, [], `夹具页面出现脚本错误：${fixtureErrors.join(' | ')}`);
      const twimgKinds = twimgRequests.reduce((acc, item) => {
        const key = `${item.name}:${item.kind}`;
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});
      const summary = {
        totalRequestsIntercepted: twimgRequests.length,
        requestHosts: [...requestHosts].sort(),
        twimgRequests: twimgKinds,
        unexpectedRequests: 0,
        fixtureErrors: 0,
      };
      report.checks.network = summary;
      console.log(`  共拦截 ${twimgRequests.length} 个 video.twimg.com 请求；外部请求 0 个；夹具脚本错误 0 个`);
      return summary;
    });

    report.ok = true;
  } catch (error) {
    report.ok = false;
    report.error = error && error.stack ? error.stack : String(error);
    exitCode = 1;
    console.error(`\nE2E 失败：${error && error.stack ? error.stack : error}`);
  } finally {
    if (context) {
      await context.close().catch((error) => console.error(`关闭浏览器失败：${error.message}`));
    }
    // Remove the temporary browser profile so tests never leave large files behind.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
        break;
      } catch {
        await sleep(250);
      }
    }
    report.finishedAt = new Date().toISOString();
    writeReport();
  }

  const passed = report.steps.filter((s) => s.ok).length;
  const totalMs = report.steps.reduce((sum, s) => sum + s.ms, 0);
  console.log('\n================ E2E 汇总 ================');
  console.log(`结果：${report.ok ? '全部通过' : '存在失败'}`);
  console.log(`步骤：${passed} / ${report.steps.length} 通过（步骤累计 ${totalMs} ms）`);
  console.log(`Chromium：${path.basename(exePath)}`);
  console.log(`扩展 ID：${report.extensionId}`);
  console.log(`下载：${report.downloads.map((d) => `${d.kind} → ${d.name} (${d.bytes} bytes)`).join('；') || '无'}`);
  if (report.pillow && !report.pillow.skipped) {
    console.log(`Pillow：${report.pillow.n_frames} 帧，${report.pillow.distinct_frames} 张不同画面，${report.pillow.total_duration_ms} ms，loop=${report.pillow.loop}`);
  } else if (report.pillow && report.pillow.skipped) {
    console.log('Pillow：已跳过（未找到 Pillow）');
  }
  console.log(`证据目录：tests/evidence`);
  console.log(`报告：tests/evidence/e2e-report.json`);
  process.exit(exitCode);
}

main().catch((error) => {
  report.ok = false;
  report.error = error && error.stack ? error.stack : String(error);
  writeReport();
  console.error(error);
  process.exit(1);
});
