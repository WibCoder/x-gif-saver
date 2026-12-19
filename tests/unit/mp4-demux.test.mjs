import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demuxMp4Video } from '../../src/converter/core/mp4-demux.js';
import { buildDecoderConfig, selectChunksForPlan } from '../../src/converter/core/transcoder.js';
import { planGifTimeline } from '../../src/converter/core/timeline.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, '..', 'fixtures');

function fixtureBuffer(name) {
  const buf = fs.readFileSync(path.join(fixturesDir, name));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

test('demuxMp4Video extracts 90 H.264 samples, avcC description and 3.000s duration from original-3s.mp4', async () => {
  const demuxed = await demuxMp4Video(fixtureBuffer('original-3s.mp4'));
  assert.match(demuxed.codec, /^avc1\./);
  assert.equal(demuxed.codedWidth, 640);
  assert.equal(demuxed.codedHeight, 360);
  assert.equal(demuxed.width, 640);
  assert.equal(demuxed.height, 360);
  assert.ok(Math.abs(demuxed.durationSec - 3.0) < 0.02, `duration ${demuxed.durationSec} should be ~3s`);
  assert.equal(demuxed.samples.length, 90);
  assert.ok(demuxed.timescale > 0);
  assert.equal(demuxed.samples.filter((s) => s.isSync).length, 3, 'keyframes every 30 frames');
  assert.equal(demuxed.samples[0].isSync, true);
  assert.ok(demuxed.samples.every((s) => s.data instanceof Uint8Array && s.data.byteLength > 0));
  assert.ok(demuxed.samples.every((s) => s.timescale > 0 && s.duration > 0));
  assert.ok(demuxed.samples.reduce((sum, s) => sum + s.data.byteLength, 0) <= 340447);

  assert.ok(demuxed.description instanceof Uint8Array);
  assert.ok(demuxed.description.byteLength > 10);
  assert.equal(demuxed.description[0], 1, 'AVCDecoderConfigurationRecord configurationVersion');
  // Contains the H.264 profile bytes from avc1.4d401e (Main, level 3.1).
  assert.equal(demuxed.description[1], 0x4d);
  assert.equal(demuxed.description[3], 0x1e);

  const config = buildDecoderConfig(demuxed);
  assert.equal(config.codec, demuxed.codec);
  assert.equal(config.codedWidth, 640);
  assert.equal(config.codedHeight, 360);
  assert.equal(config.description, demuxed.description);
  assert.deepEqual(
    buildDecoderConfig({ codec: 'avc1.42c01e', codedWidth: 2, codedHeight: 2, description: null }),
    { codec: 'avc1.42c01e', codedWidth: 2, codedHeight: 2 }
  );
});

test('demuxMp4Video handles the 16s fixture and chunk trimming stops near the 15s cap', async () => {
  const demuxed = await demuxMp4Video(fixtureBuffer('long-16s.mp4'));
  assert.match(demuxed.codec, /^avc1\./);
  assert.equal(demuxed.codedWidth, 320);
  assert.equal(demuxed.codedHeight, 180);
  assert.ok(Math.abs(demuxed.durationSec - 16.0) < 0.05, `duration ${demuxed.durationSec} should be ~16s`);
  assert.equal(demuxed.samples.length, 160);

  const plan16 = planGifTimeline(demuxed.durationSec);
  assert.equal(plan16.truncated, true);
  assert.equal(plan16.frameCount, 225);
  const selected = selectChunksForPlan(demuxed.samples, plan16, 15);
  assert.ok(selected.length < demuxed.samples.length, 'trimmed source must not decode every sample');
  assert.ok(selected.length >= 145, `expected ~15.5s of chunks, got ${selected.length}`);

  const plan3 = planGifTimeline(3.0);
  const all = selectChunksForPlan(demuxed.samples, plan3, 15);
  assert.equal(all, demuxed.samples, 'non-truncated sources keep every chunk');
});

test('demuxMp4Video rejects corrupt, empty and non-MP4 inputs with readable Chinese errors', async () => {
  const badInputs = [
    Buffer.from('this is definitely not an mp4 file, just plain text bytes'),
    new Uint8Array(0),
    new ArrayBuffer(8),
  ];
  for (const bad of badInputs) {
    await assert.rejects(demuxMp4Video(bad), (error) => {
      assert.equal(error.name, 'TranscodeError');
      assert.equal(error.code, 'MP4_PARSE');
      assert.match(error.message, /读取 MP4 失败/);
      return true;
    });
  }
});
