import { quantize } from './gifenc.js';

/**
 * Build one global palette from a handful of sampled RGBA frames.
 * Pure JS (works in Node) so the sampling logic can be unit tested.
 *
 * @param {Array<Uint8ClampedArray | Uint8Array>} rgbaFrames flat RGBA pixel arrays (width*height*4)
 * @param {number} width
 * @param {number} height
 * @param {{ maxColors?: number, sampleStride?: number }} [options]
 * @returns {number[][]} palette entries [r, g, b]
 */
export function paletteFromRgbaFrames(rgbaFrames, width, height, { maxColors = 256, sampleStride } = {}) {
  if (!Array.isArray(rgbaFrames) || rgbaFrames.length === 0) {
    throw new RangeError('没有可用于取色的画面');
  }
  const pixelCount = width * height;
  const frameBytes = pixelCount * 4;
  for (const frame of rgbaFrames) {
    if (!frame || frame.length !== frameBytes) throw new RangeError('取色画面的尺寸不一致');
  }

  // Limit quantizer input so palette generation stays fast on large portrait outputs.
  const stride = sampleStride || (pixelCount > 200000 ? 4 : 2);
  const pixelsPerFrame = Math.ceil(pixelCount / stride);
  const sample = new Uint8Array(rgbaFrames.length * pixelsPerFrame * 4);
  let offset = 0;
  for (const frame of rgbaFrames) {
    for (let p = 0; p < pixelCount; p += stride) {
      const i = p * 4;
      sample[offset] = frame[i];
      sample[offset + 1] = frame[i + 1];
      sample[offset + 2] = frame[i + 2];
      sample[offset + 3] = 255; // source video is opaque; ignore any alpha rounding noise
      offset += 4;
    }
  }

  const palette = quantize(sample, maxColors, { format: 'rgb565' });
  if (!palette || palette.length === 0) throw new Error('无法生成 GIF 调色板');
  return palette;
}
