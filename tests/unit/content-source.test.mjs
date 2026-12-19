import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SOURCE_ERROR_MESSAGES,
  chooseSaveRoute,
  extractDirectMp4Url,
  pickResourceMp4,
  rawPrimarySrc,
  resolveVideoSource,
  resourceMp4Candidates,
} from '../../src/content/source-resolver.js';

const URL_A = 'https://video.twimg.com/tweet_video/a.mp4';
const URL_B = 'https://video.twimg.com/ext_tw_video/1/pu/vid/480x270/b.mp4?tag=7';
const URL_C = 'https://video.twimg.com/tweet_video/c.mp4';

test('extractDirectMp4Url reads currentSrc, src and <source> children', () => {
  assert.equal(extractDirectMp4Url({ currentSrc: URL_A, src: URL_B }), URL_A);
  assert.equal(extractDirectMp4Url({ currentSrc: 'blob:https://x.com/123', src: URL_B }), URL_B);
  assert.equal(
    extractDirectMp4Url({
      currentSrc: '',
      src: '',
      querySelectorAll: () => [{ src: '' }, { getAttribute: () => URL_B }, { src: URL_A }],
    }),
    URL_B
  );
  assert.equal(extractDirectMp4Url({ currentSrc: 'blob:https://x.com/123', src: '' }), null);
  assert.equal(extractDirectMp4Url({ src: 'https://evil.example/a.mp4' }), null);
  assert.equal(extractDirectMp4Url(null), null);
});

test('rawPrimarySrc prefers currentSrc then src then first source', () => {
  assert.equal(rawPrimarySrc({ currentSrc: 'blob:one', src: URL_A }), 'blob:one');
  assert.equal(rawPrimarySrc({ currentSrc: '', src: 'blob:two' }), 'blob:two');
  assert.equal(
    rawPrimarySrc({ currentSrc: '', src: '', querySelector: () => ({ getAttribute: () => 'https://video.twimg.com/hls/x.m3u8' }) }),
    'https://video.twimg.com/hls/x.m3u8'
  );
  assert.equal(rawPrimarySrc({ sources: [URL_A] }), URL_A);
  assert.equal(rawPrimarySrc(null), '');
});

test('resourceMp4Candidates keeps only valid twimg MP4 entries and dedupes by latest startTime', () => {
  const candidates = resourceMp4Candidates([
    { name: 'https://video.twimg.com/tweet_video/a.mp4', startTime: 100 },
    { name: 'https://video.twimg.com/tweet_video/a.mp4', startTime: 140 },
    { name: URL_B, startTime: 200 },
    { name: 'https://video.twimg.com/hls/seg.m4s', startTime: 210 },
    { name: 'https://video.twimg.com/a.m3u8', startTime: 220 },
    { name: 'https://evil.example/a.mp4', startTime: 230 },
    { name: 'blob:https://x.com/abc', startTime: 240 },
    null,
  ]);
  assert.deepEqual(candidates, [
    { url: URL_A, startTime: 140 },
    { url: URL_B, startTime: 200 },
  ]);
  assert.deepEqual(resourceMp4Candidates(undefined), []);
});

test('pickResourceMp4 handles single, multiple and missing candidates', () => {
  assert.equal(pickResourceMp4([]), null);
  assert.equal(pickResourceMp4([{ name: URL_A, startTime: 10 }]), URL_A);

  const entries = [
    { name: URL_A, startTime: 100 },
    { name: URL_B, startTime: 500 },
    { name: 'https://video.twimg.com/hls/seg.m4s', startTime: 600 },
  ];
  // This video first appeared just after URL_B was fetched → pick URL_B.
  assert.equal(pickResourceMp4(entries, { seenAt: 510 }), URL_B);
  // This video appeared after URL_A but before URL_B → pick URL_A.
  assert.equal(pickResourceMp4(entries, { seenAt: 300 }), URL_A);
  // Both started later than the video node: pick the earliest upcoming candidate.
  assert.equal(pickResourceMp4(entries, { seenAt: 50 }), URL_A);
  // No timing hint: most recently started candidate.
  assert.equal(pickResourceMp4(entries), URL_B);
});

test('resolveVideoSource uses direct URLs first and falls back to resource entries for blob:', () => {
  assert.deepEqual(
    resolveVideoSource({ currentSrc: URL_A, src: '' }, { resources: [{ name: URL_B, startTime: 1 }] }),
    { url: URL_A, via: 'direct' }
  );

  const blobVideo = { currentSrc: 'blob:https://x.com/abc', src: 'blob:https://x.com/abc' };
  assert.deepEqual(
    resolveVideoSource(blobVideo, { resources: [{ name: URL_B, startTime: 42 }], seenAt: 50 }),
    { url: URL_B, via: 'resource' }
  );
  assert.deepEqual(
    resolveVideoSource(blobVideo, { resources: [{ name: 'https://video.twimg.com/hls/a.m3u8', startTime: 1 }] }),
    { url: null, error: 'blob-no-source' }
  );
});

test('resolveVideoSource reports specific errors for HLS, unsupported host and empty source', () => {
  assert.deepEqual(resolveVideoSource({ currentSrc: 'https://video.twimg.com/hls/a.m3u8' }), {
    url: null,
    error: 'hls',
  });
  assert.deepEqual(resolveVideoSource({ currentSrc: 'https://cdn.example/other.mp4' }), {
    url: null,
    error: 'unsupported-source',
  });
  assert.deepEqual(resolveVideoSource({ currentSrc: '', src: '' }), { url: null, error: 'no-source' });
});

test('chooseSaveRoute sends only direct twimg MP4 to converter; blob/HLS/unknown use in-page capture', () => {
  assert.deepEqual(chooseSaveRoute({ currentSrc: URL_A, src: URL_B }), {
    mode: 'converter',
    url: URL_A,
    via: 'direct',
  });
  assert.deepEqual(
    chooseSaveRoute({
      currentSrc: '',
      src: '',
      querySelectorAll: () => [{ getAttribute: () => URL_B }],
    }),
    { mode: 'converter', url: URL_B, via: 'direct' }
  );

  // Even when a PerformanceResourceTiming candidate exists, blob: uses in-page capture.
  assert.deepEqual(
    chooseSaveRoute(
      { currentSrc: 'blob:https://x.com/123', src: 'blob:https://x.com/123' },
      { resources: [{ name: URL_B, startTime: 42 }], seenAt: 50 }
    ),
    { mode: 'capture', reason: 'blob' }
  );
  assert.deepEqual(
    chooseSaveRoute({ currentSrc: 'https://video.twimg.com/hls/a.m3u8' }),
    { mode: 'capture', reason: 'hls' }
  );
  assert.deepEqual(
    chooseSaveRoute({ currentSrc: 'https://cdn.example/other.mp4' }),
    { mode: 'capture', reason: 'unsupported' }
  );
  assert.deepEqual(chooseSaveRoute({ currentSrc: '', src: '' }), {
    mode: 'capture',
    reason: 'no-source',
  });
});

test('every resolver error code has a non-empty Chinese user-facing toast message', () => {
  const codes = ['blob-no-source', 'hls', 'unsupported-source', 'no-source'];
  for (const code of codes) {
    const message = SOURCE_ERROR_MESSAGES[code];
    assert.equal(typeof message, 'string');
    assert.ok(message.length > 8);
    assert.match(message, /[\u4e00-\u9fff]/);
  }
  assert.match(SOURCE_ERROR_MESSAGES['blob-no-source'], /播放/);
});
