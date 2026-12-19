import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MSG_OPEN_CONVERTER,
  buildConverterPageUrl,
  pickExistingContext,
  sameConverterTarget,
} from '../../src/background/helpers.js';

const MP4 = 'https://video.twimg.com/tweet_video/cat.mp4';
const OTHER_MP4 = 'https://video.twimg.com/ext_tw_video/2/pu/vid/480x270/other.mp4?tag=12';
const BASE = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/';

test('buildConverterPageUrl encodes the target URL for the extension converter page', () => {
  assert.equal(MSG_OPEN_CONVERTER, 'XGS_OPEN_CONVERTER');
  const pageUrl = buildConverterPageUrl(BASE, MP4);
  assert.equal(pageUrl, `${BASE}converter.html?url=${encodeURIComponent(MP4)}`);
  assert.equal(pageUrl.includes('?url=https%3A%2F%2Fvideo.twimg.com%2F'), true);
  assert.equal(buildConverterPageUrl(BASE.replace(/\/$/, ''), MP4), pageUrl, 'trailing slash optional');
  const withQuery = buildConverterPageUrl(BASE, OTHER_MP4);
  assert.equal(new URL(withQuery).searchParams.get('url'), OTHER_MP4);
});

test('sameConverterTarget matches normalized targets regardless of encoding or extra params', () => {
  const pageUrl = buildConverterPageUrl(BASE, MP4);
  assert.equal(sameConverterTarget(pageUrl, MP4), true);
  assert.equal(sameConverterTarget(pageUrl.replace(/%3A/g, '%3a'), MP4), true);
  assert.equal(sameConverterTarget(`${BASE}converter.html?foo=1&url=${encodeURIComponent(MP4)}`, MP4), true);
  assert.equal(sameConverterTarget(`${BASE}converter.html?url=${encodeURIComponent(MP4)}#x`, MP4), true);
  assert.equal(sameConverterTarget(`${BASE}converter.html?url=${encodeURIComponent(MP4 + '#frag')}`, MP4), true);

  assert.equal(sameConverterTarget(buildConverterPageUrl(BASE, OTHER_MP4), MP4), false);
  assert.equal(sameConverterTarget(`${BASE}popup.html?url=${encodeURIComponent(MP4)}`, MP4), false);
  assert.equal(sameConverterTarget(`sub/${pageUrl}`, MP4), false);
  assert.equal(sameConverterTarget('https://abcdefghijklmnopabcdefghijklmnop/converter.html?url=' + encodeURIComponent(MP4), MP4), false);
  assert.equal(sameConverterTarget(`${BASE}converter.html?url=${encodeURIComponent('https://evil.example/cat.mp4')}`, MP4), false);
  assert.equal(sameConverterTarget(null, MP4), false);
  assert.equal(sameConverterTarget('not a url', MP4), false);
});

test('pickExistingContext picks only the extension converter context for the same MP4', () => {
  const pageUrl = buildConverterPageUrl(BASE, MP4);
  const contexts = [
    { contextType: 'BACKGROUND', documentUrl: `${BASE}background.js`, windowId: -1, tabId: -1 },
    { contextType: 'TAB', documentUrl: `${BASE}converter.html?url=${encodeURIComponent(OTHER_MP4)}`, windowId: 11, tabId: 21 },
    { contextType: 'TAB', documentUrl: `${BASE}popup.html`, windowId: 12, tabId: 22 },
    { contextType: 'TAB', documentUrl: pageUrl, windowId: 13, tabId: 23 },
  ];
  const hit = pickExistingContext(contexts, MP4);
  assert.ok(hit);
  assert.equal(hit.windowId, 13);
  assert.equal(hit.tabId, 23);

  assert.equal(pickExistingContext(contexts, 'https://video.twimg.com/tweet_video/missing.mp4'), null);
  assert.equal(pickExistingContext([{ documentUrl: pageUrl }], MP4), null, 'context without a windowId is ignored');
  assert.equal(pickExistingContext([], MP4), null);
  assert.equal(pickExistingContext(null, MP4), null);
});
