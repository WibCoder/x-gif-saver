import test from 'node:test';
import assert from 'node:assert/strict';
import { finalizeCapturedFrames } from '../../src/content/capture-core.js';
import { parseGif } from '../helpers/gif-parse.mjs';

function solidRgba(width, height, rgb) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p += 1) {
    data[p * 4] = rgb[0];
    data[p * 4 + 1] = rgb[1];
    data[p * 4 + 2] = rgb[2];
    data[p * 4 + 3] = 255;
  }
  return data;
}

function indexedFrame(width, height, fill) {
  return new Uint8Array(width * height).fill(fill);
}

test('finalizeCapturedFrames encodes queued RGBA frames into a GIF89a with global palette and loop', () => {
  const width = 8;
  const height = 4;
  const result = finalizeCapturedFrames({
    width,
    height,
    frameCount: 2,
    queued: [
      { slot: 0, data: solidRgba(width, height, [255, 0, 0]) },
      { slot: 1, data: solidRgba(width, height, [0, 0, 255]) },
    ],
  });
  assert.equal(result.width, 8);
  assert.equal(result.height, 4);
  assert.equal(result.frameCount, 2);
  assert.equal(result.fps, 15);
  assert.equal(result.loop, 0);
  assert.deepEqual(result.delaysCs, [7, 6]);
  assert.equal(result.durationSec, 0.13);
  assert.ok(result.paletteSize >= 2 && result.paletteSize <= 256);
  assert.ok(result.bytes instanceof Uint8Array);

  const parsed = parseGif(result.bytes);
  assert.equal(parsed.signature, 'GIF89a');
  assert.equal(parsed.width, 8);
  assert.equal(parsed.height, 4);
  assert.equal(parsed.frameCount, 2);
  assert.equal(parsed.netscape, true);
  assert.equal(parsed.loop, 0);
  assert.equal(parsed.localColorTables, 0);
  assert.equal(parsed.trailer, true);
});

test('finalizeCapturedFrames fills missing leading, middle and trailing slots and keeps 15fps delays', () => {
  const width = 4;
  const height = 2;
  const palette = [
    [0, 0, 0],
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
  ];
  const result = finalizeCapturedFrames({
    width,
    height,
    frameCount: 8,
    palette,
    frames: [
      { slot: 2, indices: indexedFrame(width, height, 1) },
      { slot: 5, indices: indexedFrame(width, height, 2) },
    ],
    truncated: true,
    sourceDurationSec: 16,
    maxDurationSec: 15,
  });
  const parsed = parseGif(result.bytes);
  assert.equal(parsed.frameCount, 8);
  assert.equal(parsed.totalDurationSec, 0.53); // round(8 * 100 / 15) = 53cs
  assert.deepEqual(parsed.delaysCs, [7, 6, 7, 7, 6, 7, 7, 6]);
  assert.equal(parsed.localColorTables, 0);
  assert.equal(parsed.gctColorCount, 4);
  assert.equal(result.truncated, true);
  assert.equal(result.sourceDurationSec, 16);
  assert.equal(result.maxDurationSec, 15);
});

test('finalizeCapturedFrames converts remaining queued frames when a palette already exists', () => {
  const width = 4;
  const height = 2;
  const palette = [
    [0, 0, 0],
    [1, 2, 3],
  ];
  const result = finalizeCapturedFrames({
    width,
    height,
    frameCount: 3,
    palette,
    frames: [{ slot: 0, indices: indexedFrame(width, height, 0) }],
    queued: [{ slot: 2, data: solidRgba(width, height, [1, 2, 3]) }],
  });
  assert.equal(result.frameCount, 3);
  assert.equal(result.paletteSize, 2);
  const parsed = parseGif(result.bytes);
  assert.equal(parsed.frameCount, 3);
  assert.equal(parsed.loop, 0);
});

test('finalizeCapturedFrames rejects invalid dimensions, frame counts and empty/mismatched frames', () => {
  const width = 4;
  const height = 2;
  const frames = [{ slot: 0, indices: indexedFrame(width, height, 0) }];
  const palette = [
    [0, 0, 0],
    [255, 255, 255],
  ];
  assert.throws(() => finalizeCapturedFrames({ width: 0, height: 2, frameCount: 1, frames, palette }), RangeError);
  assert.throws(() => finalizeCapturedFrames({ width: 4, height: 2, frameCount: 0, frames, palette }), RangeError);
  assert.throws(() => finalizeCapturedFrames({ width: 4, height: 2, frameCount: 1 }), RangeError);
  assert.throws(
    () =>
      finalizeCapturedFrames({
        width: 4,
        height: 2,
        frameCount: 1,
        queued: [{ slot: 0, data: new Uint8ClampedArray(8) }],
      }),
    RangeError
  );
  assert.throws(
    () =>
      finalizeCapturedFrames({
        width: 4,
        height: 2,
        frameCount: 1,
        palette,
        frames: [{ slot: 5, indices: indexedFrame(width, height, 0) }],
      }),
    RangeError
  );
  assert.throws(
    () =>
      finalizeCapturedFrames({
        width: 4,
        height: 2,
        frameCount: 1,
        palette,
        frames: [{ slot: 0, indices: new Uint8Array(3) }],
      }),
    RangeError
  );
});
