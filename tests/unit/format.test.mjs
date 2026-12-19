import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBytes,
  formatTimestamp,
  gifFilename,
  videoFilename,
} from '../../src/converter/core/format.js';
import { TranscodeError, friendlyErrorMessage, transcodeError } from '../../src/converter/core/errors.js';

test('formatBytes prints readable B / KB / MB values', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1023), '1023 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(636966), '622.0 KB');
  assert.equal(formatBytes(1048576), '1.00 MB');
  assert.equal(formatBytes(2621440), '2.50 MB');
  assert.equal(formatBytes(-1), '—');
  assert.equal(formatBytes(Number.NaN), '—');
  assert.equal(formatBytes('nope'), '—');
});

test('gifFilename and videoFilename use local x-gif-/x-video- timestamps', () => {
  const date = new Date(2026, 11, 17, 9, 5, 7);
  assert.equal(formatTimestamp(date), '20261217-090507');
  assert.equal(gifFilename(date), 'x-gif-20261217-090507.gif');
  assert.equal(videoFilename(date), 'x-video-20261217-090507.mp4');
  assert.match(gifFilename(), /^x-gif-\d{8}-\d{6}\.gif$/);
  assert.match(videoFilename(), /^x-video-\d{8}-\d{6}\.mp4$/);
});

test('friendlyErrorMessage keeps Chinese messages and provides a fallback', () => {
  const error = transcodeError('DECODE_FAILED', '视频解码失败：测试原因');
  assert.ok(error instanceof TranscodeError);
  assert.equal(error.name, 'TranscodeError');
  assert.equal(error.code, 'DECODE_FAILED');
  assert.equal(friendlyErrorMessage(error), '视频解码失败：测试原因');
  assert.equal(friendlyErrorMessage(new Error('读取 MP4 失败')), '读取 MP4 失败');
  assert.equal(friendlyErrorMessage({ message: ' 自定义原因 ' }), '自定义原因');
  for (const bad of [null, undefined, {}, { message: '   ' }, new Error('')]) {
    const message = friendlyErrorMessage(bad);
    assert.match(message, /转换过程中发生未知错误/);
  }
});
