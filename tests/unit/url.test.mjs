import test from 'node:test';
import assert from 'node:assert/strict';
import { isTwimgMp4Url, parseTwimgMp4Url } from '../../src/shared/url.js';

test('parseTwimgMp4Url accepts https://video.twimg.com MP4 URLs and normalizes them', () => {
  assert.equal(
    parseTwimgMp4Url('https://video.twimg.com/tweet_video/cat.mp4'),
    'https://video.twimg.com/tweet_video/cat.mp4'
  );
  assert.equal(
    parseTwimgMp4Url('  https://video.twimg.com/ext_tw_video/123/pu/vid/480x270/abc.mp4?tag=12  '),
    'https://video.twimg.com/ext_tw_video/123/pu/vid/480x270/abc.mp4?tag=12'
  );
  assert.equal(
    parseTwimgMp4Url('https://VIDEO.TWIMG.COM:443/tweet_video/Clip.MP4#frag'),
    'https://video.twimg.com/tweet_video/Clip.MP4'
  );
  assert.equal(
    parseTwimgMp4Url('https://video.twimg.com/a/b/c.mp4?x=1&y=2#section'),
    'https://video.twimg.com/a/b/c.mp4?x=1&y=2'
  );
});

test('parseTwimgMp4Url rejects other hosts, protocols, ports, userinfo and non-MP4 paths', () => {
  const rejected = [
    '',
    '   ',
    null,
    undefined,
    123,
    'not a url',
    'http://video.twimg.com/tweet_video/a.mp4',
    'ftp://video.twimg.com/tweet_video/a.mp4',
    'file:///C:/a.mp4',
    'javascript:alert(1)//video.twimg.com/a.mp4',
    'data:video/mp4;base64,AAAA',
    '//video.twimg.com/tweet_video/a.mp4',
    'https://evil.example/tweet_video/a.mp4',
    'https://video.twimg.com.evil.example/a.mp4',
    'https://video.twimg.com.evil.example/tweet_video/cat.mp4',
    'https://evil.example/https://video.twimg.com/a.mp4',
    'https://evil.example/?next=https://video.twimg.com/a.mp4',
    'https://video.twimg.com@evil.example/a.mp4',
    'https://user:pass@video.twimg.com/a.mp4',
    'https://video.twimg.com./tweet_video/a.mp4',
    'https://video.twimg.com:8443/tweet_video/a.mp4',
    'https://video.twimg.com/tweet_video/a.m3u8',
    'https://video.twimg.com/tweet_video/a.mp4.exe',
    'https://video.twimg.com/tweet_video/a.mp4/',
    'https://video.twimg.com/tweet_video/',
    'https://video.twimg.com/',
    'https://video.twimg.com/tweet_video/a.m4s',
    'https://video.twimg.com/tweet_video/a.mp4%00.txt',
  ];
  for (const input of rejected) {
    assert.equal(parseTwimgMp4Url(input), null, `should reject ${JSON.stringify(input)}`);
  }
  assert.equal(parseTwimgMp4Url('https://video.twimg.com/tweet_video/' + 'a'.repeat(5000) + '.mp4'), null);
});

test('isTwimgMp4Url only accepts already-normalized URLs', () => {
  assert.equal(isTwimgMp4Url('https://video.twimg.com/tweet_video/a.mp4'), true);
  assert.equal(isTwimgMp4Url(' https://video.twimg.com/tweet_video/a.mp4 '), false);
  assert.equal(isTwimgMp4Url('https://video.twimg.com:443/tweet_video/a.mp4'), false);
  assert.equal(isTwimgMp4Url('http://video.twimg.com/tweet_video/a.mp4'), false);
});
