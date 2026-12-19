import { GIF_DEFAULTS, buildDelayTable } from './timeline.js';
import { GIFEncoder } from './gifenc.js';

/**
 * Encode indexed frames as an animated GIF89a with one global palette, per-frame delays
 * in centiseconds and an infinite NETSCAPE2.0 loop block.
 *
 * @param {{
 *   width: number,
 *   height: number,
 *   frames: Uint8Array[],
 *   palette: number[][],
 *   fps?: number,
 *   repeat?: number,
 *   delaysCs?: number[],
 * }} params
 */
export function encodeIndexedGif({
  width,
  height,
  frames,
  palette,
  fps = GIF_DEFAULTS.fps,
  repeat = GIF_DEFAULTS.repeat,
  delaysCs,
}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError('GIF 尺寸无效');
  }
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new RangeError('没有可编码的帧');
  }
  if (!Array.isArray(palette) || palette.length < 1 || palette.length > 256) {
    throw new RangeError('调色板颜色数必须在 1 到 256 之间');
  }
  const delays = delaysCs || buildDelayTable(frames.length, fps);
  if (delays.length !== frames.length) {
    throw new RangeError('帧延迟数量与帧数不一致');
  }

  const pixelCount = width * height;
  // gifenc's LZW minimum code size must match the global color table depth.
  const colorDepth = Math.min(8, Math.max(2, Math.ceil(Math.log2(Math.max(2, palette.length)))));
  const gif = GIFEncoder({ initialCapacity: Math.max(4096, pixelCount * 2) });

  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    if (!(frame instanceof Uint8Array) || frame.length !== pixelCount) {
      throw new RangeError(`第 ${i + 1} 帧的尺寸与画布不一致`);
    }
    const delayMs = delays[i] * 10; // gifenc rounds ms/10 -> centiseconds
    const options =
      i === 0
        ? // Palette is written as the global color table once; later frames reuse it
          // (passing palette again would emit redundant local color tables).
          { palette, delay: delayMs, repeat, colorDepth, first: true }
        : { delay: delayMs, colorDepth, first: false };
    gif.writeFrame(frame, width, height, options);
  }
  gif.finish();

  return {
    bytes: gif.bytes(),
    width,
    height,
    frameCount: frames.length,
    delaysCs: delays,
    paletteSize: palette.length,
    loop: repeat === 0 ? 0 : repeat,
  };
}
