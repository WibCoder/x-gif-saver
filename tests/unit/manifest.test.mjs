import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const extDir = path.join(root, 'extension');
const readExt = (...parts) => fs.readFileSync(path.join(extDir, ...parts), 'utf8');
const manifest = JSON.parse(readExt('manifest.json'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('manifest is a minimal MV3 extension with the required Chinese identity', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'X 动图保存器');
  assert.match(manifest.description, /GIF/);
  assert.match(manifest.description, /本地/);
  assert.match(manifest.description, /[\u4e00-\u9fff]/);
  assert.equal(manifest.version, pkg.version);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.action.default_title, 'X 动图保存器');
  assert.equal(manifest.action.default_popup, 'popup.html');
});

test('permissions and host access are strictly minimal', () => {
  assert.deepEqual(manifest.host_permissions, ['https://video.twimg.com/*']);
  // Downloads use object URLs + <a download> in the converter page, so no "downloads" permission.
  assert.deepEqual(manifest.permissions ?? [], []);
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.equal(manifest.externally_connectable, undefined);

  const raw = JSON.stringify(manifest);
  for (const forbidden of [
    '<all_urls>',
    'http://*/*',
    'https://*/*',
    'file:///*',
    'nativeMessaging',
    'cookies',
    'history',
    'storage',
    '"tabs"',
    '"downloads"',
  ]) {
    assert.equal(raw.includes(forbidden), false, `manifest must not contain ${forbidden}`);
  }
});

test('content script only matches x.com and twitter.com and loads the built bundle', () => {
  assert.ok(Array.isArray(manifest.content_scripts));
  assert.equal(manifest.content_scripts.length, 1);
  const cs = manifest.content_scripts[0];
  assert.deepEqual(cs.matches, ['https://x.com/*', 'https://twitter.com/*']);
  assert.deepEqual(cs.js, ['content.js']);
  assert.equal(cs.run_at, 'document_idle');
  assert.equal(cs.css, undefined);
  for (const match of cs.matches) {
    assert.equal(match.includes('*://'), false);
    assert.equal(match.includes('<all_urls>'), false);
  }
  assert.ok(fs.existsSync(path.join(extDir, 'content.js')));
});

test('background service worker and action popup files exist', () => {
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.background.type, undefined, 'classic IIFE service worker');
  assert.ok(fs.existsSync(path.join(extDir, 'background.js')));
  assert.ok(fs.existsSync(path.join(extDir, manifest.action.default_popup)));
});

test('icons are real PNG files with the declared 16/32/48/128 dimensions', () => {
  assert.deepEqual(Object.keys(manifest.icons).sort(), ['128', '16', '32', '48']);
  for (const size of [16, 32, 48, 128]) {
    const rel = manifest.icons[String(size)];
    assert.equal(rel, `icons/icon${size}.png`);
    const file = path.join(extDir, rel);
    assert.ok(fs.existsSync(file), `${rel} must exist`);
    const buf = fs.readFileSync(file);
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${rel} PNG signature`);
    assert.equal(buf.readUInt32BE(16), size, `${rel} width`);
    assert.equal(buf.readUInt32BE(20), size, `${rel} height`);
    assert.equal(buf[24], 8, `${rel} bit depth`);
    assert.ok([2, 3, 6].includes(buf[25]), `${rel} color type`);
  }
  assert.deepEqual(manifest.action.default_icon, {
    16: 'icons/icon16.png',
    32: 'icons/icon32.png',
    48: 'icons/icon48.png',
  });
});

test('built extension directory contains exactly the loadable artifact files', () => {
  const top = fs.readdirSync(extDir).sort();
  assert.deepEqual(top, [
    'background.js',
    'content.js',
    'converter.css',
    'converter.html',
    'converter.js',
    'icons',
    'manifest.json',
    'popup.css',
    'popup.html',
    'popup.js',
  ]);
  for (const file of ['background.js', 'content.js', 'converter.css', 'converter.html', 'converter.js', 'popup.css', 'popup.html', 'popup.js']) {
    assert.ok(fs.statSync(path.join(extDir, file)).size > 100, `${file} must not be empty`);
  }
  assert.deepEqual(fs.readdirSync(path.join(extDir, 'icons')).sort(), [
    'icon128.png',
    'icon16.png',
    'icon32.png',
    'icon48.png',
  ]);
  assert.equal(fs.existsSync(path.join(extDir, 'node_modules')), false);
  assert.equal(top.some((name) => name.endsWith('.map')), false);
});

test('bundles are local, keep the real pipeline and contain no CDN references', () => {
  const js = ['background.js', 'content.js', 'converter.js', 'popup.js'].map((f) => readExt(f)).join('\n');
  for (const forbidden of [
    'unpkg.com',
    'cdn.jsdelivr.net',
    'cdnjs.cloudflare.com',
    'googleapis.com',
    'gstatic.com',
    'importScripts(',
    'chrome.downloads',
  ]) {
    assert.equal(js.includes(forbidden), false, `built JS must not contain ${forbidden}`);
  }
  const converter = readExt('converter.js');
  assert.match(converter, /VideoDecoder/);
  assert.match(converter, /NETSCAPE2\.0/);
  assert.match(converter, /avcC/);
  assert.match(readExt('content.js'), /XGS_OPEN_CONVERTER/);
  assert.match(readExt('background.js'), /windows\.create/);
  assert.match(readExt('background.js'), /runtime\.getContexts/);
  assert.match(readExt('popup.js'), /getManifest/);
});

test('CSP is not weakened and pages use only local scripts, styles and assets', () => {
  assert.equal(manifest.content_security_policy, undefined, 'MV3 default CSP must stay in force');
  const rawManifest = readExt('manifest.json');
  for (const bad of ['unsafe-eval', 'wasm-unsafe-eval', 'unsafe-inline', 'http://', 'https://cdn']) {
    assert.equal(rawManifest.includes(bad), false, `manifest must not contain ${bad}`);
  }

  for (const file of ['popup.html', 'converter.html']) {
    const html = readExt(file);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, `${file}: inline <script> is forbidden`);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${file}: inline event handlers are forbidden`);
    assert.doesNotMatch(html, /(?:src|href)\s*=\s*["'](?:https?:)?\/\//i, `${file}: remote assets are forbidden`);
    assert.doesNotMatch(html, /javascript:/i, `${file}: javascript: URLs are forbidden`);
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map((m) => m[1]);
    assert.ok(scripts.length >= 1, `${file}: should load its local script`);
    for (const src of scripts) {
      assert.ok(!/^(?:https?:|data:|blob:)/i.test(src), `${file}: script ${src} must be local`);
      assert.ok(fs.existsSync(path.join(extDir, src)), `${file}: script ${src} must exist in extension/`);
    }
  }
  for (const file of ['popup.css', 'converter.css']) {
    const css = readExt(file);
    assert.doesNotMatch(css, /@import\b/i, `${file}: @import is forbidden`);
    assert.doesNotMatch(css, /url\(\s*["']?https?:/i, `${file}: remote CSS URLs are forbidden`);
  }
});

test('UI copy covers usage, default parameters, version and all required controls', () => {
  const popup = readExt('popup.html');
  assert.match(popup, /id="version"/);
  assert.match(popup, /x\.com/);
  assert.match(popup, /存 GIF/);
  assert.match(popup, /480/);
  assert.match(popup, /15/);
  assert.match(popup, /256/);
  assert.match(popup, /本地/);

  const converter = readExt('converter.html');
  for (const id of [
    'step-download',
    'step-transcode',
    'step-done',
    'status-title',
    'status-detail',
    'progress-fill',
    'error-box',
    'error-detail',
    'warning-box',
    'preview',
    'source-url',
    'stat-size',
    'stat-frames',
    'stat-duration',
    'stat-bytes',
    'btn-again',
    'btn-mp4',
  ]) {
    assert.ok(converter.includes(`id="${id}"`), `converter.html must contain #${id}`);
  }
  assert.match(converter, /下载源视频/);
  assert.match(converter, /解码转 GIF/);
  assert.match(converter, /再存一份/);
  assert.match(converter, /下载原 MP4/);
});
