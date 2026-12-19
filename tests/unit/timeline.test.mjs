import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDelayTable,
  computeOutputSize,
  planGifTimeline,
  slotForTimestamp,
} from '../../src/converter/core/timeline.js';

test('computeOutputSize targets 480px width, keeps aspect ratio and uses even dimensions', () => {
  assert.deepEqual(computeOutputSize(640, 360), { width: 480, height: 270 });
  assert.deepEqual(computeOutputSize(1920, 1080), { width: 480, height: 270 });
  assert.deepEqual(computeOutputSize(1280, 720), { width: 480, height: 270 });
  assert.deepEqual(computeOutputSize(600, 400), { width: 480, height: 320 });
  assert.deepEqual(computeOutputSize(500, 500), { width: 480, height: 480 });
  assert.deepEqual(computeOutputSize(320, 180), { width: 480, height: 270 });
  assert.deepEqual(computeOutputSize(1080, 1920), { width: 480, height: 854 });
  assert.deepEqual(computeOutputSize(720, 1280), { width: 480, height: 854 });
  assert.deepEqual(computeOutputSize(481, 271), { width: 480, height: 270 });
  for (const [w, h] of [[641, 361], [1081, 1921], [333, 777]]) {
    const out = computeOutputSize(w, h);
    assert.equal(out.width, 480);
    assert.equal(out.height % 2, 0);
    assert.ok(Math.abs(out.height / out.width - h / w) < 0.01);
  }
  assert.throws(() => computeOutputSize(0, 100), RangeError);
  assert.throws(() => computeOutputSize(100, NaN), RangeError);
  assert.throws(() => computeOutputSize(100, 100, 0), RangeError);
});

test('planGifTimeline produces 15fps frames, caps at 15s and flags truncation', () => {
  const three = planGifTimeline(3.0);
  assert.equal(three.frameCount, 45);
  assert.equal(three.truncated, false);
  assert.equal(three.sourceDurationSec, 3.0);
  assert.equal(three.gifDurationSec, 3.0);
  assert.equal(three.maxDurationSec, 15);
  assert.equal(three.fps, 15);

  const fifteen = planGifTimeline(15.0);
  assert.equal(fifteen.frameCount, 225);
  assert.equal(fifteen.truncated, false);

  const sixteen = planGifTimeline(16.0);
  assert.equal(sixteen.frameCount, 225);
  assert.equal(sixteen.truncated, true);
  assert.equal(sixteen.sourceDurationSec, 16);
  assert.equal(sixteen.effectiveDurationSec, 15);
  assert.equal(sixteen.gifDurationSec, 15);

  assert.equal(planGifTimeline(15.2).truncated, true);
  assert.equal(planGifTimeline(15.2).frameCount, 225);
  assert.equal(planGifTimeline(0.2).frameCount, 3);
  assert.equal(planGifTimeline(0.2).truncated, false);
  assert.equal(planGifTimeline(0.01).frameCount, 1);

  // Unknown/zero duration = worst case cap, not flagged as truncated.
  const unknown = planGifTimeline(Number.NaN);
  assert.equal(unknown.frameCount, 225);
  assert.equal(unknown.truncated, false);
  assert.equal(unknown.sourceDurationSec, null);
  assert.equal(planGifTimeline(0).frameCount, 225);
  assert.equal(planGifTimeline(undefined).frameCount, 225);
});

test('buildDelayTable alternates 7/6 centiseconds and sums exactly to the duration', () => {
  const expectedFirst15 = [7, 6, 7, 7, 6, 7, 7, 6, 7, 7, 6, 7, 7, 6, 7];
  const d15 = buildDelayTable(15, 15);
  assert.deepEqual(d15, expectedFirst15);
  assert.equal(d15.reduce((a, b) => a + b, 0), 100);

  const d45 = buildDelayTable(45, 15);
  assert.equal(d45.length, 45);
  assert.equal(d45.reduce((a, b) => a + b, 0), 300);
  assert.ok(d45.every((value) => value === 6 || value === 7));

  const d225 = buildDelayTable(225, 15);
  assert.equal(d225.length, 225);
  assert.equal(d225.reduce((a, b) => a + b, 0), 1500);
  assert.deepEqual(d225.slice(0, 15), expectedFirst15);
  assert.deepEqual(d225.slice(15, 30), expectedFirst15);

  const one = buildDelayTable(1, 15);
  assert.equal(one.length, 1);
  assert.ok(one[0] === 6 || one[0] === 7);
});

test('buildDelayTable validates its inputs', () => {
  for (const bad of [0, -1, 1.5, NaN, '3']) {
    assert.throws(() => buildDelayTable(bad, 15), RangeError);
  }
  for (const badFps of [0, -15, NaN, Infinity]) {
    assert.throws(() => buildDelayTable(3, badFps), RangeError);
  }
});

test('slotForTimestamp maps presentation timestamps to nearest 15fps slots with first-frame shift', () => {
  assert.equal(slotForTimestamp(0, 0, 15, 45), 0);
  assert.equal(slotForTimestamp(50_000, 0, 15, 45), 1);
  assert.equal(slotForTimestamp(100_000, 0, 15, 45), 2);
  assert.equal(slotForTimestamp(1_050_000, 1_000_000, 15, 45), 1);
  assert.equal(slotForTimestamp(1_000_000 + 2_933_333, 1_000_000, 15, 45), 44);
  // At/after the cap.
  assert.equal(slotForTimestamp(3_000_000, 0, 15, 45), -1);
  assert.equal(slotForTimestamp(16_000_000, 0, 15, 225), -1);
  // Slight negative relative timestamp rounds into slot 0; a big negative is dropped.
  assert.equal(slotForTimestamp(990_000, 1_000_000, 15, 45), 0);
  assert.equal(slotForTimestamp(900_000, 1_000_000, 15, 45), -1);
});
