import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeIndexedGif } from '../../src/converter/core/gif-builder.js';
import { paletteFromRgbaFrames } from '../../src/converter/core/palette.js';
import { parseGif } from '../helpers/gif-parse.mjs';

const PALETTE_4 = [
  [0, 0, 0],
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255],
];

function tinyFrames(count, pixelCount = 8) {
  const frames = [];
  for (let i = 0; i < count; i += 1) {
    const frame = new Uint8Array(pixelCount);
    for (let p = 0; p < pixelCount; p += 1) frame[p] = (p + i) % 4;
    frames.push(frame);
  }
  return frames;
}

test('encodeIndexedGif writes a GIF89a with global palette, NETSCAPE loop and 15fps delays', () => {
  const frames = tinyFrames(3);
  const encoded = encodeIndexedGif({ width: 4, height: 2, frames, palette: PALETTE_4 });
  assert.equal(encoded.width, 4);
  assert.equal(encoded.height, 2);
  assert.equal(encoded.frameCount, 3);
  assert.deepEqual(encoded.delaysCs, [7, 6, 7]);
  assert.equal(encoded.loop, 0);

  const head = Buffer.from(encoded.bytes.subarray(0, 6)).toString('latin1');
  assert.equal(head, 'GIF89a');

  const parsed = parseGif(encoded.bytes);
  assert.equal(parsed.signature, 'GIF89a');
  assert.equal(parsed.width, 4);
  assert.equal(parsed.height, 2);
  assert.equal(parsed.frameCount, 3);
  assert.equal(parsed.netscape, true);
  assert.equal(parsed.loop, 0);
  assert.equal(parsed.loopForever, true);
  assert.deepEqual(parsed.delaysCs, [7, 6, 7]);
  assert.equal(parsed.totalDurationSec, 0.2);
  assert.equal(parsed.gctFlag, true);
  assert.equal(parsed.gctColorCount, 4);
  assert.equal(parsed.localColorTables, 0, 'palette must only be written once as the global table');
  assert.equal(parsed.imageDataMinCodeSize, 2, 'LZW min code size must match the 4-color palette');
  assert.equal(parsed.trailer, true);
  assert.equal(parsed.bytes, encoded.bytes.length);
  for (const frame of parsed.frames) {
    assert.equal(frame.width, 4);
    assert.equal(frame.height, 2);
    assert.equal(frame.localPalette, false);
  }
});

test('encodeIndexedGif uses cumulative 15fps delays across many frames', () => {
  const encoded = encodeIndexedGif({ width: 4, height: 2, frames: tinyFrames(45), palette: PALETTE_4 });
  const parsed = parseGif(encoded.bytes);
  assert.equal(parsed.frameCount, 45);
  assert.equal(parsed.delaysCs.reduce((a, b) => a + b, 0), 300);
  assert.equal(parsed.totalDurationSec, 3);
  assert.ok(parsed.delaysCs.every((v) => v === 6 || v === 7));
  assert.equal(parsed.localColorTables, 0);
});

test('encodeIndexedGif supports custom delays, finite repeat count and a one-color palette', () => {
  const custom = encodeIndexedGif({
    width: 4,
    height: 2,
    frames: tinyFrames(2),
    palette: PALETTE_4,
    delaysCs: [10, 25],
    repeat: 3,
  });
  const parsedCustom = parseGif(custom.bytes);
  assert.deepEqual(parsedCustom.delaysCs, [10, 25]);
  assert.equal(parsedCustom.loop, 3);
  assert.equal(parsedCustom.loopForever, false);

  const solid = encodeIndexedGif({
    width: 4,
    height: 2,
    frames: [new Uint8Array(8), new Uint8Array(8)],
    palette: [[17, 34, 51]],
  });
  const parsedSolid = parseGif(solid.bytes);
  assert.equal(parsedSolid.frameCount, 2);
  assert.equal(parsedSolid.gctColorCount, 2);
  assert.equal(parsedSolid.imageDataMinCodeSize, 2);
  assert.equal(parsedSolid.loop, 0);
  assert.deepEqual(parsedSolid.delaysCs, [7, 6]);
});

test('encodeIndexedGif validates dimensions, frames, palette and delays', () => {
  const frames = tinyFrames(2);
  assert.throws(() => encodeIndexedGif({ width: 4, height: 2, frames: [], palette: PALETTE_4 }), RangeError);
  assert.throws(() => encodeIndexedGif({ width: 0, height: 2, frames, palette: PALETTE_4 }), RangeError);
  assert.throws(() => encodeIndexedGif({ width: 4.5, height: 2, frames, palette: PALETTE_4 }), RangeError);
  assert.throws(() => encodeIndexedGif({ width: 4, height: 2, frames, palette: [] }), RangeError);
  assert.throws(
    () => encodeIndexedGif({ width: 4, height: 2, frames, palette: new Array(257).fill([1, 2, 3]) }),
    RangeError
  );
  assert.throws(
    () => encodeIndexedGif({ width: 4, height: 2, frames: [new Uint8Array(7), new Uint8Array(8)], palette: PALETTE_4 }),
    RangeError
  );
  assert.throws(
    () => encodeIndexedGif({ width: 4, height: 2, frames, palette: PALETTE_4, delaysCs: [7] }),
    RangeError
  );
});

test('paletteFromRgbaFrames builds a bounded palette from synthetic RGBA frames', () => {
  const width = 4;
  const height = 2;
  const makeFrame = (rgb) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p += 1) {
      data[p * 4] = rgb[0];
      data[p * 4 + 1] = rgb[1];
      data[p * 4 + 2] = rgb[2];
      data[p * 4 + 3] = 255;
    }
    return data;
  };

  const palette = paletteFromRgbaFrames([makeFrame([255, 0, 0]), makeFrame([0, 0, 255])], width, height, {
    sampleStride: 1,
  });
  assert.ok(palette.length >= 2 && palette.length <= 256);
  assert.equal(palette[0].length, 3);
  assert.ok(palette.some((c) => c[0] > 200 && c[1] < 40 && c[2] < 40), 'red entry present');
  assert.ok(palette.some((c) => c[2] > 200 && c[0] < 40 && c[1] < 40), 'blue entry present');

  const solid = paletteFromRgbaFrames([makeFrame([12, 180, 90])], width, height);
  assert.equal(solid.length, 1);

  assert.throws(() => paletteFromRgbaFrames([], width, height), RangeError);
  assert.throws(() => paletteFromRgbaFrames([new Uint8ClampedArray(8)], width, height), RangeError);
});
